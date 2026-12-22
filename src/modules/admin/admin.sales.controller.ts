import type { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { oneOf, readDateRange, readPaging, readSearch } from "../../lib/query.ts";
import { readOrderQuery } from "../order/order.controller.ts";
import { PAYMENT_STATUSES } from "../order/order.query.ts";
import { findOrderById, findOrders, findPaymentById, findPayments } from "./admin.sales.ts";

const GATEWAYS = ["stripe", "sslcommerz"] as const;

// GET /admin/orders?search=&payment=&status=&from=&to=&sort=&page=&limit=
export async function getAdminOrders(req: Request, res: Response) {
  try {
    const query = readOrderQuery(req.query);
    if (typeof query === "string") return res.status(400).json({ message: query });

    return res.json(await findOrders(query));
  } catch (error) {
    console.error("Failed to list orders:", error);
    return res.status(500).json({ message: "Could not load orders." });
  }
}

// GET /admin/orders/:id
export async function getAdminOrder(req: Request, res: Response) {
  try {
    const id = String(req.params.id);
    if (!ObjectId.isValid(id)) return res.status(400).json({ message: "Invalid order id." });

    const order = await findOrderById(id);
    if (!order) return res.status(404).json({ message: "Order not found." });
    return res.json({ order });
  } catch (error) {
    console.error("Failed to load the order:", error);
    return res.status(500).json({ message: "Could not load the order." });
  }
}

// GET /admin/payments?search=&status=&gateway=&from=&to=&page=&limit=
export async function getAdminPayments(req: Request, res: Response) {
  try {
    const range = readDateRange(req.query);
    if (typeof range === "string") return res.status(400).json({ message: range });

    const result = await findPayments({
      ...range,
      search: readSearch(req.query.search),
      status: oneOf(req.query.status, PAYMENT_STATUSES),
      gateway: oneOf(req.query.gateway, GATEWAYS),
      ...readPaging(req.query, 10),
    });
    return res.json(result);
  } catch (error) {
    console.error("Failed to list payments:", error);
    return res.status(500).json({ message: "Could not load payments." });
  }
}

// GET /admin/payments/:id
export async function getAdminPayment(req: Request, res: Response) {
  try {
    const id = String(req.params.id);
    if (!ObjectId.isValid(id)) return res.status(400).json({ message: "Invalid payment id." });

    const payment = await findPaymentById(id);
    if (!payment) return res.status(404).json({ message: "Payment not found." });
    return res.json({ payment });
  } catch (error) {
    console.error("Failed to load the payment:", error);
    return res.status(500).json({ message: "Could not load the payment." });
  }
}
