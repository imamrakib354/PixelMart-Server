import { Router } from "express";
import { verifyToken } from "../../middleware/auth.middleware.ts";
import { verifyAdmin, verifyBuyer, verifySeller } from "../../middleware/roles.middleware.ts";
import {
  addReview,
  editReview,
  getAdminReviews,
  getBuyerReviews,
  getEligibility,
  getEligibleProducts,
  getProductReviews,
  getSellerReviews,
  moderateReview,
  removeOwnReview,
} from "./review.controller.ts";

const router = Router();

// Public: published reviews of an approved product, no login needed.
router.get("/products/:id/reviews", getProductReviews);
router.get("/products/:id/review-eligibility", verifyToken, verifyBuyer, getEligibility);

// Buyers write, edit and delete their own reviews.
router.post("/reviews", verifyToken, verifyBuyer, addReview);
router.patch("/reviews/:id", verifyToken, verifyBuyer, editReview);
router.delete("/reviews/:id", verifyToken, verifyBuyer, removeOwnReview);
router.get("/buyer/reviews", verifyToken, verifyBuyer, getBuyerReviews);
router.get("/buyer/reviews/eligible-products", verifyToken, verifyBuyer, getEligibleProducts);

// Sellers only read the reviews of their own products.
router.get("/seller/reviews", verifyToken, verifySeller, getSellerReviews);

// Admins remove a review with a reason. They cannot change its rating or comment.
router.get("/admin/reviews", verifyToken, verifyAdmin, getAdminReviews);
router.patch("/admin/reviews/:id/remove", verifyToken, verifyAdmin, moderateReview);

export default router;
