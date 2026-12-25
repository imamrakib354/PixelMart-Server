import { Router } from "express";
import { verifyToken } from "../../middleware/auth.middleware.ts";
import { verifySeller } from "../../middleware/roles.middleware.ts";
import {
  addProduct,
  archiveMyProduct,
  deleteMyProduct,
  getMyProducts,
  getProduct,
  getProducts,
  getUploadUrl,
  unarchiveMyProduct,
  updateMyProduct,
} from "./product.controller.ts";

const router = Router();

// Public: approved products only, no login needed.
router.get("/products", getProducts);

router.post("/products/upload-url", verifyToken, verifySeller, getUploadUrl);
router.post("/products", verifyToken, verifySeller, addProduct);
router.get("/products/mine", verifyToken, verifySeller, getMyProducts);

// A seller can only change their own products (checked with the id from the token).
router.patch("/products/:id", verifyToken, verifySeller, updateMyProduct);
router.patch("/products/:id/archive", verifyToken, verifySeller, archiveMyProduct);
router.patch("/products/:id/unarchive", verifyToken, verifySeller, unarchiveMyProduct);
router.delete("/products/:id", verifyToken, verifySeller, deleteMyProduct);

// Public. Must stay after /products/mine, otherwise "mine" would be read as an id.
router.get("/products/:id", getProduct);

export default router;
