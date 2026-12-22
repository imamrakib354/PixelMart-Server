import { Router } from "express";
import categoryRoutes from "../modules/category/category.routes.ts";
import orderRoutes from "../modules/order/order.routes.ts";
import paymentRoutes from "../modules/payment/payment.routes.ts";
import productRoutes from "../modules/product/product.routes.ts";
import sellerRoutes from "../modules/seller/seller.routes.ts";
import userRoutes from "../modules/user/user.routes.ts";
import adminRoutes from "../modules/admin/admin.routes.ts";

const router = Router();

router.use(sellerRoutes);
router.use(categoryRoutes);
router.use(productRoutes);
router.use(paymentRoutes);
router.use(orderRoutes);
router.use(userRoutes);
// Every /admin route needs a signed-in admin (checked inside admin.routes.ts).
router.use("/admin", adminRoutes);

export default router;
