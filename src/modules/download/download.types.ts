import type { ObjectId } from "mongodb";
import { db } from "../../config/db.ts";

/** The last time a buyer was allowed to download a product (one record per buyer and product). */
export interface Download {
  _id?: ObjectId;
  buyerId: string;
  productId: ObjectId;
  lastAccessedAt: Date;
}

export const downloadCollection = db.collection<Download>("downloads");

// Run once at startup. The unique index keeps one record per buyer and product.
export async function ensureDownloadIndexes() {
  await downloadCollection.createIndex({ buyerId: 1, productId: 1 }, { unique: true });
}
