import { ObjectId } from "mongodb";
import { buildQuote, CheckoutError, MAX_ITEMS } from "../order/order.service.ts";
import { productCollection } from "../product/product.model.ts";
import {
  effectivePrice,
  toPublicProducts,
  type PublicProductRow,
} from "../product/product.service.ts";
import { userCollection } from "../user/user.model.ts";
import { cartCollection } from "./cart.model.ts";

// The buyer's cart, newest first. Prices come from the products, so they are never old.
export async function findCart(buyerId: string) {
  const cart = await cartCollection.find({ buyerId }).sort({ createdAt: -1, _id: -1 }).toArray();

  const rows = await productCollection
    .aggregate<PublicProductRow & { status: string }>([
      { $match: { _id: { $in: cart.map((item) => item.productId) } } },
      { $addFields: { effectivePricePaisa: effectivePrice } },
    ])
    .toArray();
  const products = await toPublicProducts(rows);

  const activeSellers = await userCollection
    .find(
      {
        _id: { $in: rows.map((row) => new ObjectId(row.sellerId)) },
        role: "seller",
        banned: { $ne: true },
      },
      { projection: { _id: 1 } }
    )
    .toArray();
  const sellerIds = activeSellers.map((seller) => seller._id.toString());

  // Keeps the cart's own order. `available` is false when the product cannot be bought now.
  return cart.flatMap((item) => {
    const index = rows.findIndex((row) => row._id.equals(item.productId));
    const row = rows[index];
    if (!row) return [];
    const available = row.status === "approved" && sellerIds.includes(row.sellerId);
    return [{ ...products[index], available }];
  });
}

// Only the ids: for the number in the sidebar and the button on the product page.
export async function findCartIds(buyerId: string) {
  const cart = await cartCollection.find({ buyerId }).toArray();
  return cart.map((item) => item.productId.toString());
}

export async function addToCart(buyerId: string, productId: unknown) {
  // The same checks as checkout: approved, active seller, not their own and not bought already.
  await buildQuote([productId], buyerId);

  if ((await cartCollection.countDocuments({ buyerId })) >= MAX_ITEMS) {
    throw new CheckoutError(409, `Your cart can hold ${MAX_ITEMS} products. Remove one first.`);
  }

  // Adding the same product twice changes nothing.
  await cartCollection.updateOne(
    { buyerId, productId: new ObjectId(String(productId)) },
    { $setOnInsert: { createdAt: new Date() } },
    { upsert: true }
  );
}

export async function removeFromCart(buyerId: string, productId: string) {
  await cartCollection.deleteOne({ buyerId, productId: new ObjectId(productId) });
}
