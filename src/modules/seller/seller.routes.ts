import { Router } from "express";
import { verifyToken } from "../../middleware/auth.middleware.ts";
import { verifyBuyer, verifySeller } from "../../middleware/roles.middleware.ts";
import { createApplication, getMyApplication, getPublicSeller } from "./seller.controller.ts";
import { getEarnings, getSales } from "./seller.sales.controller.ts";

const router = Router();

router.post("/seller-applications", verifyToken, verifyBuyer, createApplication);
router.get("/seller-applications/me", verifyToken, getMyApplication);

// Public: a seller's profile page.
router.get("/sellers/:id", getPublicSeller);

// The signed-in seller's own sales and earnings.
router.get("/seller/sales", verifyToken, verifySeller, getSales);
router.get("/seller/earnings", verifyToken, verifySeller, getEarnings);

export default router;
