import Stripe from "stripe";
import type { Order } from "../order/order.model.ts";
import { CheckoutError } from "../order/order.service.ts";
import type { Payment, PaymentResult } from "./payment.model.ts";

// Only Stripe TEST keys are accepted in this project, so no real card can be charged.
export function getStripe() {
  const key = process.env.STRIPE_SECRET_KEY?.trim() ?? "";
  if (!key.startsWith("sk_test_")) {
    throw new CheckoutError(503, "Stripe test payments are not configured.");
  }
  return new Stripe(key, { timeout: 15_000 });
}

// Opens a hosted Stripe Checkout page. Returns null when Stripe rejects the request.
export async function createStripeSession(payment: Payment, order: Order, returnUrl: string) {
  const metadata = {
    orderId: order._id.toString(),
    transactionId: payment.transactionId,
  };

  try {
    const session = await getStripe().checkout.sessions.create(
      {
        mode: "payment",
        allowed_payment_method_types: ["card"],
        line_items: order.items.map((item) => ({
          quantity: item.quantity,
          price_data: {
            currency: "bdt",
            unit_amount: item.sellingPricePaisa,
            product_data: { name: item.name },
          },
        })),
        customer_email: order.buyerEmail,
        metadata,
        payment_intent_data: { metadata },
        success_url: returnUrl,
        cancel_url: returnUrl,
      },
      // The same transaction can never open two Stripe sessions.
      { idempotencyKey: payment.transactionId }
    );
    if (!session.url) return null;
    return { sessionId: session.id, url: session.url };
  } catch (error) {
    if (error instanceof Stripe.errors.StripeInvalidRequestError) {
      console.error("Stripe rejected the checkout session:", error.code ?? error.type);
      return null;
    }
    throw error;
  }
}

// Compares the session from Stripe with our own payment record.
export function readStripeSession(
  payment: Payment,
  session: Stripe.Checkout.Session
): PaymentResult {
  if (session.status === "expired") return { status: "expired", validationStatus: "expired" };
  if (session.status !== "complete" || session.payment_status !== "paid") {
    return { status: "pending", validationStatus: session.payment_status };
  }

  const matches =
    session.livemode === false &&
    session.id === payment.gatewaySessionId &&
    session.metadata?.orderId === payment.orderId.toString() &&
    session.metadata?.transactionId === payment.transactionId &&
    session.amount_total === payment.amountPaisa &&
    session.currency === "bdt";
  const providerReference =
    typeof session.payment_intent === "string" ? session.payment_intent : undefined;

  // Paid, but not what we asked for: a person has to look at it.
  if (!matches) return { status: "review", validationStatus: "mismatch", providerReference };
  return { status: "paid", validationStatus: "paid", providerReference };
}

// Asks Stripe for the current state of the payment's session.
export async function checkStripePayment(payment: Payment): Promise<PaymentResult> {
  if (!payment.gatewaySessionId) return { status: "pending", validationStatus: "no_session" };
  const session = await getStripe().checkout.sessions.retrieve(payment.gatewaySessionId);
  return readStripeSession(payment, session);
}
