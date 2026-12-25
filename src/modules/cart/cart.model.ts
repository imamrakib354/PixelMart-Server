import type { ObjectId } from "mongodb";
import { db } from "../../config/db.ts";

/** One product in one buyer's cart. Names and prices are always read from the product itself. */
export interface CartItem {
  _id?: ObjectId;
  buyerId: string;
  productId: ObjectId;
  createdAt: Date;
}

export const cartCollection = db.collection<CartItem>("cart");

// Run once at startup. The unique index keeps a product only once in a buyer's cart.
export async function ensureCartIndexes() {
  await cartCollection.createIndex({ buyerId: 1, productId: 1 }, { unique: true });
  await cartCollection.createIndex({ productId: 1 });
}
