// Read-only views of every order and payment for admins. Nothing here changes a payment or order:
// only a gateway check (payment.service.ts) can mark one as paid.
import { ObjectId, type Filter } from "mongodb";
import { dateFilter, pageInfo, type DateRange } from "../../lib/query.ts";
import { orderCollection, type Order } from "../order/order.model.ts";
import {
  orderFilter,
  orderIdMatches,
  orderSort,
  publicItem,
  publicPayment,
  type OrderQuery,
} from "../order/order.query.ts";
import {
  paymentCollection,
  type Gateway,
  type Payment,
  type PaymentStatus,
} from "../payment/payment.model.ts";
import { userCollection } from "../user/user.model.ts";

function adminOrder(order: Order) {
  return {
    id: order._id.toString(),
    buyer: { name: order.buyerName, email: order.buyerEmail },
    items: order.items.map(publicItem),
    totalPaisa: order.totalPaisa,
    paymentStatus: order.paymentStatus,
    orderStatus: order.orderStatus,
    createdAt: order.createdAt,
    paidAt: order.paidAt ?? null,
  };
}

// The figures above the list: every order, whatever the filters.
async function orderStats() {
  const groups = await orderCollection
    .aggregate<{ _id: Order["orderStatus"]; count: number }>([
      { $group: { _id: "$orderStatus", count: { $sum: 1 } } },
    ])
    .toArray();
  const count = (status: Order["orderStatus"]) =>
    groups.find((group) => group._id === status)?.count ?? 0;

  return {
    total: groups.reduce((sum, group) => sum + group.count, 0),
    completed: count("completed"),
    processing: count("pending"),
    cancelled: count("cancelled") + count("failed"),
    review: count("review"),
  };
}

export async function findOrders(query: OrderQuery) {
  const base: Filter<Order> = query.search
    ? {
        $or: [
          orderIdMatches(query.search),
          { buyerEmail: { $regex: query.search, $options: "i" } },
        ],
      }
    : {};
  const filter = orderFilter(base, query);

  const [orders, total, stats] = await Promise.all([
    orderCollection
      .find(filter)
      .sort(orderSort(query.sort))
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .toArray(),
    orderCollection.countDocuments(filter),
    orderStats(),
  ]);

  return {
    orders: orders.map(adminOrder),
    stats,
    pagination: pageInfo({ page: query.page, limit: query.limit }, total),
  };
}

// The audit view of a transaction: adds the gateway's result word and reference.
function auditPayment(payment: Payment) {
  return {
    ...publicPayment(payment),
    validationStatus: payment.validationStatus ?? null,
    providerReference: payment.providerReference ?? null,
  };
}

export async function findOrderById(orderId: string) {
  const order = await orderCollection.findOne({ _id: new ObjectId(orderId) });
  if (!order) return null;

  // One query for every seller in the order.
  const sellerIds = [...new Set(order.items.map((item) => item.sellerId))];
  const [sellers, payment] = await Promise.all([
    userCollection
      .find(
        { _id: { $in: sellerIds.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id)) } },
        { projection: { name: 1 } }
      )
      .toArray(),
    paymentCollection.findOne({ orderId: order._id }),
  ]);
  const sellerName = new Map(sellers.map((seller) => [seller._id.toString(), seller.name]));

  return {
    ...adminOrder(order),
    items: order.items.map((item) => ({
      ...publicItem(item),
      sellerName: sellerName.get(item.sellerId) ?? "Removed account",
    })),
    subtotalPaisa: order.subtotalPaisa,
    discountPaisa: order.discountPaisa,
    payment: payment ? auditPayment(payment) : null,
  };
}

export type PaymentQuery = DateRange & {
  /** Already escaped for a regular expression ("" = no search). */
  search: string;
  status: PaymentStatus | "";
  gateway: Gateway | "";
  page: number;
  limit: number;
};

// Tab counts: every payment, whatever the filters.
async function paymentCounts() {
  const groups = await paymentCollection
    .aggregate<{ _id: PaymentStatus; count: number }>([
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ])
    .toArray();
  const counts = { all: 0, pending: 0, paid: 0, failed: 0, cancelled: 0, expired: 0, review: 0 };
  for (const group of groups) {
    counts[group._id] = group.count;
    counts.all += group.count;
  }
  return counts;
}

export async function findPayments(query: PaymentQuery) {
  const createdAt = dateFilter(query);
  const filter: Filter<Payment> = {
    ...(query.search ? { transactionId: { $regex: query.search, $options: "i" } } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.gateway ? { gateway: query.gateway } : {}),
    ...(createdAt ? { createdAt } : {}),
  };

  const [payments, total, counts] = await Promise.all([
    paymentCollection
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .toArray(),
    paymentCollection.countDocuments(filter),
    paymentCounts(),
  ]);

  // The buyer's name and email come from each payment's order.
  const orders = await orderCollection
    .find(
      { _id: { $in: payments.map((payment) => payment.orderId) } },
      { projection: { buyerName: 1, buyerEmail: 1 } }
    )
    .toArray();
  const orderById = new Map(orders.map((order) => [order._id.toString(), order]));

  return {
    payments: payments.map((payment) => {
      const order = orderById.get(payment.orderId.toString());
      return {
        id: payment._id.toString(),
        orderId: payment.orderId.toString(),
        buyer: { name: order?.buyerName ?? "Unknown", email: order?.buyerEmail ?? "" },
        ...publicPayment(payment),
      };
    }),
    counts,
    pagination: pageInfo({ page: query.page, limit: query.limit }, total),
  };
}

export async function findPaymentById(paymentId: string) {
  const payment = await paymentCollection.findOne({ _id: new ObjectId(paymentId) });
  if (!payment) return null;
  const order = await orderCollection.findOne({ _id: payment.orderId });

  return {
    id: payment._id.toString(),
    orderId: payment.orderId.toString(),
    buyer: { name: order?.buyerName ?? "Unknown", email: order?.buyerEmail ?? "" },
    ...auditPayment(payment),
    order: order ? adminOrder(order) : null,
  };
}
