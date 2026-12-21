import { Router } from "express";
import categoryRoutes from "../modules/category/category.routes.ts";
import productRoutes from "../modules/product/product.routes.ts";
import sellerRoutes from "../modules/seller/seller.routes.ts";
import userRoutes from "../modules/user/user.routes.ts";

const router = Router();

router.use(sellerRoutes);
router.use(categoryRoutes);
router.use(productRoutes);
router.use(userRoutes);

export default router;
