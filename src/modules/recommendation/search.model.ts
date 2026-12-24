import type { ObjectId } from "mongodb";
import { db } from "../../config/db.ts";

/** What a signed-in buyer looked for. Only the topic is kept, never the sentence they typed. */
export interface Search {
  _id?: ObjectId;
  buyerId: string;
  /** The important words, for example "react dashboard". Can be empty when only a category was asked. */
  keyword: string;
  /** Category slug, or "" when the search fits no category. */
  category: string;
  createdAt: Date;
}

export const searchCollection = db.collection<Search>("searches");

const NINETY_DAYS = 90 * 24 * 60 * 60;

// Run once at startup: find a buyer's newest searches fast, and let MongoDB delete old ones itself.
export async function ensureSearchIndexes() {
  await searchCollection.createIndex({ buyerId: 1, createdAt: -1 });
  await searchCollection.createIndex({ createdAt: 1 }, { expireAfterSeconds: NINETY_DAYS });
}
