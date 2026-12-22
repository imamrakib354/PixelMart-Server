import type { ObjectId } from "mongodb";
import { db } from "../../config/db.ts";

export type ReviewStatus = "published" | "removed";

export interface Review {
  _id: ObjectId;
  productId: ObjectId;
  buyerId: string;
  /** Whole number from 1 to 5. */
  rating: number;
  comment: string;
  status: ReviewStatus;
  /** Set only when an admin removed the review. */
  moderationReason?: string;
  moderatedBy?: string;
  moderatedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type ReviewSort = "newest" | "oldest" | "highest" | "lowest";
export const REVIEW_SORTS: ReviewSort[] = ["newest", "oldest", "highest", "lowest"];

export const MAX_COMMENT = 1000;
export const MAX_REASON = 300;

export const reviewCollection = db.collection<Review>("reviews");

// Run once at startup. The unique index allows one review per buyer and product. A review removed
// by an admin keeps its record, so the buyer cannot write a new one to get around the moderation.
export async function ensureReviewIndexes() {
  await reviewCollection.createIndex({ buyerId: 1, productId: 1 }, { unique: true });
  await reviewCollection.createIndex({ productId: 1, status: 1, createdAt: -1 });
  await reviewCollection.createIndex({ status: 1, createdAt: -1 });
}

// A problem the user can understand, with the status code to send.
export class ReviewError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
