import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";
import { db } from "../../config/db.ts";
import { productBucket, supabase } from "../../config/supabase.ts";
import { categoryCollection } from "../category/category.model.ts";
import { productCollection, type Product } from "./product.model.ts";

export const MAX_ZIP_BYTES = 50 * 1024 * 1024;
// Browsers report ZIPs as zip, x-zip-compressed, octet-stream or an empty type.
const ZIP_MIME_TYPES = [
  "application/zip",
  "application/x-zip-compressed",
  "application/x-zip",
  "application/octet-stream",
  "",
];

export function isZipMimeType(mimeType: string) {
  return ZIP_MIME_TYPES.includes(mimeType.toLowerCase());
}

type ServiceError = { status: number; message: string };

// Role comes from the database, not from the browser or the cached session.
export async function getUserRole(userId: string) {
  const users = db.collection<{ role?: string }>("user");
  const filter = ObjectId.isValid(userId)
    ? { $or: [{ _id: new ObjectId(userId) as never }, { id: userId } as never] }
    : ({ id: userId } as never);
  const user = await users.findOne(filter);
  return user?.role ?? null;
}

// Creates a one-time signed upload permission for a new private ZIP path.
export async function createUploadUrl(sellerId: string) {
  const storageKey = `products/${sellerId}/${randomUUID()}.zip`;
  const { data, error } = await supabase.storage
    .from(productBucket)
    .createSignedUploadUrl(storageKey, { upsert: false });

  if (error || !data) {
    console.error("Supabase signed upload URL failed:", error?.message);
    return { status: 502, message: "Could not prepare the file upload." } as ServiceError;
  }
  return { storageKey, token: data.token };
}

export type ProductInput = {
  categoryId: ObjectId;
  name: string;
  shortDescription: string;
  fullDescription: string;
  thumbnailUrl: string;
  previewImages: string[];
  pricePaisa: number;
  discountPricePaisa?: number;
  tags: string[];
  storageKey: string;
  fileName: string;
};

export async function createProduct(
  sellerId: string,
  input: ProductInput
): Promise<{ productId: string } | ServiceError> {
  // The key must be one this seller was given: products/<sellerId>/<uuid>.zip
  const keyPattern = new RegExp(`^products/${sellerId}/[0-9a-f-]{36}\\.zip$`);
  if (!keyPattern.test(input.storageKey)) {
    return { status: 400, message: "Invalid product file." };
  }

  const category = await categoryCollection.findOne({
    _id: input.categoryId,
    isActive: true,
  });
  if (!category) {
    return { status: 422, message: "Choose an active category." };
  }

  if (await productCollection.findOne({ storageKey: input.storageKey })) {
    return { status: 409, message: "This file was already submitted." };
  }

  // Check the real stored object instead of trusting the browser.
  const { data: info, error } = await supabase.storage
    .from(productBucket)
    .info(input.storageKey);
  if (error || !info) {
    return { status: 422, message: "The product file was not uploaded." };
  }
  const fileSize = info.size ?? 0;
  if (fileSize <= 0 || fileSize > MAX_ZIP_BYTES) {
    return { status: 422, message: "The product file must be between 1 byte and 50 MB." };
  }
  if (!isZipMimeType(info.contentType ?? "")) {
    return { status: 422, message: "The product file must be a ZIP archive." };
  }

  const now = new Date();
  const product: Product = {
    sellerId,
    categoryId: category._id,
    name: input.name,
    shortDescription: input.shortDescription,
    fullDescription: input.fullDescription,
    thumbnailUrl: input.thumbnailUrl,
    previewImages: input.previewImages,
    pricePaisa: input.pricePaisa,
    ...(input.discountPricePaisa ? { discountPricePaisa: input.discountPricePaisa } : {}),
    currency: "BDT",
    tags: input.tags,
    storageKey: input.storageKey,
    fileName: input.fileName,
    fileType: "zip",
    fileSize,
    status: "pending",
    totalSales: 0,
    averageRating: 0,
    totalReviews: 0,
    createdAt: now,
    updatedAt: now,
  };

  try {
    const result = await productCollection.insertOne(product);
    return { productId: result.insertedId.toString() };
  } catch (err) {
    // The unique storageKey index catches two submissions racing each other.
    if ((err as { code?: number }).code === 11000) {
      return { status: 409, message: "This file was already submitted." };
    }
    throw err;
  }
}
