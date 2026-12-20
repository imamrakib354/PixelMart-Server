import { Router } from "express";
import { createApplication, getMyApplication } from "./seller.controller.ts";

const router = Router();

router.post("/seller-applications", createApplication);
router.get("/seller-applications/me", getMyApplication);

export default router;
