import type { ObjectId } from "mongodb";
import { db } from "../../config/db.ts";

export type ProductStatus = "pending" | "approved" | "rejected" | "archived";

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
  fileType: "zip";
  /** Size in bytes, read from Supabase (not trusted from the browser). */
  fileSize: number;
  status: ProductStatus;
  rejectionReason?: string;
  totalSales: number;
  averageRating: number;
  totalReviews: number;
  createdAt: Date;
  updatedAt: Date;
}

export const productCollection = db.collection<Product>("products");

// Run once at startup: one product per stored file.
export async function ensureProductIndexes() {
  await productCollection.createIndex({ storageKey: 1 }, { unique: true });
}
