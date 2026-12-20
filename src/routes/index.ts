import { Router } from "express";
import sellerRoutes from "../modules/seller/seller.routes.ts";

const router = Router();

router.use(sellerRoutes);

export default router;
