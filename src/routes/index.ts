import { Router } from "express";
import aiRoutes from "../modules/ai/ai.routes.ts";
import cartRoutes from "../modules/cart/cart.routes.ts";
import categoryRoutes from "../modules/category/category.routes.ts";
import dashboardRoutes from "../modules/dashboard/dashboard.routes.ts";
import downloadRoutes from "../modules/download/download.routes.ts";
import homeRoutes from "../modules/home/home.routes.ts";
import orderRoutes from "../modules/order/order.routes.ts";
import paymentRoutes from "../modules/payment/payment.routes.ts";
import productRoutes from "../modules/product/product.routes.ts";
import recommendationRoutes from "../modules/recommendation/recommendation.routes.ts";
import reviewRoutes from "../modules/review/review.routes.ts";
import sellerRoutes from "../modules/seller/seller.routes.ts";
import userRoutes from "../modules/user/user.routes.ts";
import adminRoutes from "../modules/admin/admin.routes.ts";

const router = Router();

router.use(homeRoutes);
router.use(sellerRoutes);
router.use(categoryRoutes);
router.use(productRoutes);
router.use(cartRoutes);
router.use(paymentRoutes);
router.use(orderRoutes);
router.use(userRoutes);
router.use(reviewRoutes);
router.use(dashboardRoutes);
router.use(downloadRoutes);
router.use(aiRoutes);
router.use(recommendationRoutes);
// Every /admin route needs a signed-in admin (checked inside admin.routes.ts).
router.use("/admin", adminRoutes);

export default router;
