import { MongoServerError, ObjectId } from "mongodb";
import type Stripe from "stripe";
import { client } from "../../config/db.ts";
import { cartCollection } from "../cart/cart.model.ts";
import { orderCollection, type Order, type OrderStatus } from "../order/order.model.ts";
import { buildQuote, CheckoutError } from "../order/order.service.ts";
import { productCollection } from "../product/product.model.ts";
import type { AuthUser } from "../user/user.model.ts";
import {
  paymentCollection,
  type Gateway,
  type Payment,
  type PaymentResult,
  type PaymentStatus,
} from "./payment.model.ts";
import {
  checkSslPayment,
  createSslSession,
  getSslStore,
  type BillingDetails,
} from "./sslcommerz.ts";
import { checkStripePayment, createStripeSession, getStripe } from "./stripe.ts";

// A payment whose gateway page never opened is closed after this time.
const NOT_STARTED_AFTER_MS = 5 * 60 * 1000;

const orderStatusFor: Record<PaymentStatus, OrderStatus> = {
  pending: "pending",
  paid: "completed",
  failed: "failed",
  cancelled: "cancelled",
  expired: "cancelled",
  review: "review",
};

/** The one page the buyer comes back to. It shows the result; it never decides it. */
export function getReturnUrl(transactionId: string) {
  const clientUrl = new URL(process.env.CLIENT_HOST_URL || "http://localhost:3000").origin;
  return `${clientUrl}/checkout/return?payment=${encodeURIComponent(transactionId)}`;
}

export type InitInput = {
  productIds: unknown;
  gateway: Gateway;
  expectedPaisa: number;
  billing: BillingDetails | null;
};

// Creates a pending order + payment, then opens the gateway page.
export async function initPayment(buyer: AuthUser, input: InitInput) {
  // Stop early when the gateway is not configured.
  if (input.gateway === "stripe") getStripe();
  else getSslStore();

  // 1. Read prices again from MongoDB; the browser's total is only used to notice a change.
  const quote = await buildQuote(input.productIds, buyer.id);
  if (quote.totalPaisa !== input.expectedPaisa) {
    throw new CheckoutError(409, "The price has changed. Check the new total and pay again.");
  }

  const now = new Date();
  const order: Order = {
    _id: new ObjectId(),
    buyerId: buyer.id,
    buyerName: buyer.name,
    buyerEmail: buyer.email,
    ...quote,
    currency: "BDT",
    paymentStatus: "pending",
    orderStatus: "pending",
    reserved: true,
    createdAt: now,
    updatedAt: now,
  };
  const payment: Payment = {
    _id: new ObjectId(),
    orderId: order._id,
    buyerId: buyer.id,
    transactionId: `PM${new ObjectId().toString()}`,
    gateway: input.gateway,
    amountPaisa: order.totalPaisa,
    currency: "BDT",
    status: "pending",
    createdAt: now,
    updatedAt: now,
  };

  // 2. Save both together. The unique index rejects a second open order for the same product.
  try {
    await client.withSession((session) =>
      session.withTransaction(async () => {
        await orderCollection.insertOne(order, { session });
        await paymentCollection.insertOne(payment, { session });
      })
    );
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) {
      return findOpenPayment(order);
    }
    throw error;
  }

  // 3. Open the gateway page (outside the database transaction).
  const page =
    input.gateway === "stripe"
      ? await createStripeSession(payment, order, getReturnUrl(payment.transactionId))
      : await createSslSession(payment, order, input.billing!);
  if (!page) {
    await finalizePayment(payment, { status: "failed", validationStatus: "init_rejected" });
    throw new CheckoutError(502, "The payment gateway could not start this payment.");
  }

  await paymentCollection.updateOne(
    { _id: payment._id },
    { $set: { gatewaySessionId: page.sessionId, updatedAt: new Date() } }
  );
  return { transactionId: payment.transactionId, paymentUrl: page.url };
}

// The buyer already has an open checkout with one of these products: send its reference back.
async function findOpenPayment(order: Order) {
  const openOrder = await orderCollection.findOne({
    buyerId: order.buyerId,
    reserved: true,
    paymentStatus: "pending",
    "items.productId": { $in: order.items.map((item) => item.productId) },
  });
  const payment = openOrder && (await paymentCollection.findOne({ orderId: openOrder._id }));
  if (!payment) {
    throw new CheckoutError(409, "You already bought this product or its payment is in review.");
  }
  return { transactionId: payment.transactionId };
}

export async function findPayment(transactionId: string, buyerId?: string) {
  const payment = await paymentCollection.findOne({
    transactionId,
    ...(buyerId ? { buyerId } : {}),
  });
  if (!payment) throw new CheckoutError(404, "Payment not found.");
  return payment;
}

// Saves a checked result on the payment and the order together. Both gateways use this.
// Repeated webhooks/IPNs are safe: only the first one matches the filter and counts the sale.
export async function finalizePayment(payment: Payment, result: PaymentResult): Promise<void> {
  if (result.status === "pending") return;
  const isPaid = result.status === "paid";

  // A closed attempt can still turn out to be paid (the buyer paid late). Nothing else may
  // change a closed payment, and a paid payment or one in review never changes here.
  const canChangeFrom: PaymentStatus[] =
    isPaid || result.status === "review"
      ? ["pending", "failed", "cancelled", "expired"]
      : ["pending"];

  try {
    await client.withSession((session) =>
      session.withTransaction(async () => {
        const now = new Date();
        const saved = await paymentCollection.updateOne(
          { _id: payment._id, status: { $in: canChangeFrom } },
          {
            $set: {
              status: result.status,
              validationStatus: result.validationStatus,
              updatedAt: now,
              ...(result.providerReference ? { providerReference: result.providerReference } : {}),
              ...(isPaid ? { verifiedAt: now } : {}),
            },
          },
          { session }
        );
        if (saved.modifiedCount === 0) return; // Already handled.

        const order = await orderCollection.findOneAndUpdate(
          { _id: payment.orderId },
          {
            $set: {
              paymentStatus: result.status,
              orderStatus: orderStatusFor[result.status],
              updatedAt: now,
              ...(isPaid ? { paidAt: now, reserved: true } : {}),
              // Failed, cancelled and expired orders free the products for a new attempt.
              ...(isPaid || result.status === "review" ? {} : { reserved: false }),
            },
          },
          { session }
        );
        if (!order) throw new Error("Order not found for the payment");

        if (isPaid) {
          const productIds = order.items.map((item) => item.productId);
          await productCollection.updateMany(
            { _id: { $in: productIds } },
            { $inc: { totalSales: 1 } },
            { session }
          );
          // Bought products leave the buyer's cart.
          await cartCollection.deleteMany(
            { buyerId: order.buyerId, productId: { $in: productIds } },
            { session }
          );
        }
      })
    );
  } catch (error) {
    // Paid late, but the buyer already has a newer order for the product: a person must check it.
    if (isPaid && error instanceof MongoServerError && error.code === 11000) {
      return finalizePayment(payment, { ...result, status: "review", validationStatus: "duplicate" });
    }
    throw error;
  }
}

// Asks the gateway for the real state of a payment and saves it.
export async function verifyPayment(
  payment: Payment,
  valId?: string,
  closedAs?: "failed" | "cancelled" | "expired"
) {
  if (payment.status === "paid" || payment.status === "review") return;

  // The buyer never got a payment page (the gateway did not answer), so nothing can be paid.
  if (!payment.gatewaySessionId) {
    if (Date.now() - payment.createdAt.getTime() > NOT_STARTED_AFTER_MS) {
      await finalizePayment(payment, { status: "failed", validationStatus: "not_started" });
    }
    return;
  }

  const result =
    payment.gateway === "stripe"
      ? await checkStripePayment(payment)
      : await checkSslPayment(payment, valId, closedAs);
  await finalizePayment(payment, result);
}

// Closes an open Stripe page. If the buyer paid at the same moment, Stripe refuses to expire the
// session and the check below saves the payment as paid instead.
export async function cancelStripePayment(payment: Payment) {
  if (payment.gateway !== "stripe" || payment.status !== "pending" || !payment.gatewaySessionId) {
    throw new CheckoutError(409, "This payment cannot be cancelled.");
  }
  const session = await getStripe()
    .checkout.sessions.expire(payment.gatewaySessionId)
    .catch(() => null);
  if (session?.status === "expired") {
    await finalizePayment(payment, { status: "cancelled", validationStatus: "cancelled" });
  } else {
    await verifyPayment(payment);
  }
}

// Handles a Stripe event whose signature was already checked.
export async function handleStripeEvent(event: Stripe.Event) {
  if (event.livemode) return;

  if (event.type === "payment_intent.payment_failed") {
    // A declined card can be tried again on the same Stripe page, so the payment stays pending.
    await paymentCollection.updateOne(
      {
        gateway: "stripe",
        status: "pending",
        transactionId: event.data.object.metadata.transactionId ?? "",
      },
      { $set: { validationStatus: "card_declined", updatedAt: new Date() } }
    );
    return;
  }

  if (
    event.type === "checkout.session.completed" ||
    event.type === "checkout.session.expired" ||
    event.type === "checkout.session.async_payment_succeeded" ||
    event.type === "checkout.session.async_payment_failed"
  ) {
    const payment = await paymentCollection.findOne({
      gateway: "stripe",
      gatewaySessionId: event.data.object.id,
    });
    if (!payment) return; // Not one of our sessions.
    await verifyPayment(payment);

    if (event.type === "checkout.session.async_payment_failed") {
      // Does nothing when the check above already saved the payment as paid.
      await finalizePayment(payment, { status: "failed", validationStatus: "async_failed" });
    }
  }
}
