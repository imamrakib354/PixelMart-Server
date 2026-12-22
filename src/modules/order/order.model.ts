import type { ObjectId } from "mongodb";
import { db } from "../../config/db.ts";
import type { PaymentStatus } from "../payment/payment.model.ts";
import type { ProductFileType } from "../product/product.model.ts";

export type OrderStatus = "pending" | "completed" | "failed" | "cancelled" | "review";

/** One product as it was at purchase time. Later product changes never change an order. */
export interface OrderItem {
  productId: ObjectId;
  sellerId: string;
  name: string;
  thumbnailUrl: string;
  fileType: ProductFileType;
  quantity: 1;
  /** Regular price. */
  pricePaisa: number;
  /** What the buyer really pays (the discount price when there is one). */
  sellingPricePaisa: number;
  /** PixelMart's 10% of the selling price. */
  commissionPaisa: number;
  /** The seller's part: selling price minus commission. */
  earningsPaisa: number;
}

export interface Order {
  _id: ObjectId;
  buyerId: string;
  buyerName: string;
  buyerEmail: string;
  items: OrderItem[];
  subtotalPaisa: number;
  discountPaisa: number;
  totalPaisa: number;
  currency: "BDT";
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  /** True while the order is pending, paid or in review: the buyer cannot order these products again. */
  reserved: boolean;
  createdAt: Date;
  updatedAt: Date;
  paidAt?: Date;
}

export const orderCollection = db.collection<Order>("orders");

// Run once at startup. The unique index stops a buyer from having two open or paid orders for
// the same product (repeated Pay clicks, two tabs). Failed and cancelled orders are not in it.
export async function ensureOrderIndexes() {
  await orderCollection.createIndex(
    { buyerId: 1, "items.productId": 1 },
    { unique: true, partialFilterExpression: { reserved: true } }
  );
  await orderCollection.createIndex({ buyerId: 1, createdAt: -1 });
  await orderCollection.createIndex({ "items.sellerId": 1, paymentStatus: 1, paidAt: -1 });
  await orderCollection.createIndex({ "items.productId": 1 });
  // Dashboards: one buyer's paid orders (newest first), and all paid orders by payment date.
  await orderCollection.createIndex({ buyerId: 1, paymentStatus: 1, paidAt: -1 });
  await orderCollection.createIndex({ paymentStatus: 1, paidAt: -1 });
}
