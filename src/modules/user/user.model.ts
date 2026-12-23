import type { ObjectId } from "mongodb";
import { db } from "../../config/db.ts";

// A document in Better Auth's own "user" collection (Better Auth creates and owns it).
export interface UserDocument {
  _id: ObjectId;
  name: string;
  email: string;
  image?: string | null;
  /** Phone and bio are ours: Better Auth does not know them. Sellers use their store details. */
  phone?: string;
  bio?: string;
  role?: "buyer" | "seller" | "admin";
  banned?: boolean;
  createdAt: Date;
  updatedAt?: Date;
}

// The safe user attached to req.user after the JWT is verified.
export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role?: "buyer" | "seller" | "admin";
  banned: boolean;
}

export const userCollection = db.collection<UserDocument>("user");

// Run once at startup: the newest-first user list and the monthly registrations chart.
export async function ensureUserIndexes() {
  await userCollection.createIndex({ createdAt: -1 });
}
