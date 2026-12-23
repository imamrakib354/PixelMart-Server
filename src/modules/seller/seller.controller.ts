import type { Request, Response } from "express";
import { text } from "../../lib/query.ts";
import {
  createSellerApplication,
  getMySellerApplication,
  type SellerApplicationInput,
} from "./seller.service.ts";
import { readStoreDetails } from "./seller.validation.ts";

// Reads only the allowed fields; returns an error message when something is invalid.
function readInput(body: unknown): SellerApplicationInput | string {
  const data = (body ?? {}) as Record<string, unknown>;
  const storeName = text(data.storeName);
  if (storeName.length < 3 || storeName.length > 60) {
    return "Store name must be 3 to 60 characters.";
  }

  const details = readStoreDetails(data);
  return typeof details === "string" ? details : { storeName, ...details };
}

// POST /seller-applications
export async function createApplication(req: Request, res: Response) {
  try {
    const user = req.user!;
    const input = readInput(req.body);
    if (typeof input === "string") {
      return res.status(400).json({ message: input });
    }

    const result = await createSellerApplication(user, input);
    if ("message" in result) {
      return res.status(result.status).json({ message: result.message });
    }
    return res.status(201).json({ application: result.application });
  } catch (error) {
    console.error("Failed to create seller application:", error);
    return res.status(500).json({ message: "Could not submit the application." });
  }
}

// GET /seller-applications/me
export async function getMyApplication(req: Request, res: Response) {
  try {
    const application = await getMySellerApplication(req.user!.id);
    return res.json({ application });
  } catch (error) {
    console.error("Failed to get seller application:", error);
    return res.status(500).json({ message: "Could not load the application." });
  }
}
