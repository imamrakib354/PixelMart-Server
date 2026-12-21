import { Router } from "express";
import { verifyToken } from "../../middleware/auth.middleware.ts";
import { verifySeller } from "../../middleware/roles.middleware.ts";
import { addProduct, getUploadUrl } from "./product.controller.ts";

const router = Router();

router.post("/products/upload-url", verifyToken, verifySeller, getUploadUrl);
router.post("/products", verifyToken, verifySeller, addProduct);

export default router;
