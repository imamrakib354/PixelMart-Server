import { Router } from "express";
import { home } from "./home.controller.ts";

const router = Router();

// Public: everyone sees the same homepage.
router.get("/home", home);

export default router;
