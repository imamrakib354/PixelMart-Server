import type { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { getSessionUser } from "../../lib/get-session.ts";
import {
  createProduct,
  createUploadUrl,
  getUserRole,
  isZipMimeType,
  MAX_ZIP_BYTES,
  type ProductInput,
} from "./product.service.ts";

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function isHttpsUrl(value: string) {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

// Session from the forwarded cookie, then the current role from the database.
// Returns the seller's id, or sends the error response and returns null.
async function requireSeller(req: Request, res: Response) {
  const user = await getSessionUser(req);
  if (!user) {
    res.status(401).json({ message: "Please sign in." });
    return null;
  }
  if ((await getUserRole(user.id)) !== "seller") {
    res.status(403).json({ message: "Only sellers can add products." });
    return null;
  }
  return user.id;
}

// POST /products/upload-url
export async function getUploadUrl(req: Request, res: Response) {
  try {
    const sellerId = await requireSeller(req, res);
    if (!sellerId) return;

    const data = (req.body ?? {}) as Record<string, unknown>;
    const fileName = text(data.fileName);
    const fileSize = Number(data.fileSize);
    const mimeType = typeof data.mimeType === "string" ? data.mimeType : "";

    if (!fileName.toLowerCase().endsWith(".zip")) {
      return res.status(400).json({ message: "The product file must be a .zip file." });
    }
    if (!Number.isFinite(fileSize) || fileSize <= 0) {
      return res.status(400).json({ message: "The product file is empty." });
    }
    if (fileSize > MAX_ZIP_BYTES) {
      return res.status(400).json({ message: "The product file must be 50 MB or smaller." });
    }
    if (!isZipMimeType(mimeType)) {
      return res.status(400).json({ message: "The product file must be a ZIP archive." });
    }

    const result = await createUploadUrl(sellerId);
    if ("message" in result) {
      return res.status(result.status).json({ message: result.message });
    }
    return res.json(result);
  } catch (error) {
    console.error("Failed to create upload URL:", error);
    return res.status(500).json({ message: "Could not prepare the file upload." });
  }
}

// Reads only the allowed fields; returns an error message when something is invalid.
function readProductInput(body: unknown): ProductInput | string {
  const data = (body ?? {}) as Record<string, unknown>;
  const name = text(data.name);
  const shortDescription = text(data.shortDescription);
  const fullDescription = text(data.fullDescription);
  const thumbnailUrl = text(data.thumbnailUrl);
  const storageKey = text(data.storageKey);
  const fileName = text(data.fileName).split(/[\\/]/).pop() ?? "";
  const pricePaisa = Number(data.pricePaisa);
  const discountPricePaisa =
    data.discountPricePaisa == null ? undefined : Number(data.discountPricePaisa);

  if (name.length < 3 || name.length > 100) return "Product name must be 3 to 100 characters.";
  if (!ObjectId.isValid(text(data.categoryId))) return "Choose a category.";
  if (shortDescription.length < 20 || shortDescription.length > 200) {
    return "Short description must be 20 to 200 characters.";
  }
  if (fullDescription.length < 100 || fullDescription.length > 5000) {
    return "Full description must be 100 to 5000 characters.";
  }
  if (!isHttpsUrl(thumbnailUrl)) return "Thumbnail must be an https image URL.";

  const previews = Array.isArray(data.previewImages) ? data.previewImages : [];
  const previewImages = previews.map(text);
  if (previewImages.length < 1 || previewImages.length > 6) {
    return "Add 1 to 6 preview images.";
  }
  if (!previewImages.every(isHttpsUrl)) return "Preview images must be https image URLs.";

  const tags = Array.isArray(data.tags)
    ? [...new Set(data.tags.map((t) => text(t).toLowerCase()).filter(Boolean))]
    : [];
  if (tags.length < 1 || tags.length > 10 || tags.some((t) => t.length > 30)) {
    return "Add 1 to 10 tags of up to 30 characters.";
  }

  if (!Number.isInteger(pricePaisa) || pricePaisa < 1000 || pricePaisa > 10_000_000) {
    return "Regular price must be between 10 and 100,000 BDT.";
  }
  if (
    discountPricePaisa !== undefined &&
    (!Number.isInteger(discountPricePaisa) ||
      discountPricePaisa < 1000 ||
      discountPricePaisa >= pricePaisa)
  ) {
    return "Discount price must be lower than the regular price.";
  }
  if (!storageKey) return "Upload the product file.";
  if (!fileName || fileName.length > 200) return "Invalid product file name.";

  return {
    categoryId: new ObjectId(text(data.categoryId)),
    name,
    shortDescription,
    fullDescription,
    thumbnailUrl,
    previewImages,
    pricePaisa,
    discountPricePaisa,
    tags,
    storageKey,
    fileName,
  };
}

// POST /products
export async function addProduct(req: Request, res: Response) {
  try {
    const sellerId = await requireSeller(req, res);
    if (!sellerId) return;

    const input = readProductInput(req.body);
    if (typeof input === "string") {
      return res.status(400).json({ message: input });
    }

    const result = await createProduct(sellerId, input);
    if ("message" in result) {
      return res.status(result.status).json({ message: result.message });
    }
    return res.status(201).json({
      message: "Product submitted for admin approval.",
      productId: result.productId,
    });
  } catch (error) {
    console.error("Failed to create product:", error);
    return res.status(500).json({ message: "Could not submit the product." });
  }
}
