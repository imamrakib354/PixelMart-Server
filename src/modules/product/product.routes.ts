import { Router } from "express";
import { verifyToken } from "../../middleware/auth.middleware.ts";
import { verifySeller } from "../../middleware/roles.middleware.ts";
import {
  addProduct,
  getMyProducts,
  getProduct,
  getProducts,
  getUploadUrl,
} from "./product.controller.ts";

const router = Router();

// Public: approved products only, no login needed.
router.get("/products", getProducts);

router.post("/products/upload-url", verifyToken, verifySeller, getUploadUrl);
router.post("/products", verifyToken, verifySeller, addProduct);
router.get("/products/mine", verifyToken, verifySeller, getMyProducts);

// Public. Must stay after /products/mine, otherwise "mine" would be read as an id.
router.get("/products/:id", getProduct);

export default router;
