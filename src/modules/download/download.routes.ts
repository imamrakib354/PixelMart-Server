import { Router } from "express";
import { verifyToken } from "../../middleware/auth.middleware.ts";
import { verifyBuyer } from "../../middleware/roles.middleware.ts";
import { downloadProduct } from "./download.controller.ts";

const router = Router();

router.get("/downloads/:productId", verifyToken, verifyBuyer, downloadProduct);

export default router;
