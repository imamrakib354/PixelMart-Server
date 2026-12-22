import { ObjectId } from "mongodb";
import { productCollection, type Product } from "../product/product.model.ts";
import { userCollection } from "../user/user.model.ts";
import { orderCollection, type OrderItem } from "./order.model.ts";

const MAX_ITEMS = 20;

// An expected checkout problem together with the HTTP status to send.
export class CheckoutError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// Copies what the order must remember and splits the price: 10% PixelMart, the rest the seller.
function createOrderItem(product: Product & { _id: ObjectId }): OrderItem {
  const gross = product.discountPricePaisa ?? product.pricePaisa;
  if (
    !Number.isInteger(gross) ||
    !Number.isInteger(product.pricePaisa) ||
    gross <= 0 ||
    gross > product.pricePaisa
  ) {
    throw new CheckoutError(422, `"${product.name}" has an invalid price.`);
  }
  const commissionPaisa = Math.round(gross / 10);

  return {
    productId: product._id,
    sellerId: product.sellerId,
    name: product.name,
    thumbnailUrl: product.thumbnailUrl,
    fileType: product.fileType,
    quantity: 1,
    pricePaisa: product.pricePaisa,
    sellingPricePaisa: gross,
    commissionPaisa,
    earningsPaisa: gross - commissionPaisa,
  };
}

// Checks the chosen products in MongoDB and calculates the totals. Nothing is saved.
// Only the product ids come from the browser; prices and sellers always come from the database.
export async function buildQuote(productIds: unknown, buyerId: string) {
  if (!Array.isArray(productIds) || productIds.length < 1 || productIds.length > MAX_ITEMS) {
    throw new CheckoutError(400, `Choose 1 to ${MAX_ITEMS} products.`);
  }
  if (!productIds.every((id) => typeof id === "string" && /^[0-9a-f]{24}$/i.test(id))) {
    throw new CheckoutError(400, "Invalid product id.");
  }
  if (new Set(productIds.map((id) => id.toLowerCase())).size !== productIds.length) {
    throw new CheckoutError(400, "The same product was added twice.");
  }

  const ids = productIds.map((id) => new ObjectId(id));
  const products = await productCollection
    .find({ _id: { $in: ids }, status: "approved" }, { projection: { storageKey: 0 } })
    .toArray();
  if (products.length !== ids.length) {
    throw new CheckoutError(404, "A product is not available any more.");
  }
  if (products.some((product) => product.sellerId === buyerId)) {
    throw new CheckoutError(403, "You cannot buy your own product.");
  }

  // Every seller must still be an active seller.
  const sellerIds = [...new Set(products.map((product) => product.sellerId))];
  const activeSellers = await userCollection.countDocuments({
    _id: { $in: sellerIds.map((id) => new ObjectId(id)) },
    role: "seller",
    banned: { $ne: true },
  });
  if (activeSellers !== sellerIds.length) {
    throw new CheckoutError(409, "This seller is not selling right now.");
  }

  const owned = await orderCollection.findOne({
    buyerId,
    paymentStatus: "paid",
    "items.productId": { $in: ids },
  });
  if (owned) {
    throw new CheckoutError(409, "You already own this product.");
  }

  const items = products.map(createOrderItem);
  const subtotalPaisa = items.reduce((sum, item) => sum + item.pricePaisa, 0);
  const totalPaisa = items.reduce((sum, item) => sum + item.sellingPricePaisa, 0);
  return { items, subtotalPaisa, discountPaisa: subtotalPaisa - totalPaisa, totalPaisa };
}

// When the buyer paid for this product (null = not bought).
export async function findPurchaseDate(buyerId: string, productId: string) {
  const order = await orderCollection.findOne(
    { buyerId, paymentStatus: "paid", "items.productId": new ObjectId(productId) },
    { projection: { paidAt: 1 } }
  );
  return order?.paidAt ?? null;
}
