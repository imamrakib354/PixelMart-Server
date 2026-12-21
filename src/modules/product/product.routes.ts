import { Router } from "express";
import { verifyToken } from "../../middleware/auth.middleware.ts";
import { verifySeller } from "../../middleware/roles.middleware.ts";
import { addProduct, getMyProducts, getProducts, getUploadUrl } from "./product.controller.ts";

const router = Router();

// Public: approved products only, no login needed.
router.get("/products", getProducts);

router.post("/products/upload-url", verifyToken, verifySeller, getUploadUrl);
router.post("/products", verifyToken, verifySeller, addProduct);
router.get("/products/mine", verifyToken, verifySeller, getMyProducts);

export default router;
