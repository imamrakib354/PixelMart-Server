import type { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { CheckoutError } from "../order/order.service.ts";
import { addToCart, findCart, findCartIds, removeFromCart } from "./cart.service.ts";

// GET /cart
export async function getCart(req: Request, res: Response) {
  try {
    return res.json({ items: await findCart(req.user!.id) });
  } catch (error) {
    console.error("Failed to load the cart:", error);
    return res.status(500).json({ message: "Could not load your cart." });
  }
}

// GET /cart/ids
export async function getCartIds(req: Request, res: Response) {
  try {
    return res.json({ productIds: await findCartIds(req.user!.id) });
  } catch (error) {
    console.error("Failed to load the cart ids:", error);
    return res.status(500).json({ message: "Could not load your cart." });
  }
}

// POST /cart  { productId }
export async function addCartItem(req: Request, res: Response) {
  try {
    await addToCart(req.user!.id, req.body?.productId);
    return res.status(201).json({ message: "Added to your cart." });
  } catch (error) {
    if (error instanceof CheckoutError) {
      return res.status(error.status).json({ message: error.message });
    }
    console.error("Failed to add to the cart:", error);
    return res.status(500).json({ message: "Could not add the product to your cart." });
  }
}

// DELETE /cart/:productId
export async function deleteCartItem(req: Request, res: Response) {
  try {
    const productId = String(req.params.productId);
    if (!ObjectId.isValid(productId)) {
      return res.status(400).json({ message: "Invalid product id." });
    }

    await removeFromCart(req.user!.id, productId);
    return res.json({ message: "Removed from your cart." });
  } catch (error) {
    console.error("Failed to remove from the cart:", error);
    return res.status(500).json({ message: "Could not remove the product from your cart." });
  }
}
