import type { Request, Response } from "express";
import { ObjectId } from "mongodb";
import {
  AdminActionError,
  approveSellerApplication,
  findSellerApplications,
  findUsers,
  rejectSellerApplication,
  setUserBanned,
  setUserRole,
} from "./admin.service.ts";

const ROLES = ["buyer", "seller", "admin"];
const APPLICATION_STATUSES = ["pending", "approved", "rejected"];
const MAX_LIMIT = 50;

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

// Reads a positive whole number from the query string, or returns the fallback.
function positiveNumber(value: unknown, fallback: number) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : fallback;
}

function readPaging(query: Request["query"]) {
  return {
    page: positiveNumber(query.page, 1),
    limit: Math.min(positiveNumber(query.limit, 5), MAX_LIMIT),
  };
}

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
      ...readPaging(req.query),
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
      ...readPaging(req.query),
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
