import type { Request, Response } from "express";
import {
  oneOf,
  positiveNumber,
  readDateRange,
  readPaging,
  readSearch,
  text,
} from "../../lib/query.ts";
import { findEarnings, findSales, SALE_SORTS } from "./seller.sales.ts";

// GET /seller/sales?search=&productId=&from=&to=&sort=&page=&limit=
export async function getSales(req: Request, res: Response) {
  try {
    const range = readDateRange(req.query);
    if (typeof range === "string") return res.status(400).json({ message: range });
    const productId = text(req.query.productId);
    if (productId && !/^[0-9a-f]{24}$/i.test(productId)) {
      return res.status(400).json({ message: "Invalid product id." });
    }

    // The seller is always the signed-in user, never a value from the request.
    const result = await findSales(req.user!.id, {
      ...range,
      search: readSearch(req.query.search),
      productId: productId.toLowerCase(),
      sort: oneOf(req.query.sort, SALE_SORTS),
      ...readPaging(req.query, 10),
    });
    return res.json(result);
  } catch (error) {
    console.error("Failed to list sales:", error);
    return res.status(500).json({ message: "Could not load your sales." });
  }
}

// GET /seller/earnings?year=&from=&to=&page=&limit=
export async function getEarnings(req: Request, res: Response) {
  try {
    const range = readDateRange(req.query);
    if (typeof range === "string") return res.status(400).json({ message: range });
    const year = positiveNumber(req.query.year, 0);

    const result = await findEarnings(req.user!.id, {
      ...range,
      year: year >= 2000 && year <= 2100 ? year : 0,
      ...readPaging(req.query, 5),
    });
    return res.json(result);
  } catch (error) {
    console.error("Failed to calculate earnings:", error);
    return res.status(500).json({ message: "Could not load your earnings." });
  }
}
