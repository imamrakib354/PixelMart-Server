import type { ObjectId } from "mongodb";
import { db } from "../../config/db.ts";

export type ProductStatus = "pending" | "approved" | "rejected" | "archived";

/** Product file formats a seller can upload (all stored in the private bucket). */
export type ProductFileType = "zip" | "pdf" | "fig" | "psd" | "pptx";

export interface Product {
  _id?: ObjectId;
  sellerId: string;
  categoryId: ObjectId;
  name: string;
  shortDescription: string;
  fullDescription: string;
  thumbnailUrl: string;
  previewImages: string[];
  /** Integer paisa (BDT x 100), as in docs/api/API_CONVENTIONS.md. */
  pricePaisa: number;
  discountPricePaisa?: number;
  currency: "BDT";
  tags: string[];
  /** Private Supabase object path. Never returned by public APIs. */
  storageKey: string;
  fileName: string;
  /** Read from the stored file name and checked against the file contents. */
  fileType: ProductFileType;
  /** Size in bytes, read from Supabase (not trusted from the browser). */
  fileSize: number;
  status: ProductStatus;
  /** Written by an admin when rejecting; removed when the product is approved or archived. */
  rejectionReason?: string;
  /** Written by an admin when archiving; removed when the product is approved or rejected. */
  archiveReason?: string;
  /** Saved when the seller archives, so unarchiving can put the product back as it was. */
  statusBeforeArchive?: ProductStatus;
  totalSales: number;
  averageRating: number;
  totalReviews: number;
  createdAt: Date;
  updatedAt: Date;
}

export const productCollection = db.collection<Product>("products");

// Run once at startup: one product per stored file, plus indexes for the admin status tabs,
// the seller's own product list and the public newest / best-selling lists.
export async function ensureProductIndexes() {
  await productCollection.createIndex({ storageKey: 1 }, { unique: true });
  await productCollection.createIndex({ status: 1, createdAt: -1 });
  await productCollection.createIndex({ sellerId: 1, createdAt: -1 });
  await productCollection.createIndex({ status: 1, totalSales: -1 });
  // The homepage: best rated first, equal ratings by number of sales.
  await productCollection.createIndex({ status: 1, averageRating: -1, totalSales: -1, _id: -1 });
}
