import { Router } from "express";
import { verifyToken } from "../../middleware/auth.middleware.ts";
import { getMe } from "./user.controller.ts";

const router = Router();

router.get("/users/me", verifyToken, getMe);

export default router;
