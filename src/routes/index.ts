import { Router } from "express";
import categoryRoutes from "../modules/category/category.routes.ts";
import productRoutes from "../modules/product/product.routes.ts";
import sellerRoutes from "../modules/seller/seller.routes.ts";

const router = Router();

router.use(sellerRoutes);
router.use(categoryRoutes);
router.use(productRoutes);

export default router;
