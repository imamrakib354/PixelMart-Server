import { Router } from "express";
import { verifyToken } from "../../middleware/auth.middleware.ts";
import { verifyBuyer } from "../../middleware/roles.middleware.ts";
import { getMyOrder, getMyOrders } from "./order.controller.ts";

const router = Router();

// The signed-in buyer's own orders.
router.get("/orders/my", verifyToken, verifyBuyer, getMyOrders);
router.get("/orders/my/:id", verifyToken, verifyBuyer, getMyOrder);

export default router;
