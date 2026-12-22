import type { Request, Response } from "express";
import { text } from "../../lib/query.ts";
import { getAdminDashboard, getBuyerDashboard, getSellerDashboard } from "./dashboard.service.ts";
import { MONTH_CHOICES } from "./dashboard.types.ts";

// Reads ?months=3|6|12. Anything else shows the usual six months.
function readMonths(query: Request["query"]) {
  return MONTH_CHOICES.find((months) => String(months) === text(query.months)) ?? 6;
}

// GET /dashboard/admin?months=
export async function adminDashboard(req: Request, res: Response) {
  try {
    return res.json(await getAdminDashboard(readMonths(req.query)));
  } catch (error) {
    console.error("Failed to load the admin dashboard:", error);
    return res.status(500).json({ message: "Could not load the dashboard." });
  }
}

// GET /dashboard/seller?months=&productId=
export async function sellerDashboard(req: Request, res: Response) {
  try {
    const productId = text(req.query.productId).toLowerCase();
    if (productId && !/^[0-9a-f]{24}$/.test(productId)) {
      return res.status(400).json({ message: "Invalid product id." });
    }

    // The seller is always the signed-in user, never a value from the request.
    const dashboard = await getSellerDashboard(req.user!.id, readMonths(req.query), productId);
    if (!dashboard) return res.status(404).json({ message: "Product not found." });
    return res.json(dashboard);
  } catch (error) {
    console.error("Failed to load the seller dashboard:", error);
    return res.status(500).json({ message: "Could not load the dashboard." });
  }
}

// GET /dashboard/buyer
export async function buyerDashboard(req: Request, res: Response) {
  try {
    return res.json(await getBuyerDashboard(req.user!.id));
  } catch (error) {
    console.error("Failed to load the buyer dashboard:", error);
    return res.status(500).json({ message: "Could not load the dashboard." });
  }
}
