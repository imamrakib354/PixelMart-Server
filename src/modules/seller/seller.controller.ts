import type { Request, Response } from "express";
import { getSessionUser } from "../../lib/get-session.ts";
import {
  createSellerApplication,
  getMySellerApplication,
  type SellerApplicationInput,
} from "./seller.service.ts";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^\+?[0-9][0-9\s-]{6,18}[0-9]$/;

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

// Reads only the allowed fields; returns an error message when something is invalid.
function readInput(body: unknown): SellerApplicationInput | string {
  const data = (body ?? {}) as Record<string, unknown>;
  const storeName = text(data.storeName);
  const storeDescription = text(data.storeDescription);
  const contactEmail = text(data.contactEmail);
  const contactPhone = text(data.contactPhone);
  const portfolioUrl = text(data.portfolioUrl);

  if (storeName.length < 3 || storeName.length > 60) {
    return "Store name must be 3 to 60 characters.";
  }
  if (storeDescription.length < 20 || storeDescription.length > 500) {
    return "Store description must be 20 to 500 characters.";
  }
  if (!EMAIL_PATTERN.test(contactEmail)) {
    return "Enter a valid contact email.";
  }
  if (!PHONE_PATTERN.test(contactPhone)) {
    return "Enter a valid contact phone number.";
  }
  if (portfolioUrl) {
    let protocol = "";
    try {
      protocol = new URL(portfolioUrl).protocol;
    } catch {
      // Invalid URL; handled below.
    }
    if (protocol !== "http:" && protocol !== "https:") {
      return "Portfolio URL must be a valid http or https link.";
    }
  }

  return {
    storeName,
    storeDescription,
    contactEmail,
    contactPhone,
    ...(portfolioUrl ? { portfolioUrl } : {}),
  };
}

// POST /seller-applications
export async function createApplication(req: Request, res: Response) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return res.status(401).json({ message: "Please sign in to apply." });
    }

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
    const user = await getSessionUser(req);
    if (!user) {
      return res.status(401).json({ message: "Please sign in." });
    }

    const application = await getMySellerApplication(user.id);
    return res.json({ application });
  } catch (error) {
    console.error("Failed to get seller application:", error);
    return res.status(500).json({ message: "Could not load the application." });
  }
}
