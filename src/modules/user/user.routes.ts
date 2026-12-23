import { Router } from "express";
import { verifyToken } from "../../middleware/auth.middleware.ts";
import { getMe, updateMe } from "./user.controller.ts";

const router = Router();

router.get("/users/me", verifyToken, getMe);
router.patch("/users/me", verifyToken, updateMe);

export default router;
