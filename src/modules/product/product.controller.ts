import type { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { oneOf, readPaging, readSearch, text } from "../../lib/query.ts";
import type { ProductFileType } from "./product.model.ts";
import {
  archiveSellerProduct,
  createProduct,
  createUploadUrl,
  deleteSellerProduct,
  fileTypeFromName,
  findPublicProduct,
  findPublicProducts,
  findSellerProducts,
  isAllowedBrowserType,
  MAX_FILE_BYTES,
  PRODUCT_FILE_TYPES,
  PRODUCT_STATUSES,
  PUBLIC_SORTS,
  SELLER_SORTS,
  unarchiveSellerProduct,
  updateSellerProduct,
  type ProductInput,
  type PublicProductSort,
} from "./product.service.ts";

function isHttpsUrl(value: string) {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

// POST /products/upload-url
export async function getUploadUrl(req: Request, res: Response) {
  try {
    const sellerId = req.user!.id;

    const data = (req.body ?? {}) as Record<string, unknown>;
    const fileName = text(data.fileName);
    const fileSize = Number(data.fileSize);
    const mimeType = typeof data.mimeType === "string" ? data.mimeType : "";

    // The extension decides the type; the contents are checked again after the upload.
    const fileType = fileTypeFromName(fileName);
    if (!fileType) {
      return res
        .status(400)
        .json({ message: "The product file must be a ZIP, PDF, FIG, PSD or PPTX file." });
    }
    if (!Number.isFinite(fileSize) || fileSize <= 0) {
      return res.status(400).json({ message: "The product file is empty." });
    }
    if (fileSize > MAX_FILE_BYTES) {
      return res.status(400).json({ message: "The product file must be 50 MB or smaller." });
    }
    if (!isAllowedBrowserType(fileType, mimeType)) {
      return res
        .status(400)
        .json({ message: `The file type does not match a .${fileType} file.` });
    }

    const result = await createUploadUrl(sellerId, fileType);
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
// The product file is needed for a new product; an update without one keeps the current file.
function readProductInput(body: unknown, fileRequired: boolean): ProductInput | string {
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
  if (fileRequired && !storageKey) return "Upload the product file.";
  if (storageKey && (!fileName || fileName.length > 200)) return "Invalid product file name.";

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
    const sellerId = req.user!.id;

    const input = readProductInput(req.body, true);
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

const isProductId = (id: string) => /^[0-9a-f]{24}$/i.test(id);

// PATCH /products/:id: saves the seller's changes and sends the product back for approval.
export async function updateMyProduct(req: Request, res: Response) {
  try {
    const id = String(req.params.id);
    if (!isProductId(id)) return res.status(400).json({ message: "Invalid product id." });

    const input = readProductInput(req.body, false);
    if (typeof input === "string") {
      return res.status(400).json({ message: input });
    }

    const error = await updateSellerProduct(req.user!.id, id, input);
    if (error) return res.status(error.status).json({ message: error.message });
    return res.json({ message: "Product updated. It is pending admin approval." });
  } catch (error) {
    console.error("Failed to update the product:", error);
    return res.status(500).json({ message: "Could not update the product." });
  }
}

// PATCH /products/:id/archive: hides the seller's product from the marketplace.
export async function archiveMyProduct(req: Request, res: Response) {
  try {
    const id = String(req.params.id);
    if (!isProductId(id)) return res.status(400).json({ message: "Invalid product id." });

    const error = await archiveSellerProduct(req.user!.id, id);
    if (error) return res.status(error.status).json({ message: error.message });
    return res.json({ message: "Product archived." });
  } catch (error) {
    console.error("Failed to archive the product:", error);
    return res.status(500).json({ message: "Could not archive the product." });
  }
}

// PATCH /products/:id/unarchive: puts an archived product back.
export async function unarchiveMyProduct(req: Request, res: Response) {
  try {
    const id = String(req.params.id);
    if (!isProductId(id)) return res.status(400).json({ message: "Invalid product id." });

    const result = await unarchiveSellerProduct(req.user!.id, id);
    if ("message" in result) return res.status(result.status).json({ message: result.message });

    const messages = {
      approved: "Your product is live again.",
      pending: "Your product is waiting for an admin's review.",
      rejected: "Your product is back in Rejected. Edit and resubmit it to sell it.",
      archived: "",
    };
    return res.json({ message: messages[result.newStatus] });
  } catch (error) {
    console.error("Failed to unarchive the product:", error);
    return res.status(500).json({ message: "Could not unarchive the product." });
  }
}

// DELETE /products/:id: only for products that nobody has ordered.
export async function deleteMyProduct(req: Request, res: Response) {
  try {
    const id = String(req.params.id);
    if (!isProductId(id)) return res.status(400).json({ message: "Invalid product id." });

    const error = await deleteSellerProduct(req.user!.id, id);
    if (error) return res.status(error.status).json({ message: error.message });
    return res.json({ message: "Product deleted." });
  } catch (error) {
    console.error("Failed to delete the product:", error);
    return res.status(500).json({ message: "Could not delete the product." });
  }
}

// GET /products/mine: only the signed-in seller's products (ownership comes from the token).
// ?search=kit&category=ui-kits&status=approved&sort=sales&page=2
export async function getMyProducts(req: Request, res: Response) {
  try {
    const result = await findSellerProducts(req.user!.id, {
      search: readSearch(req.query.search),
      category: text(req.query.category).toLowerCase(),
      status: oneOf(req.query.status, PRODUCT_STATUSES),
      sort: oneOf(req.query.sort, SELLER_SORTS) || "newest",
      ...readPaging(req.query, 10),
    });
    return res.json(result);
  } catch (error) {
    console.error("Failed to load seller products:", error);
    return res.status(500).json({ message: "Could not load your products." });
  }
}

// ---- GET /products (public: no login) ----

const MAX_PUBLIC_LIMIT = 48;
const MAX_PRICE_BDT = 100_000;

// Empty -> undefined; a whole number in [min, max] -> the number; anything else -> null (invalid).
function readWholeNumber(value: unknown, min: number, max: number) {
  const raw = text(value);
  if (!raw) return undefined;
  const number = Number(raw);
  return Number.isInteger(number) && number >= min && number <= max ? number : null;
}

// Price in BDT from the URL -> integer paisa. Empty -> undefined; invalid -> null.
function readPricePaisa(value: unknown) {
  const raw = text(value);
  if (!raw) return undefined;
  const bdt = Number(raw);
  if (!Number.isFinite(bdt) || bdt < 0 || bdt > MAX_PRICE_BDT) return null;
  return Math.round(bdt * 100);
}

export async function getProducts(req: Request, res: Response) {
  try {
    const query = req.query;
    const search = text(query.search).slice(0, 100);
    const category = text(query.category).toLowerCase();
    const seller = text(query.seller);
    const fileTypeText = text(query.fileType).toLowerCase();
    const sortText = text(query.sort) || "newest";
    const ratingText = text(query.rating);
    const rating = ratingText ? Number(ratingText) : undefined;
    const minPricePaisa = readPricePaisa(query.minPrice);
    const maxPricePaisa = readPricePaisa(query.maxPrice);
    const page = readWholeNumber(query.page, 1, 10_000);
    const limit = readWholeNumber(query.limit, 1, MAX_PUBLIC_LIMIT);

    if (category && !/^[a-z0-9-]{1,60}$/.test(category)) {
      return res.status(400).json({ message: "Invalid category." });
    }
    if (seller && !/^[0-9a-f]{24}$/i.test(seller)) {
      return res.status(400).json({ message: "Invalid seller." });
    }
    if (minPricePaisa === null || maxPricePaisa === null) {
      return res
        .status(400)
        .json({ message: `Prices must be numbers from 0 to ${MAX_PRICE_BDT.toLocaleString("en-US")} BDT.` });
    }
    if (
      minPricePaisa !== undefined &&
      maxPricePaisa !== undefined &&
      minPricePaisa > maxPricePaisa
    ) {
      return res
        .status(400)
        .json({ message: "The minimum price must not be higher than the maximum price." });
    }
    if (rating !== undefined && !(Number.isFinite(rating) && rating >= 0 && rating <= 5)) {
      return res.status(400).json({ message: "Rating must be a number from 0 to 5." });
    }
    if (fileTypeText && !PRODUCT_FILE_TYPES.includes(fileTypeText as ProductFileType)) {
      return res.status(400).json({ message: "File type must be zip, pdf, fig, psd or pptx." });
    }
    if (!PUBLIC_SORTS.includes(sortText as PublicProductSort)) {
      return res
        .status(400)
        .json({ message: "Sort must be newest, price-asc, price-desc, best-selling or top-rated." });
    }
    if (page === null || limit === null) {
      return res
        .status(400)
        .json({ message: `Page must be a whole number from 1, and limit from 1 to ${MAX_PUBLIC_LIMIT}.` });
    }

    const result = await findPublicProducts({
      search,
      category,
      seller,
      minPricePaisa,
      maxPricePaisa,
      rating: rating || undefined,
      fileType: (fileTypeText || undefined) as ProductFileType | undefined,
      sort: sortText as PublicProductSort,
      page: page ?? 1,
      limit: limit ?? 9,
    });
    return res.json(result);
  } catch (error) {
    console.error("Failed to load public products:", error);
    return res.status(500).json({ message: "Could not load products." });
  }
}

// GET /products/:id (public: no login)
export async function getProduct(req: Request, res: Response) {
  try {
    const id = String(req.params.id);
    const product = isProductId(id) ? await findPublicProduct(id) : null;
    if (!product) {
      return res.status(404).json({ message: "Product not found." });
    }
    return res.json({ product });
  } catch (error) {
    console.error("Failed to load the product:", error);
    return res.status(500).json({ message: "Could not load the product." });
  }
}
