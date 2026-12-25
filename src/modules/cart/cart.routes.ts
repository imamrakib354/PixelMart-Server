import { Router } from "express";
import { verifyToken } from "../../middleware/auth.middleware.ts";
import { verifyBuyer } from "../../middleware/roles.middleware.ts";
import { addCartItem, deleteCartItem, getCart, getCartIds } from "./cart.controller.ts";

const router = Router();

// The signed-in buyer's own cart (the buyer id always comes from the token).
router.get("/cart", verifyToken, verifyBuyer, getCart);
router.get("/cart/ids", verifyToken, verifyBuyer, getCartIds);
router.post("/cart", verifyToken, verifyBuyer, addCartItem);
router.delete("/cart/:productId", verifyToken, verifyBuyer, deleteCartItem);

export default router;
