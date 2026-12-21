import { Router } from "express";
import { verifyToken } from "../../middleware/auth.middleware.ts";
import { verifyAdmin } from "../../middleware/roles.middleware.ts";
import {
  changeUserRole,
  getAdminProduct,
  getAdminProducts,
  getAllUsers,
  getSellerApplications,
  removeProduct,
  updateProductStatus,
  updateSellerApplicationStatus,
  updateUserStatus,
} from "./admin.controller.ts";

const router = Router();

// Every route below is for signed-in admins only.
router.use(verifyToken, verifyAdmin);

router.get("/users", getAllUsers);
router.patch("/users/:id/role", changeUserRole);
router.patch("/users/:id/status", updateUserStatus);

router.get("/sellers", getSellerApplications);
router.patch("/sellers/:id/status", updateSellerApplicationStatus);

router.get("/products", getAdminProducts);
router.get("/products/:id", getAdminProduct);
router.patch("/products/:id/status", updateProductStatus);
router.delete("/products/:id", removeProduct);

export default router;
