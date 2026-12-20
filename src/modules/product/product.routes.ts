import { Router } from "express";
import { addProduct, getUploadUrl } from "./product.controller.ts";

const router = Router();

router.post("/products/upload-url", getUploadUrl);
router.post("/products", addProduct);

export default router;
