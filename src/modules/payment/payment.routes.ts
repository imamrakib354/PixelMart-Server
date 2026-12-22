import { Router } from "express";
import { verifyToken } from "../../middleware/auth.middleware.ts";
import { verifyBuyer } from "../../middleware/roles.middleware.ts";
import {
  cancelPayment,
  getOwnership,
  getPaymentStatus,
  getQuote,
  sslCancel,
  sslFail,
  sslIpn,
  sslSuccess,
  startPayment,
} from "./payment.controller.ts";

const router = Router();

// Buyer routes.
router.post("/payments/quote", verifyToken, verifyBuyer, getQuote);
router.post("/payments/init", verifyToken, verifyBuyer, startPayment);
router.post("/payments/status", verifyToken, verifyBuyer, getPaymentStatus);
router.post("/payments/stripe/cancel", verifyToken, verifyBuyer, cancelPayment);
router.get("/orders/ownership/:productId", verifyToken, verifyBuyer, getOwnership);

// Called by SSLCommerz (no JWT): each one checks the payment with the SSLCommerz API.
// The Stripe webhook is in app.ts because it needs the raw body.
router.post("/payments/sslcommerz/success", sslSuccess);
router.post("/payments/sslcommerz/fail", sslFail);
router.post("/payments/sslcommerz/cancel", sslCancel);
router.post("/payments/sslcommerz/ipn", sslIpn);

export default router;
