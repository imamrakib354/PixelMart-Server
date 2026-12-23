import type { Request, Response } from "express";
import { getHome } from "./home.service.ts";

// GET /home (public)
export async function home(_req: Request, res: Response) {
  try {
    return res.json(await getHome());
  } catch (error) {
    console.error("Failed to load the homepage:", error);
    return res.status(500).json({ message: "Could not load the homepage." });
  }
}
