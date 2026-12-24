import type { Request, Response } from "express";
import { getRecommendations } from "./recommendation.service.ts";

const LIMIT = 12;

// GET /recommendations -> { personal, products }
export async function recommendations(req: Request, res: Response) {
  try {
    // Only buyers have a taste to learn from. The id comes from the verified token.
    const buyerId = req.user?.role === "buyer" ? req.user.id : undefined;
    return res.json(await getRecommendations(buyerId, LIMIT));
  } catch (error) {
    console.error("Failed to load recommendations:", error);
    return res.status(500).json({ message: "Could not load recommendations." });
  }
}
