import { Router } from "express";
import { verifyToken } from "../../middleware/auth.middleware.ts";
import { verifySeller } from "../../middleware/roles.middleware.ts";
import { addProduct, getMyProducts, getUploadUrl } from "./product.controller.ts";

const router = Router();

router.post("/products/upload-url", verifyToken, verifySeller, getUploadUrl);
router.post("/products", verifyToken, verifySeller, addProduct);
router.get("/products/mine", verifyToken, verifySeller, getMyProducts);

export default router;
