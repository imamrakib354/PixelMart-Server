import { db } from "../../config/db.ts";

export interface SellerApplication {
  userId: string;
  applicantName: string;
  applicantEmail: string;
  storeName: string;
  storeDescription: string;
  contactEmail: string;
  contactPhone: string;
  portfolioUrl?: string;
  status: "pending" | "approved" | "rejected";
  // Set by an admin when the application is reviewed.
  rejectionReason?: string;
  reviewedAt?: Date;
  reviewedBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

export const sellerApplicationCollection =
  db.collection<SellerApplication>("sellerApplications");

// One application per user (current single-application flow). Run once at startup.
export async function ensureSellerIndexes() {
  await sellerApplicationCollection.createIndex({ userId: 1 }, { unique: true });
  // The status tabs, the pending count and the review queue.
  await sellerApplicationCollection.createIndex({ status: 1, createdAt: -1 });
}
