import { Router } from "express";
import { verifyToken } from "../../middleware/auth.middleware.ts";
import { verifyAdmin, verifyBuyer, verifySeller } from "../../middleware/roles.middleware.ts";
import { adminDashboard, buyerDashboard, sellerDashboard } from "./dashboard.controller.ts";

const router = Router();

router.get("/dashboard/admin", verifyToken, verifyAdmin, adminDashboard);
router.get("/dashboard/seller", verifyToken, verifySeller, sellerDashboard);
router.get("/dashboard/buyer", verifyToken, verifyBuyer, buyerDashboard);

export default router;
