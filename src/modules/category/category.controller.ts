import type { Request, Response } from "express";
import { listActiveCategories } from "./category.service.ts";

// GET /categories
export async function getCategories(req: Request, res: Response) {
  try {
    const categories = await listActiveCategories();
    return res.json({
      categories: categories.map((c) => ({ id: c._id.toString(), name: c.name, slug: c.slug })),
    });
  } catch (error) {
    console.error("Failed to load categories:", error);
    return res.status(500).json({ message: "Could not load categories." });
  }
}
