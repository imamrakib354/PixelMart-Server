import { randomUUID } from "node:crypto";
import { ObjectId, type Filter } from "mongodb";
import { productBucket, supabase } from "../../config/supabase.ts";
import { escapeRegex, pageInfo } from "../../lib/query.ts";
import { cartCollection } from "../cart/cart.model.ts";
import { categoryCollection, type Category } from "../category/category.model.ts";
import { orderCollection } from "../order/order.model.ts";
import { userCollection } from "../user/user.model.ts";
import {
  productCollection,
  type Product,
  type ProductFileType,
  type ProductStatus,
} from "./product.model.ts";

export const MAX_FILE_BYTES = 50 * 1024 * 1024;
export const PRODUCT_FILE_TYPES: ProductFileType[] = ["zip", "pdf", "fig", "psd", "pptx"];

// For each file type: the content type we store it with, and the types browsers may report.
// Browsers often report an empty type or application/octet-stream, so those are always accepted;
// the real check is the file signature after upload (see matchesFileFormat).
const fileRules: Record<ProductFileType, { contentType: string; browserTypes: string[] }> = {
  zip: {
    contentType: "application/zip",
    browserTypes: ["application/zip", "application/x-zip-compressed", "application/x-zip"],
  },
  pdf: { contentType: "application/pdf", browserTypes: ["application/pdf"] },
  fig: { contentType: "application/octet-stream", browserTypes: [] },
  psd: {
    contentType: "image/vnd.adobe.photoshop",
    browserTypes: [
      "image/vnd.adobe.photoshop",
      "application/x-photoshop",
      "application/photoshop",
      "image/x-photoshop",
      "image/psd",
      "application/psd",
    ],
  },
  pptx: {
    contentType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    browserTypes: ["application/vnd.openxmlformats-officedocument.presentationml.presentation"],
  },
};

/** "Book.PDF" -> "pdf"; null when the extension is not one we accept. */
export function fileTypeFromName(fileName: string): ProductFileType | null {
  const extension = fileName.toLowerCase().split(".").pop() ?? "";
  return PRODUCT_FILE_TYPES.find((type) => type === extension) ?? null;
}

export function isAllowedBrowserType(fileType: ProductFileType, mimeType: string) {
  const type = mimeType.toLowerCase();
  return type === "" || type === "application/octet-stream" || fileRules[fileType].browserTypes.includes(type);
}

type ServiceError = { status: number; message: string };

// Creates a one-time signed upload permission for a new private file path. The browser must
// upload with the returned content type (the bucket only accepts the five product types).
export async function createUploadUrl(sellerId: string, fileType: ProductFileType) {
  const storageKey = `products/${sellerId}/${randomUUID()}.${fileType}`;
  const { data, error } = await supabase.storage
    .from(productBucket)
    .createSignedUploadUrl(storageKey, { upsert: false });

  if (error || !data) {
    console.error("Supabase signed upload URL failed:", error?.message);
    return { status: 502, message: "Could not prepare the file upload." } as ServiceError;
  }
  return { storageKey, token: data.token, contentType: fileRules[fileType].contentType };
}

const HEAD_BYTES = 64 * 1024;

// Reads the first 64 KB of a stored file through a 60-second signed URL that is never sent
// anywhere. Returns null when the file cannot be read.
async function readFileStart(storageKey: string) {
  const { data, error } = await supabase.storage
    .from(productBucket)
    .createSignedUrl(storageKey, 60);
  if (error || !data) return null;

  const response = await fetch(data.signedUrl, {
    headers: { Range: `bytes=0-${HEAD_BYTES - 1}` },
  });
  if (!response.ok || !response.body) return null;

  // Stop reading after 64 KB even if the server ignores the Range header.
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (length < HEAD_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    length += value.length;
  }
  await reader.cancel().catch(() => {});
  return Buffer.concat(chunks).subarray(0, HEAD_BYTES);
}

// Checks the file signature ("magic bytes") so a renamed file is not accepted.
function matchesFileFormat(fileType: ProductFileType, head: Buffer) {
  const startsWith = (signature: string | number[]) => {
    const bytes = Buffer.from(signature as string);
    return head.subarray(0, bytes.length).equals(bytes);
  };
  const isZip = startsWith([0x50, 0x4b, 0x03, 0x04]); // "PK\x03\x04"

  switch (fileType) {
    case "zip":
      return isZip;
    case "pdf":
      return startsWith("%PDF-");
    case "psd":
      return startsWith("8BPS");
    case "fig":
      // Older Figma files start with "fig-kiwi"; newer ones are ZIP containers.
      return startsWith("fig-kiwi") || isZip;
    case "pptx":
      // A PowerPoint file is a ZIP whose entries live under "ppt/".
      return isZip && head.includes("ppt/");
  }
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

// Removes a file that no product uses, so it does not stay in the bucket.
async function removeStoredFile(storageKey: string) {
  const { error } = await supabase.storage.from(productBucket).remove([storageKey]);
  if (error) console.error("Could not remove a product file:", error.message);
}

// Checks a file the seller just uploaded: it is theirs, it is not used yet, and its real size and
// contents are allowed.
async function checkProductFile(
  sellerId: string,
  storageKey: string,
  fileName: string
): Promise<{ fileType: ProductFileType; fileSize: number } | ServiceError> {
  // The key must be one this seller was given: products/<sellerId>/<uuid>.<type>
  const keyPattern = new RegExp(
    `^products/${sellerId}/[0-9a-f-]{36}\\.(${PRODUCT_FILE_TYPES.join("|")})$`
  );
  if (!keyPattern.test(storageKey)) {
    return { status: 400, message: "Invalid product file." };
  }
  const fileType = fileTypeFromName(storageKey)!;
  if (fileTypeFromName(fileName) !== fileType) {
    return { status: 400, message: "The file name does not match the uploaded file." };
  }

  if (await productCollection.findOne({ storageKey })) {
    return { status: 409, message: "This file was already submitted." };
  }

  // Check the real stored object instead of trusting the browser: size, then contents.
  const { data: info, error } = await supabase.storage
    .from(productBucket)
    .info(storageKey);
  if (error || !info) {
    return { status: 422, message: "The product file was not uploaded." };
  }
  const fileSize = info.size ?? 0;
  if (fileSize <= 0 || fileSize > MAX_FILE_BYTES) {
    await removeStoredFile(storageKey);
    return { status: 422, message: "The product file must be between 1 byte and 50 MB." };
  }
  const head = await readFileStart(storageKey);
  if (!head) {
    return { status: 502, message: "Could not check the uploaded file. Please try again." };
  }
  if (!matchesFileFormat(fileType, head)) {
    await removeStoredFile(storageKey);
    return {
      status: 422,
      message: `The file is not a real ${fileType.toUpperCase()} file. Choose the original file and try again.`,
    };
  }
  return { fileType, fileSize };
}

function findActiveCategory(categoryId: ObjectId) {
  return categoryCollection.findOne({ _id: categoryId, isActive: true });
}

export async function createProduct(
  sellerId: string,
  input: ProductInput
): Promise<{ productId: string } | ServiceError> {
  const category = await findActiveCategory(input.categoryId);
  if (!category) {
    return { status: 422, message: "Choose an active category." };
  }

  const file = await checkProductFile(sellerId, input.storageKey, input.fileName);
  if ("message" in file) return file;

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
    fileType: file.fileType,
    fileSize: file.fileSize,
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

// ---- A seller changes their own product. Each function returns nothing, or the error. ----

const notFound: ServiceError = { status: 404, message: "Product not found." };

// Saves the changes with $set. Every update goes back to pending, so an admin checks it again.
export async function updateSellerProduct(
  sellerId: string,
  productId: string,
  input: ProductInput
): Promise<ServiceError | undefined> {
  const _id = new ObjectId(productId);
  const product = await productCollection.findOne({ _id, sellerId });
  if (!product) return notFound;

  if (!(await findActiveCategory(input.categoryId))) {
    return { status: 422, message: "Choose an active category." };
  }

  const { storageKey, fileName, discountPricePaisa, ...details } = input;

  // A new file is optional: without one the product keeps the file it has.
  let newFile = {};
  if (storageKey) {
    const file = await checkProductFile(sellerId, storageKey, fileName);
    if ("message" in file) return file;
    newFile = { storageKey, fileName, ...file };
  }

  await productCollection.updateOne(
    { _id, sellerId },
    {
      $set: {
        ...details,
        ...newFile,
        ...(discountPricePaisa ? { discountPricePaisa } : {}),
        status: "pending",
        updatedAt: new Date(),
      },
      $unset: {
        rejectionReason: "",
        archiveReason: "",
        ...(discountPricePaisa ? {} : { discountPricePaisa: "" }),
      },
    }
  );

  // The old file is not used by any product now.
  if (storageKey) await removeStoredFile(product.storageKey);
}

// Hides a product from the marketplace. Buyers keep their downloads.
export async function archiveSellerProduct(
  sellerId: string,
  productId: string
): Promise<ServiceError | undefined> {
  const _id = new ObjectId(productId);
  const product = await productCollection.findOne({ _id, sellerId });
  if (!product) return notFound;
  if (product.status === "archived") {
    return { status: 409, message: "This product is already archived." };
  }

  await productCollection.updateOne(
    { _id, sellerId, status: product.status },
    {
      $set: {
        status: "archived",
        statusBeforeArchive: product.status,
        updatedAt: new Date(),
      },
    }
  );
}

// Puts an archived product back as it was: an approved one is live again at once. A product that
// an admin archived (it has a reason) goes to pending, so an admin checks it first.
export async function unarchiveSellerProduct(
  sellerId: string,
  productId: string
): Promise<ServiceError | { newStatus: ProductStatus }> {
  const _id = new ObjectId(productId);
  const product = await productCollection.findOne({ _id, sellerId });
  if (!product) return notFound;
  if (product.status !== "archived") {
    return { status: 409, message: "This product is not archived." };
  }

  const newStatus = product.archiveReason
    ? "pending"
    : (product.statusBeforeArchive ?? "pending");
  await productCollection.updateOne(
    { _id, sellerId, status: "archived" },
    {
      $set: { status: newStatus, updatedAt: new Date() },
      $unset: { statusBeforeArchive: "", archiveReason: "" },
    }
  );
  return { newStatus };
}

// Deletes a product and its file. A product with orders stays, because its buyers need it.
export async function deleteSellerProduct(
  sellerId: string,
  productId: string
): Promise<ServiceError | undefined> {
  const _id = new ObjectId(productId);
  const product = await productCollection.findOne({ _id, sellerId });
  if (!product) return notFound;

  if (await orderCollection.findOne({ "items.productId": _id })) {
    return {
      status: 409,
      message: "This product has orders, so it cannot be deleted. Archive it instead.",
    };
  }

  await productCollection.deleteOne({ _id, sellerId });
  await cartCollection.deleteMany({ productId: _id });
  await removeStoredFile(product.storageKey);
}

// ---- The seller's own products (GET /products/mine) ----

const sellerSorts = {
  newest: { createdAt: -1, _id: -1 },
  oldest: { createdAt: 1, _id: 1 },
  sales: { totalSales: -1, _id: -1 },
  "price-asc": { effectivePricePaisa: 1, _id: 1 },
  "price-desc": { effectivePricePaisa: -1, _id: -1 },
} as const;

export type SellerProductSort = keyof typeof sellerSorts;
export const SELLER_SORTS = Object.keys(sellerSorts) as SellerProductSort[];
export const PRODUCT_STATUSES: ProductStatus[] = ["pending", "approved", "rejected", "archived"];

// What the buyer pays: the discount price when it is set and lower than the regular price.
export const effectivePrice = {
  $cond: [
    {
      $and: [
        { $gt: ["$discountPricePaisa", 0] },
        { $lt: ["$discountPricePaisa", "$pricePaisa"] },
      ],
    },
    "$discountPricePaisa",
    "$pricePaisa",
  ],
};

// One page of the signed-in seller's products with the admin's decision and reason, the counts for
// the status tabs, and the rejected products. The private storageKey is left out.
export async function findSellerProducts(
  sellerId: string,
  query: {
    /** Already escaped for a regular expression ("" = no search). */
    search: string;
    category: string;
    status: ProductStatus | "";
    sort: SellerProductSort;
    page: number;
    limit: number;
  }
) {
  const filter: Filter<Product> = { sellerId };
  if (query.search) filter.name = { $regex: query.search, $options: "i" };
  if (query.status) filter.status = query.status;
  if (query.category) {
    const category = await categoryCollection.findOne({ slug: query.category });
    // An unknown category matches nothing.
    filter.categoryId = { $in: category ? [category._id] : [] };
  }

  const [rows, total, groups, rejected] = await Promise.all([
    productCollection
      .aggregate<Product & { _id: ObjectId }>([
        { $match: filter },
        { $addFields: { effectivePricePaisa: effectivePrice } },
        { $sort: sellerSorts[query.sort] },
        { $skip: (query.page - 1) * query.limit },
        { $limit: query.limit },
        { $project: { storageKey: 0 } },
      ])
      .toArray(),
    productCollection.countDocuments(filter),
    productCollection
      .aggregate<{ _id: ProductStatus; count: number }>([
        { $match: { sellerId } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ])
      .toArray(),
    productCollection
      .find({ sellerId, status: "rejected" }, { projection: { storageKey: 0 } })
      .sort({ createdAt: -1, _id: -1 })
      .limit(5)
      .toArray(),
  ]);

  const categories = await categoryCollection
    .find({ _id: { $in: [...rows, ...rejected].map((product) => product.categoryId) } })
    .toArray();
  const categoryName = new Map(categories.map((category) => [category._id.toString(), category.name]));

  const sellerProduct = (product: Product & { _id: ObjectId }) => ({
    id: product._id.toString(),
    name: product.name,
    // The descriptions, images, tags and file name fill the edit form.
    shortDescription: product.shortDescription,
    fullDescription: product.fullDescription,
    previewImages: product.previewImages,
    tags: product.tags,
    fileName: product.fileName,
    fileSize: product.fileSize,
    categoryId: product.categoryId.toString(),
    categoryName: categoryName.get(product.categoryId.toString()) ?? "Unknown category",
    thumbnailUrl: product.thumbnailUrl,
    pricePaisa: product.pricePaisa,
    discountPricePaisa: product.discountPricePaisa ?? null,
    fileType: product.fileType,
    status: product.status,
    rejectionReason: product.rejectionReason ?? null,
    archiveReason: product.archiveReason ?? null,
    totalSales: product.totalSales,
    averageRating: product.averageRating,
    totalReviews: product.totalReviews,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  });

  const counts = { all: 0, pending: 0, approved: 0, rejected: 0, archived: 0 };
  for (const group of groups) {
    counts[group._id] = group.count;
    counts.all += group.count;
  }

  return {
    products: rows.map(sellerProduct),
    rejected: rejected.map(sellerProduct),
    counts,
    pagination: pageInfo({ page: query.page, limit: query.limit }, total),
  };
}

// ---- Public product listing (GET /products) ----

// Every sort ends with _id so pages never repeat or skip a product.
const publicSorts = {
  newest: { createdAt: -1, _id: -1 },
  "price-asc": { effectivePricePaisa: 1, _id: 1 },
  "price-desc": { effectivePricePaisa: -1, _id: -1 },
  "best-selling": { totalSales: -1, _id: -1 },
  "top-rated": { averageRating: -1, totalReviews: -1, _id: -1 },
} as const;

export type PublicProductSort = keyof typeof publicSorts;
export const PUBLIC_SORTS = Object.keys(publicSorts) as PublicProductSort[];

export type PublicProductRow = Pick<
  Product,
  | "name"
  | "thumbnailUrl"
  | "categoryId"
  | "sellerId"
  | "pricePaisa"
  | "fileType"
  | "totalSales"
  | "averageRating"
  | "totalReviews"
  | "createdAt"
> & { _id: ObjectId; effectivePricePaisa: number };

// Public fields only: no storageKey, file name, reasons or seller details.
const publicFields = {
  name: 1,
  thumbnailUrl: 1,
  categoryId: 1,
  sellerId: 1,
  pricePaisa: 1,
  effectivePricePaisa: 1,
  fileType: 1,
  totalSales: 1,
  averageRating: 1,
  totalReviews: 1,
  createdAt: 1,
};

export async function findPublicProducts(query: {
  search: string;
  category: string;
  /** Only this seller's products ("" = all sellers). */
  seller: string;
  minPricePaisa?: number;
  maxPricePaisa?: number;
  rating?: number;
  fileType?: ProductFileType;
  sort: PublicProductSort;
  page: number;
  limit: number;
}) {
  // Public users only ever see approved products.
  const filter: Filter<Product> = { status: "approved" };

  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), "i");
    // Seller names live in the user collection: find matching sellers first (one query).
    const sellers = await userCollection
      .find({ name: pattern, role: "seller" }, { projection: { _id: 1 } })
      .limit(500)
      .toArray();
    filter.$or = [
      { name: pattern },
      { shortDescription: pattern },
      { fullDescription: pattern },
      { tags: pattern },
      { sellerId: { $in: sellers.map((seller) => seller._id.toString()) } },
    ];
  }
  if (query.category) {
    const category = await categoryCollection.findOne({ slug: query.category, isActive: true });
    // An unknown category matches nothing.
    filter.categoryId = { $in: category ? [category._id] : [] };
  }
  if (query.seller) filter.sellerId = query.seller;
  if (query.rating) filter.averageRating = { $gte: query.rating };
  if (query.fileType) filter.fileType = query.fileType;

  const price: Record<string, number> = {};
  if (query.minPricePaisa !== undefined) price.$gte = query.minPricePaisa;
  if (query.maxPricePaisa !== undefined) price.$lte = query.maxPricePaisa;

  // Filter, compute the effective price, sort and page in MongoDB; the total comes from the same query.
  const [result] = await productCollection
    .aggregate<{ products: PublicProductRow[]; total: { count: number }[] }>([
      { $match: filter },
      { $addFields: { effectivePricePaisa: effectivePrice } },
      ...(Object.keys(price).length ? [{ $match: { effectivePricePaisa: price } }] : []),
      {
        $facet: {
          products: [
            { $sort: publicSorts[query.sort] },
            { $skip: (query.page - 1) * query.limit },
            { $limit: query.limit },
            { $project: publicFields },
          ],
          total: [{ $count: "count" }],
        },
      },
    ])
    .toArray();

  const rows = result?.products ?? [];
  const total = result?.total[0]?.count ?? 0;

  return {
    products: await toPublicProducts(rows),
    total,
    page: query.page,
    limit: query.limit,
    totalPages: Math.max(1, Math.ceil(total / query.limit)),
  };
}

// Adds seller names/photos and category names: one query each for the whole list.
export async function toPublicProducts(rows: PublicProductRow[]) {
  const sellerIds = [...new Set(rows.map((row) => row.sellerId))]
    .filter((id) => ObjectId.isValid(id))
    .map((id) => new ObjectId(id));
  const [sellers, categories] = await Promise.all([
    userCollection
      .find({ _id: { $in: sellerIds } }, { projection: { name: 1, image: 1 } })
      .toArray(),
    categoryCollection.find({ _id: { $in: rows.map((row) => row.categoryId) } }).toArray(),
  ]);
  const sellerById = new Map(sellers.map((seller) => [seller._id.toString(), seller]));
  const categoryById = new Map(categories.map((category) => [category._id.toString(), category]));

  return rows.map((row) => {
    const seller = sellerById.get(row.sellerId);
    const category = categoryById.get(row.categoryId.toString());
    return {
      id: row._id.toString(),
      name: row.name,
      thumbnailUrl: row.thumbnailUrl,
      category: {
        name: category?.name ?? "Uncategorised",
        slug: category?.slug ?? "",
      },
      seller: { name: seller?.name ?? "PixelMart seller", image: seller?.image ?? null },
      pricePaisa: row.pricePaisa,
      // Only a real discount is returned; otherwise null.
      discountPricePaisa: row.effectivePricePaisa < row.pricePaisa ? row.effectivePricePaisa : null,
      fileType: row.fileType,
      totalSales: row.totalSales,
      averageRating: row.averageRating,
      totalReviews: row.totalReviews,
      createdAt: row.createdAt,
    };
  });
}

// ---- AI product search (POST /ai/recommend) ----

/** What a buyer likes, learned from purchases and searches. It is only used for ranking. */
export type BuyerPreferences = {
  ownedIds: ObjectId[];
  categoryIds: ObjectId[];
  fileTypes: ProductFileType[];
  /** Lowest and highest price they paid, in paisa. */
  priceRange?: [number, number];
  /** The words they search for most, with how often. */
  words: { word: string; count: number }[];
};

// How well a product matches one word. The best place counts: name or tag 3, category or short
// description 2, full description 1. So a product that matches more of the words comes first.
// "\\b" matches the start of a word, and the plural "s" is ignored ("icons" finds "icon").
export function wordPoints(word: string, categories: Category[]) {
  const regex = wordPattern(word);
  const isIn = (input: unknown) => ({ $regexMatch: { input, regex, options: "i" } });
  const tagsText = {
    $reduce: { input: "$tags", initialValue: "", in: { $concat: ["$$value", " ", "$$this"] } },
  };
  const categoryIds = categories
    .filter((category) => new RegExp(regex, "i").test(category.name))
    .map((category) => category._id);
  return {
    $switch: {
      branches: [
        { case: { $or: [isIn("$name"), isIn(tagsText)] }, then: 3 },
        { case: { $or: [{ $in: ["$categoryId", categoryIds] }, isIn("$shortDescription")] }, then: 2 },
        { case: isIn("$fullDescription"), then: 1 },
      ],
      default: 0,
    },
  };
}

function wordPattern(word: string) {
  return "\\b" + escapeRegex(word.length > 3 ? word.replace(/s$/, "") : word);
}

// Points for the buyer's habits: a category they bought or searched 4, file type 1, usual price 1.
export function tastePoints(preferences?: BuyerPreferences) {
  if (!preferences) return { $literal: 0 };
  const { categoryIds, fileTypes, priceRange } = preferences;
  return {
    $add: [
      { $cond: [{ $in: ["$categoryId", categoryIds] }, 4, 0] },
      { $cond: [{ $in: ["$fileType", fileTypes] }, 1, 0] },
      priceRange
        ? {
            $cond: [
              {
                $and: [
                  { $gte: ["$effectivePricePaisa", priceRange[0]] },
                  { $lte: ["$effectivePricePaisa", priceRange[1]] },
                ],
              },
              1,
              0,
            ],
          }
        : 0,
    ],
  };
}

export type MatchingProduct = Awaited<ReturnType<typeof findMatchingProducts>>[number];

// Finds the best approved products for a description. Unlike findPublicProducts, which looks for the
// whole search text, this compares word by word and puts the best matches first.
export async function findMatchingProducts(
  query: {
    keyword: string;
    category: string;
    minPricePaisa?: number;
    maxPricePaisa?: number;
    minRating?: number;
    fileType?: ProductFileType;
    sort?: PublicProductSort;
    limit: number;
  },
  preferences?: BuyerPreferences
) {
  const categories = await categoryCollection.find({ isActive: true }).toArray();

  const filter: Filter<Product> = { status: "approved" };
  if (query.category) {
    const category = categories.find((item) => item.slug === query.category);
    filter.categoryId = { $in: category ? [category._id] : [] };
  }
  if (query.minRating) filter.averageRating = { $gte: query.minRating };
  if (query.fileType) filter.fileType = query.fileType;

  const price: Record<string, number> = {};
  if (query.minPricePaisa !== undefined) price.$gte = query.minPricePaisa;
  if (query.maxPricePaisa !== undefined) price.$lte = query.maxPricePaisa;

  const words = query.keyword.toLowerCase().split(/[\s,/]+/).filter(Boolean).slice(0, 6);
  // A creator's name works too: sellers are users, so they are looked up first.
  const sellers = words.length
    ? await userCollection
        .find(
          { role: "seller", name: new RegExp(words.map(wordPattern).join("|"), "i") },
          { projection: { _id: 1 } }
        )
        .limit(500)
        .toArray()
    : [];
  const sellerIds = sellers.map((seller) => seller._id.toString());

  const rows = await productCollection
    .aggregate<PublicProductRow & Pick<Product, "shortDescription" | "tags"> & { bySeller: boolean }>([
      { $match: filter },
      { $addFields: { effectivePricePaisa: effectivePrice } },
      { $match: Object.keys(price).length ? { effectivePricePaisa: price } : {} },
      {
        $addFields: {
          bySeller: { $in: ["$sellerId", sellerIds] },
          // Products the buyer already owns stay findable, but come after equal matches.
          owned: { $in: ["$_id", preferences?.ownedIds ?? []] },
          taste: tastePoints(preferences),
          relevance: { $add: [0, ...words.map((word) => wordPoints(word, categories))] },
        },
      },
      { $addFields: { relevance: { $add: ["$relevance", { $cond: ["$bySeller", 3, 0] }] } } },
      // Without a category the words decide what matches; inside a category they only rank.
      { $match: words.length && !query.category ? { relevance: { $gt: 0 } } : {} },
      {
        $sort: {
          relevance: -1,
          ...(query.sort
            ? publicSorts[query.sort]
            : { owned: 1, taste: -1, averageRating: -1, totalSales: -1, _id: -1 }),
        },
      },
      { $limit: query.limit },
      { $project: { ...publicFields, shortDescription: 1, tags: 1, bySeller: 1 } },
    ])
    .toArray();

  const products = await toPublicProducts(rows);
  return products.map((product, index) => ({
    ...product,
    shortDescription: rows[index].shortDescription,
    tags: rows[index].tags,
    bySeller: rows[index].bySeller,
  }));
}

// ---- Public product details (GET /products/:id) ----

// One approved product with public fields only. Null when it is missing or not approved.
export async function findPublicProduct(id: string) {
  const product = await productCollection.findOne({ _id: new ObjectId(id), status: "approved" });
  if (!product) return null;

  const [seller, category, sellerProducts] = await Promise.all([
    userCollection.findOne(
      { _id: new ObjectId(product.sellerId) },
      { projection: { name: 1, image: 1 } }
    ),
    categoryCollection.findOne({ _id: product.categoryId }),
    productCollection.countDocuments({ sellerId: product.sellerId, status: "approved" }),
  ]);

  // Listed one by one so the private storageKey and file name can never slip out.
  return {
    id: product._id.toString(),
    name: product.name,
    category: { name: category?.name ?? "Uncategorised", slug: category?.slug ?? "" },
    shortDescription: product.shortDescription,
    fullDescription: product.fullDescription,
    thumbnailUrl: product.thumbnailUrl,
    previewImages: product.previewImages,
    pricePaisa: product.pricePaisa,
    discountPricePaisa: product.discountPricePaisa ?? null,
    seller: {
      id: product.sellerId,
      name: seller?.name ?? "PixelMart seller",
      image: seller?.image ?? null,
      products: sellerProducts,
    },
    averageRating: product.averageRating,
    totalReviews: product.totalReviews,
    fileType: product.fileType,
    fileSize: product.fileSize,
    tags: product.tags,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}
