import type { Order } from "../order/order.model.ts";
import { CheckoutError } from "../order/order.service.ts";
import type { Payment, PaymentResult } from "./payment.model.ts";

const SANDBOX_URL = "https://sandbox.sslcommerz.com";

// An SSLCommerz page nobody paid on is treated as expired after this time.
const ABANDONED_AFTER_MS = 30 * 60 * 1000;

export type BillingDetails = { phone: string; address: string; city: string; postcode: string };

/** The fields we read from SSLCommerz's validation and query answers. */
export type SslRecord = {
  status?: string;
  tran_id?: string;
  val_id?: string;
  amount?: string | number;
  currency?: string;
  risk_level?: string | number;
  bank_tran_id?: string | null;
  card_type?: string | null;
};

// Store login for the sandbox. Live mode is refused: this project only uses test payments.
export function getSslStore() {
  const storeId = process.env.SSLCOMMERZ_STORE_ID?.trim();
  const password = process.env.SSLCOMMERZ_STORE_PASSWORD?.trim();
  // Env values are text, so compare with "false" (the text "false" would count as true).
  const isSandbox = process.env.SSLCOMMERZ_STORE_IS_LIVE?.trim() === "false";
  if (!storeId || !password || !isSandbox) {
    throw new CheckoutError(503, "SSLCommerz test payments are not configured.");
  }
  return { store_id: storeId, store_passwd: password };
}

// Opens a hosted SSLCommerz page. Returns null when SSLCommerz rejects the request.
export async function createSslSession(payment: Payment, order: Order, billing: BillingDetails) {
  const serverUrl = new URL(process.env.SERVER_HOST_URL || "http://localhost:5000").origin;
  const callbackUrl = `${serverUrl}/api/v1/payments/sslcommerz`;

  const response = await fetch(`${SANDBOX_URL}/gwprocess/v4/api.php`, {
    method: "POST",
    signal: AbortSignal.timeout(15_000),
    body: new URLSearchParams({
      ...getSslStore(),
      total_amount: (payment.amountPaisa / 100).toFixed(2), // paisa -> BDT
      currency: "BDT",
      tran_id: payment.transactionId,
      success_url: `${callbackUrl}/success`,
      fail_url: `${callbackUrl}/fail`,
      cancel_url: `${callbackUrl}/cancel`,
      ipn_url: `${callbackUrl}/ipn`,
      shipping_method: "NO",
      product_name: order.items.map((item) => item.name).join(", ").slice(0, 250),
      product_category: "Digital products",
      product_profile: "non-physical-goods",
      cus_name: order.buyerName.slice(0, 50),
      cus_email: order.buyerEmail,
      cus_phone: billing.phone,
      cus_add1: billing.address,
      cus_city: billing.city,
      cus_postcode: billing.postcode,
      cus_country: "Bangladesh",
    }),
  });
  if (!response.ok) throw new Error(`SSLCommerz answered ${response.status}`);

  const data = await response.json();
  if (data.status !== "SUCCESS" || !data.GatewayPageURL || !data.sessionkey) {
    console.error("SSLCommerz rejected the session:", data.failedreason);
    return null;
  }
  return { sessionId: String(data.sessionkey), url: String(data.GatewayPageURL) };
}

// Calls one of the two SSLCommerz checking APIs. The URL holds the password, so never log it.
async function askSslCommerz(path: string, params: Record<string, string>) {
  const query = new URLSearchParams({ ...getSslStore(), ...params, format: "json" });
  const response = await fetch(`${SANDBOX_URL}/validator/api/${path}?${query}`, {
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`SSLCommerz answered ${response.status}`);
  return response.json();
}

function isValid(record: SslRecord) {
  return record.status === "VALID" || record.status === "VALIDATED";
}

// Compares a VALID answer from the validation API with our own payment record.
export function readSslValidation(payment: Payment, record: SslRecord): PaymentResult {
  // Not valid, or it belongs to another transaction: it says nothing about this payment.
  if (!isValid(record) || record.tran_id !== payment.transactionId) {
    return { status: "pending", validationStatus: "unconfirmed" };
  }

  const providerReference = record.bank_tran_id ?? undefined;
  if (
    Math.round(Number(record.amount) * 100) !== payment.amountPaisa ||
    record.currency !== payment.currency
  ) {
    return { status: "review", validationStatus: "mismatch", providerReference };
  }
  if (String(record.risk_level) !== "0") {
    return { status: "review", validationStatus: "risk", providerReference };
  }
  return { status: "paid", validationStatus: record.status!, providerReference };
}

// Finds the real state of a payment. `valId` and `closedAs` come from an SSLCommerz callback and
// are only hints: the result always depends on what the SSLCommerz API answers.
export async function checkSslPayment(
  payment: Payment,
  valId?: string,
  closedAs?: "failed" | "cancelled" | "expired"
): Promise<PaymentResult> {
  // 1. A success callback sends a val_id: check it with the validation API.
  if (valId) {
    const record = await askSslCommerz("validationserverAPI.php", { val_id: valId });
    const result = readSslValidation(payment, record);
    if (result.status !== "pending") return result;
  }

  // 2. Otherwise look the transaction up by our own transaction id.
  const data = await askSslCommerz("merchantTransIDvalidationAPI.php", {
    tran_id: payment.transactionId,
  });
  const found: SslRecord[] = Array.isArray(data.element) ? data.element : [data];
  const records = found.filter((record) => record.tran_id === payment.transactionId);

  const paidRecord = records.find(isValid);
  if (paidRecord?.val_id) {
    const record = await askSslCommerz("validationserverAPI.php", { val_id: paidRecord.val_id });
    return readSslValidation(payment, record);
  }

  // 3. Not paid. SSLCommerz also answers FAILED for a page the buyer has not paid on yet, so
  // close the payment only after a fail/cancel callback, a real attempt, or a long wait.
  const record = records.at(-1);
  const notPaid = ["FAILED", "CANCELLED", "EXPIRED", "UNATTEMPTED"].includes(record?.status ?? "");
  if (record && notPaid) {
    const validationStatus = record.status!;
    if (closedAs) return { status: closedAs, validationStatus };
    if (record.bank_tran_id || record.card_type) return { status: "failed", validationStatus };
    if (Date.now() - payment.createdAt.getTime() > ABANDONED_AFTER_MS) {
      return { status: "expired", validationStatus };
    }
  }
  return { status: "pending", validationStatus: "unconfirmed" };
}
