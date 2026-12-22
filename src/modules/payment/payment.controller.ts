import type { Request, Response } from "express";
import type Stripe from "stripe";
import { orderCollection, type OrderItem } from "../order/order.model.ts";
import { buildQuote, CheckoutError, findPurchaseDate } from "../order/order.service.ts";
import {
  cancelStripePayment,
  findPayment,
  getReturnUrl,
  handleStripeEvent,
  initPayment,
  verifyPayment,
} from "./payment.service.ts";
import type { BillingDetails } from "./sslcommerz.ts";
import { getStripe } from "./stripe.ts";

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

// Gateway errors can contain request details, so only the message is logged.
function sendError(res: Response, error: unknown, action: string) {
  if (error instanceof CheckoutError) {
    return res.status(error.status).json({ message: error.message });
  }
  console.error(`${action} failed:`, error instanceof Error ? error.message : "unknown error");
  return res.status(500).json({ message: "Something went wrong with the payment. Please try again." });
}

// What a buyer may see of an order item: sellers' earnings and the commission stay on the server.
function buyerItem(item: OrderItem) {
  return {
    productId: item.productId.toString(),
    name: item.name,
    thumbnailUrl: item.thumbnailUrl,
    fileType: item.fileType,
    pricePaisa: item.pricePaisa,
    sellingPricePaisa: item.sellingPricePaisa,
  };
}

// POST /payments/quote: checks the products and returns the order summary. Saves nothing.
export async function getQuote(req: Request, res: Response) {
  try {
    const quote = await buildQuote(req.body?.productIds, req.user!.id);
    return res.json({
      items: quote.items.map(buyerItem),
      subtotalPaisa: quote.subtotalPaisa,
      discountPaisa: quote.discountPaisa,
      totalPaisa: quote.totalPaisa,
    });
  } catch (error) {
    return sendError(res, error, "Quote");
  }
}

// SSLCommerz needs contact details. Returns an error message when one is invalid.
function readBilling(data: Record<string, unknown>): BillingDetails | string {
  const phone = text(data.phone).replace(/[\s-]/g, "");
  const address = text(data.address);
  const city = text(data.city);
  const postcode = text(data.postcode);

  if (!/^(\+?88)?01[3-9]\d{8}$/.test(phone)) return "Enter a valid Bangladeshi mobile number.";
  if (address.length < 5 || address.length > 50) return "Address must be 5 to 50 characters.";
  if (city.length < 2 || city.length > 50) return "City must be 2 to 50 characters.";
  if (!/^\d{4}$/.test(postcode)) return "Postcode must be 4 digits.";
  return { phone, address, city, postcode };
}

// POST /payments/init: creates the pending order and returns the gateway page URL.
export async function startPayment(req: Request, res: Response) {
  try {
    const data = (req.body ?? {}) as Record<string, unknown>;
    const gateway = data.gateway;
    if (gateway !== "stripe" && gateway !== "sslcommerz") {
      return res.status(400).json({ message: "Choose Stripe or SSLCommerz." });
    }
    const billing = gateway === "sslcommerz" ? readBilling(data) : null;
    if (typeof billing === "string") {
      return res.status(400).json({ message: billing });
    }

    const result = await initPayment(req.user!, {
      productIds: data.productIds,
      gateway,
      expectedPaisa: Number(data.expectedPaisa),
      billing,
    });
    return res.json(result);
  } catch (error) {
    return sendError(res, error, "Payment start");
  }
}

// POST /payments/status: the buyer's own payment, checked with the gateway while it is open.
export async function getPaymentStatus(req: Request, res: Response) {
  try {
    const transactionId = text(req.body?.transactionId);
    const buyerId = req.user!.id;
    let payment = await findPayment(transactionId, buyerId);

    try {
      await verifyPayment(payment);
    } catch (error) {
      // The gateway did not answer: keep the saved status, the buyer can check again.
      console.error("Payment check failed:", error instanceof Error ? error.message : "unknown error");
    }

    payment = await findPayment(transactionId, buyerId);
    const order = await orderCollection.findOne({ _id: payment.orderId, buyerId });
    if (!order) throw new CheckoutError(404, "Order not found.");
    return res.json({
      transactionId: payment.transactionId,
      orderId: payment.orderId.toString(),
      gateway: payment.gateway,
      status: payment.status,
      amountPaisa: payment.amountPaisa,
      items: order.items.map(buyerItem),
      subtotalPaisa: order.subtotalPaisa,
      discountPaisa: order.discountPaisa,
      // When it was paid, or when an unpaid attempt was started.
      date: order.paidAt ?? order.createdAt,
    });
  } catch (error) {
    return sendError(res, error, "Payment status");
  }
}

// POST /payments/stripe/cancel: closes the buyer's own open Stripe page.
export async function cancelPayment(req: Request, res: Response) {
  try {
    const payment = await findPayment(text(req.body?.transactionId), req.user!.id);
    await cancelStripePayment(payment);
    const current = await findPayment(payment.transactionId);
    return res.json({ status: current.status });
  } catch (error) {
    return sendError(res, error, "Stripe cancel");
  }
}

// GET /orders/ownership/:productId: has this buyer paid for the product?
export async function getOwnership(req: Request, res: Response) {
  try {
    const productId = String(req.params.productId);
    if (!/^[0-9a-f]{24}$/i.test(productId)) {
      return res.status(400).json({ message: "Invalid product id." });
    }
    const purchasedAt = await findPurchaseDate(req.user!.id, productId);
    return res.json({ purchased: purchasedAt !== null, purchasedAt });
  } catch (error) {
    return sendError(res, error, "Ownership check");
  }
}

// POST /payments/stripe/webhook: registered in app.ts before express.json(), because Stripe
// signs the raw request body.
export async function stripeWebhook(req: Request, res: Response) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!secret) {
    return res.status(503).json({ message: "The Stripe webhook is not configured." });
  }

  let event: Stripe.Event;
  try {
    event = getStripe().webhooks.constructEvent(
      req.body,
      req.headers["stripe-signature"] ?? "",
      secret
    );
  } catch {
    console.error("Stripe webhook refused: invalid signature");
    return res.status(400).json({ message: "Invalid webhook signature." });
  }

  try {
    await handleStripeEvent(event);
    console.log(`Stripe webhook handled: ${event.type} (${event.id})`);
    return res.json({ received: true });
  } catch (error) {
    // A 500 makes Stripe send the event again later.
    return sendError(res, error, "Stripe webhook");
  }
}

// The status words SSLCommerz sends in an IPN for a payment that did not succeed.
const closedStatuses: Record<string, "failed" | "cancelled" | "expired"> = {
  FAILED: "failed",
  CANCELLED: "cancelled",
  EXPIRED: "expired",
  UNATTEMPTED: "expired",
};

async function findSslPayment(req: Request) {
  const payment = await findPayment(text(req.body?.tran_id));
  if (payment.gateway !== "sslcommerz") throw new CheckoutError(404, "Payment not found.");
  return payment;
}

// POST /payments/sslcommerz/success | fail | cancel: SSLCommerz sends the buyer's browser here.
// The body is never trusted; the result page shows whatever the SSLCommerz API confirmed.
function handleSslReturn(closedAs?: "failed" | "cancelled") {
  return async (req: Request, res: Response) => {
    try {
      await verifyPayment(await findSslPayment(req), text(req.body?.val_id), closedAs);
    } catch (error) {
      // Stay pending; the buyer can check again on the result page.
      console.error("SSLCommerz return failed:", error instanceof Error ? error.message : "unknown");
    }
    return res.redirect(303, getReturnUrl(text(req.body?.tran_id)));
  };
}

export const sslSuccess = handleSslReturn();
export const sslFail = handleSslReturn("failed");
export const sslCancel = handleSslReturn("cancelled");

// POST /payments/sslcommerz/ipn: server-to-server message, sent even if the browser was closed.
export async function sslIpn(req: Request, res: Response) {
  try {
    const payment = await findSslPayment(req);
    await verifyPayment(payment, text(req.body?.val_id), closedStatuses[text(req.body?.status)]);
    console.log(`SSLCommerz IPN handled: ${payment.transactionId}`);
    return res.json({ received: true });
  } catch (error) {
    return sendError(res, error, "SSLCommerz IPN");
  }
}
