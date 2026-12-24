import { Router } from "express";
import { optionalToken } from "../../middleware/auth.middleware.ts";
import { aiRateLimit } from "../../middleware/rate-limit.middleware.ts";
import { chat, recommend } from "./ai.controller.ts";

const router = Router();

// Public: guests and signed-in users. Both routes only read data.
router.post("/ai/recommend", optionalToken, aiRateLimit, recommend);
router.post("/ai/chat", optionalToken, aiRateLimit, chat);

export default router;
