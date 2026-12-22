import type { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { oneOf, readDateRange, readPaging, readSearch } from "../../lib/query.ts";
import { ORDER_SORTS, ORDER_STATUSES, PAYMENT_STATUSES, type OrderQuery } from "./order.query.ts";
import { findBuyerOrder, findBuyerOrders } from "./order.service.ts";

// Reads ?search=&payment=&status=&from=&to=&sort=&page=&limit= (a message when a date is wrong).
export function readOrderQuery(query: Request["query"]): OrderQuery | string {
  const range = readDateRange(query);
  if (typeof range === "string") return range;

  return {
    ...range,
    search: readSearch(query.search),
    paymentStatus: oneOf(query.payment, PAYMENT_STATUSES),
    orderStatus: oneOf(query.status, ORDER_STATUSES),
    sort: oneOf(query.sort, ORDER_SORTS),
    ...readPaging(query, 10),
  };
}

// GET /orders/my
export async function getMyOrders(req: Request, res: Response) {
  try {
    const query = readOrderQuery(req.query);
    if (typeof query === "string") return res.status(400).json({ message: query });

    return res.json(await findBuyerOrders(req.user!.id, query));
  } catch (error) {
    console.error("Failed to list the buyer's orders:", error);
    return res.status(500).json({ message: "Could not load your orders." });
  }
}

// GET /orders/my/:id
export async function getMyOrder(req: Request, res: Response) {
  try {
    const id = String(req.params.id);
    if (!ObjectId.isValid(id)) return res.status(400).json({ message: "Invalid order id." });

    const order = await findBuyerOrder(req.user!.id, id);
    if (!order) return res.status(404).json({ message: "Order not found." });
    return res.json({ order });
  } catch (error) {
    console.error("Failed to load the buyer's order:", error);
    return res.status(500).json({ message: "Could not load the order." });
  }
}
