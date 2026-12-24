import { Router } from "express";
import { optionalToken } from "../../middleware/auth.middleware.ts";
import { recommendations } from "./recommendation.controller.ts";

const router = Router();

// Public: guests get popular products, signed-in buyers get their own picks.
router.get("/recommendations", optionalToken, recommendations);

export default router;
