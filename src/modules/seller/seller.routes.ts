import { Router } from "express";
import { verifyToken } from "../../middleware/auth.middleware.ts";
import { verifyBuyer } from "../../middleware/roles.middleware.ts";
import { createApplication, getMyApplication } from "./seller.controller.ts";

const router = Router();

router.post("/seller-applications", verifyToken, verifyBuyer, createApplication);
router.get("/seller-applications/me", verifyToken, getMyApplication);

export default router;
