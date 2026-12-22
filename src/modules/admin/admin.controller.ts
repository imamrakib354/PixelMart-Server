import type { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { readDate, readPaging, text } from "../../lib/query.ts";
import {
  AdminActionError,
  approveSellerApplication,
  deleteProduct,
  findProductById,
  findProducts,
  findSellerApplications,
  findUsers,
  rejectSellerApplication,
  setProductStatus,
  setUserBanned,
  setUserRole,
  type ProductSort,
} from "./admin.service.ts";

const ROLES = ["buyer", "seller", "admin"];
const APPLICATION_STATUSES = ["pending", "approved", "rejected"];
const PRODUCT_STATUSES = ["pending", "approved", "rejected", "archived"];
const PRODUCT_SORTS = ["newest", "oldest", "price-asc", "price-desc"];
const MAX_REASON = 500;

// Sends the message of an expected problem (bad id, conflict...) or a generic 500.
function sendError(res: Response, error: unknown, fallback: string) {
  if (error instanceof AdminActionError) {
    return res.status(error.status).json({ message: error.message });
  }
  console.error(fallback, error);
  return res.status(500).json({ message: fallback });
}

// GET /admin/users?search=&role=&status=&page=&limit=
export async function getAllUsers(req: Request, res: Response) {
  try {
    const role = text(req.query.role);
    const status = text(req.query.status);

    const result = await findUsers({
      search: text(req.query.search),
      role: ROLES.includes(role) ? role : "all",
      status: status === "active" || status === "blocked" ? status : "all",
      ...readPaging(req.query, 5),
    });
    return res.json(result);
  } catch (error) {
    return sendError(res, error, "Could not load users.");
  }
}

// PATCH /admin/users/:id/role  { role }
export async function changeUserRole(req: Request, res: Response) {
  try {
    const id = String(req.params.id);
    const role = text(req.body?.role);
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid user id." });
    }
    if (!ROLES.includes(role)) {
      return res.status(400).json({ message: "Role must be buyer, seller or admin." });
    }

    await setUserRole(req.user!.id, id, role as "buyer" | "seller" | "admin");
    return res.json({ message: `Role changed to ${role}.` });
  } catch (error) {
    return sendError(res, error, "Could not change the role.");
  }
}

// PATCH /admin/users/:id/status  { banned }
export async function updateUserStatus(req: Request, res: Response) {
  try {
    const id = String(req.params.id);
    const banned = req.body?.banned;
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid user id." });
    }
    if (typeof banned !== "boolean") {
      return res.status(400).json({ message: "banned must be true or false." });
    }

    await setUserBanned(req.user!.id, id, banned);
    return res.json({ message: banned ? "User blocked." : "User unblocked." });
  } catch (error) {
    return sendError(res, error, "Could not update the account status.");
  }
}

// GET /admin/sellers?status=&page=&limit=
export async function getSellerApplications(req: Request, res: Response) {
  try {
    const status = text(req.query.status);
    const result = await findSellerApplications({
      status: APPLICATION_STATUSES.includes(status) ? status : "pending",
      ...readPaging(req.query, 5),
    });
    return res.json(result);
  } catch (error) {
    return sendError(res, error, "Could not load seller applications.");
  }
}

// PATCH /admin/sellers/:id/status  { status, rejectionReason? }
export async function updateSellerApplicationStatus(req: Request, res: Response) {
  try {
    const id = String(req.params.id);
    const status = text(req.body?.status);
    const rejectionReason = text(req.body?.rejectionReason);
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid application id." });
    }

    if (status === "approved") {
      await approveSellerApplication(req.user!.id, id);
      return res.json({ message: "Application approved. The user is now a seller." });
    }

    if (status === "rejected") {
      if (!rejectionReason || rejectionReason.length > 500) {
        return res.status(400).json({ message: "Enter a rejection reason (up to 500 characters)." });
      }
      await rejectSellerApplication(req.user!.id, id, rejectionReason);
      return res.json({ message: "Application rejected." });
    }

    return res.status(400).json({ message: "Status must be approved or rejected." });
  } catch (error) {
    return sendError(res, error, "Could not update the application.");
  }
}

/* ---------- Products ---------- */

// GET /admin/products?search=&category=&status=&dateFrom=&dateTo=&sort=&page=&limit=
export async function getAdminProducts(req: Request, res: Response) {
  try {
    const status = text(req.query.status);
    const sort = text(req.query.sort);
    const category = text(req.query.category);
    const dateFrom = readDate(req.query.dateFrom, false);
    const dateTo = readDate(req.query.dateTo, true);

    if (dateFrom === null || dateTo === null) {
      return res.status(400).json({ message: "Dates must be real dates in YYYY-MM-DD format." });
    }
    if (dateFrom && dateTo && dateFrom > dateTo) {
      return res.status(400).json({ message: "The start date must be on or before the end date." });
    }

    const result = await findProducts({
      search: text(req.query.search).slice(0, 100),
      category: /^[a-z0-9-]{1,60}$/.test(category) ? category : "",
      status: PRODUCT_STATUSES.includes(status) ? status : "all",
      dateFrom,
      dateTo,
      sort: (PRODUCT_SORTS.includes(sort) ? sort : "newest") as ProductSort,
      ...readPaging(req.query, 5),
    });
    return res.json(result);
  } catch (error) {
    return sendError(res, error, "Could not load products.");
  }
}

// GET /admin/products/:id
export async function getAdminProduct(req: Request, res: Response) {
  try {
    const id = String(req.params.id);
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid product id." });
    }
    const product = await findProductById(id);
    return res.json({ product });
  } catch (error) {
    return sendError(res, error, "Could not load the product.");
  }
}

// PATCH /admin/products/:id/status  { status, rejectionReason?, archiveReason? }
export async function updateProductStatus(req: Request, res: Response) {
  try {
    const id = String(req.params.id);
    const status = text(req.body?.status);
    const rejectionReason = text(req.body?.rejectionReason);
    const archiveReason = text(req.body?.archiveReason);
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid product id." });
    }

    if (status === "approved") {
      await setProductStatus(id, { status });
      return res.json({ message: "Product approved. It is now live." });
    }

    if (status === "rejected") {
      if (!rejectionReason || rejectionReason.length > MAX_REASON) {
        return res.status(400).json({ message: "Enter a rejection reason (up to 500 characters)." });
      }
      await setProductStatus(id, { status, rejectionReason });
      return res.json({ message: "Product rejected." });
    }

    if (status === "archived") {
      if (!archiveReason || archiveReason.length > MAX_REASON) {
        return res.status(400).json({ message: "Enter an archive reason (up to 500 characters)." });
      }
      await setProductStatus(id, { status, archiveReason });
      return res.json({ message: "Product archived." });
    }

    return res.status(400).json({ message: "Status must be approved, rejected or archived." });
  } catch (error) {
    return sendError(res, error, "Could not update the product.");
  }
}

// DELETE /admin/products/:id
export async function removeProduct(req: Request, res: Response) {
  try {
    const id = String(req.params.id);
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid product id." });
    }

    const fileRemoved = await deleteProduct(id);
    return res.json({
      message: fileRemoved
        ? "Product deleted."
        : "Product deleted, but its file could not be removed from storage.",
    });
  } catch (error) {
    return sendError(res, error, "Could not delete the product.");
  }
}
