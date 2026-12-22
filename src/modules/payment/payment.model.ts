import type { ObjectId } from "mongodb";
import { db } from "../../config/db.ts";

export type Gateway = "stripe" | "sslcommerz";
export type PaymentStatus = "pending" | "paid" | "failed" | "cancelled" | "expired" | "review";

/** One payment attempt. A new attempt creates a new order and payment, so history is kept. */
export interface Payment {
  _id: ObjectId;
  orderId: ObjectId;
  buyerId: string;
  transactionId: string;
  gateway: Gateway;
  amountPaisa: number;
  currency: "BDT";
  status: PaymentStatus;
  /** Stripe Checkout Session id or SSLCommerz session key. */
  gatewaySessionId?: string;
  /** Stripe payment intent id or SSLCommerz bank transaction id. */
  providerReference?: string;
  /** Short result word from the gateway check (never the full gateway response). */
  validationStatus?: string;
  verifiedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

/** What a gateway check found out about a payment. */
export type PaymentResult = {
  status: PaymentStatus;
  validationStatus: string;
  providerReference?: string;
};

export const paymentCollection = db.collection<Payment>("payments");

// Run once at startup.
export async function ensurePaymentIndexes() {
  await paymentCollection.createIndex({ transactionId: 1 }, { unique: true });
  await paymentCollection.createIndex({ orderId: 1 }, { unique: true });
  await paymentCollection.createIndex(
    { gatewaySessionId: 1 },
    { unique: true, partialFilterExpression: { gatewaySessionId: { $type: "string" } } }
  );
  await paymentCollection.createIndex({ status: 1, createdAt: -1 });
}
