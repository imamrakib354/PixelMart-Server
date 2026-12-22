// Filters and response shapes shared by the buyer's and the admin's order lists.
import type { Filter } from "mongodb";
import { dateFilter, type DateRange } from "../../lib/query.ts";
import type { Payment } from "../payment/payment.model.ts";
import type { PaymentStatus } from "../payment/payment.model.ts";
import type { Order, OrderItem, OrderStatus } from "./order.model.ts";

export const PAYMENT_STATUSES = [
  "pending",
  "paid",
  "failed",
  "cancelled",
  "expired",
  "review",
] as const;
export const ORDER_STATUSES = ["pending", "completed", "failed", "cancelled", "review"] as const;
export const ORDER_SORTS = ["newest", "oldest", "total"] as const;

export type OrderQuery = DateRange & {
  /** Already escaped for a regular expression ("" = no search). */
  search: string;
  paymentStatus: PaymentStatus | "";
  orderStatus: OrderStatus | "";
  sort: (typeof ORDER_SORTS)[number] | "";
  page: number;
  limit: number;
};

// Matches part of the order id, which is an ObjectId and so has to be turned into text first.
export function orderIdMatches(search: string) {
  return {
    $expr: { $regexMatch: { input: { $toString: "$_id" }, regex: search, options: "i" } },
  };
}

// Adds the status and date filters to a list's own conditions.
export function orderFilter(base: Filter<Order>, query: OrderQuery): Filter<Order> {
  const createdAt = dateFilter(query);
  return {
    ...base,
    ...(query.paymentStatus ? { paymentStatus: query.paymentStatus } : {}),
    ...(query.orderStatus ? { orderStatus: query.orderStatus } : {}),
    ...(createdAt ? { createdAt } : {}),
  };
}

export function orderSort(sort: OrderQuery["sort"]): Record<string, 1 | -1> {
  if (sort === "oldest") return { createdAt: 1, _id: 1 };
  if (sort === "total") return { totalPaisa: -1, _id: -1 };
  return { createdAt: -1, _id: -1 };
}

// The product as it was bought. No seller id, commission or earnings.
export function publicItem(item: OrderItem) {
  return {
    productId: item.productId.toString(),
    name: item.name,
    thumbnailUrl: item.thumbnailUrl,
    fileType: item.fileType,
    quantity: item.quantity,
    pricePaisa: item.pricePaisa,
    sellingPricePaisa: item.sellingPricePaisa,
  };
}

// Safe transaction fields only: never the gateway session id or a gateway response.
export function publicPayment(payment: Payment) {
  return {
    gateway: payment.gateway,
    transactionId: payment.transactionId,
    amountPaisa: payment.amountPaisa,
    currency: payment.currency,
    status: payment.status,
    verifiedAt: payment.verifiedAt ?? null,
    createdAt: payment.createdAt,
    updatedAt: payment.updatedAt,
  };
}
