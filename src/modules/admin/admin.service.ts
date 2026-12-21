import { ObjectId, type ClientSession, type Filter } from "mongodb";
import { client, db } from "../../config/db.ts";
import { sellerApplicationCollection } from "../seller/seller.model.ts";
import { userCollection, type UserDocument } from "../user/user.model.ts";

type Role = "buyer" | "seller" | "admin";

// An expected problem (not found, conflict, ...) together with the HTTP status to send.
export class AdminActionError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// Better Auth's own session collection. Deleting a user's rows signs them out everywhere.
const sessionCollection = db.collection("session");

// One shared record that every admin change writes to inside its transaction. Two changes at the
// same moment then conflict, MongoDB runs them one after the other, and the "last active admin"
// check always counts up-to-date data.
const adminGuardCollection = db.collection<{ _id: string; changedAt: Date }>("adminGuards");
const GUARD_ID = "admin-changes";

// Creates the guard record once at startup (outside any transaction).
export async function ensureAdminGuard() {
  await adminGuardCollection.updateOne(
    { _id: GUARD_ID },
    { $setOnInsert: { changedAt: new Date() } },
    { upsert: true }
  );
}

const activeAdmin = { role: "admin" as const, banned: { $ne: true } };

// Makes user input safe to use inside a regular expression.
function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Runs an admin change in one transaction: takes the guard, rechecks that the acting admin is
// still an active admin, then runs `change`. Throwing inside `change` cancels everything.
async function runAdminChange(
  adminId: string,
  change: (session: ClientSession) => Promise<void>
) {
  const session = client.startSession();
  try {
    await session.withTransaction(async () => {
      await adminGuardCollection.updateOne(
        { _id: GUARD_ID },
        { $set: { changedAt: new Date() } },
        { session }
      );

      const admin = await userCollection.findOne(
        { _id: new ObjectId(adminId), ...activeAdmin },
        { session }
      );
      if (!admin) {
        throw new AdminActionError(403, "Only an active admin can do this.");
      }

      await change(session);
    });
  } finally {
    await session.endSession();
  }
}

// Stops a change that would leave the site without any active admin.
async function requireAnotherActiveAdmin(userId: ObjectId, session: ClientSession) {
  const otherAdmins = await userCollection.countDocuments(
    { ...activeAdmin, _id: { $ne: userId } },
    { session }
  );
  if (otherAdmins === 0) {
    throw new AdminActionError(409, "This is the last active admin. Add another admin first.");
  }
}

async function findUserOrFail(userId: string, session: ClientSession) {
  const user = await userCollection.findOne({ _id: new ObjectId(userId) }, { session });
  if (!user) {
    throw new AdminActionError(404, "User not found.");
  }
  return user;
}

/* ---------- Users ---------- */

export async function findUsers(query: {
  search: string;
  role: string;
  status: string;
  page: number;
  limit: number;
}) {
  const filter: Filter<UserDocument> = {};

  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), "i");
    filter.$or = [{ name: pattern }, { email: pattern }];
  }
  if (query.role !== "all") {
    filter.role = query.role as Role;
  }
  // "Active" also includes older users that have no banned field.
  if (query.status === "active") filter.banned = { $ne: true };
  if (query.status === "blocked") filter.banned = true;

  const skip = (query.page - 1) * query.limit;

  const [users, total, totalUsers, blockedUsers] = await Promise.all([
    userCollection
      .find(filter, {
        projection: { name: 1, email: 1, image: 1, role: 1, banned: 1, createdAt: 1 },
      })
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(query.limit)
      .toArray(),
    userCollection.countDocuments(filter),
    userCollection.countDocuments({}),
    userCollection.countDocuments({ banned: true }),
  ]);

  return {
    users: users.map((user) => ({
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      image: user.image ?? null,
      role: user.role ?? "buyer",
      banned: user.banned === true,
      createdAt: user.createdAt,
    })),
    stats: {
      totalUsers,
      activeUsers: totalUsers - blockedUsers,
      blockedUsers,
    },
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  };
}

export async function setUserRole(adminId: string, userId: string, role: Role) {
  await runAdminChange(adminId, async (session) => {
    const user = await findUserOrFail(userId, session);

    if (user.role === role) {
      throw new AdminActionError(409, `This user is already ${role === "admin" ? "an" : "a"} ${role}.`);
    }

    // Only an admin decides who sells: a seller needs an approved application.
    if (role === "seller") {
      const approved = await sellerApplicationCollection.findOne(
        { userId, status: "approved" },
        { session }
      );
      if (!approved) {
        throw new AdminActionError(409, "This user has no approved seller application.");
      }
    }

    if (user.role === "admin" && user.banned !== true) {
      await requireAnotherActiveAdmin(user._id, session);
    }

    await userCollection.updateOne(
      { _id: user._id },
      { $set: { role, updatedAt: new Date() } },
      { session }
    );
  });
}

export async function setUserBanned(adminId: string, userId: string, banned: boolean) {
  await runAdminChange(adminId, async (session) => {
    const user = await findUserOrFail(userId, session);

    if ((user.banned === true) === banned) {
      throw new AdminActionError(409, banned ? "This user is already blocked." : "This user is already active.");
    }

    if (banned && user.role === "admin") {
      await requireAnotherActiveAdmin(user._id, session);
    }

    await userCollection.updateOne(
      { _id: user._id },
      { $set: { banned, updatedAt: new Date() } },
      { session }
    );

    // Blocking signs the user out everywhere. Unblocking does not bring old sessions back.
    if (banned) {
      await sessionCollection.deleteMany({ userId: user._id }, { session });
    }
  });
}

/* ---------- Seller applications ---------- */

export async function findSellerApplications(query: {
  status: string;
  page: number;
  limit: number;
}) {
  const filter = { status: query.status as "pending" | "approved" | "rejected" };
  const skip = (query.page - 1) * query.limit;

  const [applications, total, pending, approved, rejected] = await Promise.all([
    sellerApplicationCollection
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(query.limit)
      .toArray(),
    sellerApplicationCollection.countDocuments(filter),
    sellerApplicationCollection.countDocuments({ status: "pending" }),
    sellerApplicationCollection.countDocuments({ status: "approved" }),
    sellerApplicationCollection.countDocuments({ status: "rejected" }),
  ]);

  // One query for every applicant's current profile picture (not one query per row).
  const userIds = applications
    .map((application) => application.userId)
    .filter((id) => ObjectId.isValid(id))
    .map((id) => new ObjectId(id));
  const users = await userCollection
    .find({ _id: { $in: userIds } }, { projection: { image: 1 } })
    .toArray();
  const imageByUserId = new Map(users.map((user) => [user._id.toString(), user.image ?? null]));

  return {
    applications: applications.map((application) => ({
      id: application._id.toString(),
      userId: application.userId,
      applicantName: application.applicantName,
      applicantEmail: application.applicantEmail,
      applicantImage: imageByUserId.get(application.userId) ?? null,
      storeName: application.storeName,
      storeDescription: application.storeDescription,
      contactEmail: application.contactEmail,
      contactPhone: application.contactPhone,
      portfolioUrl: application.portfolioUrl ?? null,
      status: application.status,
      rejectionReason: application.rejectionReason ?? null,
      reviewedAt: application.reviewedAt ?? null,
      createdAt: application.createdAt,
    })),
    stats: { pending, approved, rejected },
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  };
}

async function findPendingApplication(applicationId: string, session: ClientSession) {
  const application = await sellerApplicationCollection.findOne(
    { _id: new ObjectId(applicationId) },
    { session }
  );
  if (!application) {
    throw new AdminActionError(404, "Application not found.");
  }
  if (application.status !== "pending") {
    throw new AdminActionError(409, "This application has already been reviewed.");
  }
  return application;
}

// Approves the application and makes the applicant a seller, both in one transaction.
export async function approveSellerApplication(adminId: string, applicationId: string) {
  await runAdminChange(adminId, async (session) => {
    const application = await findPendingApplication(applicationId, session);

    const user = ObjectId.isValid(application.userId)
      ? await userCollection.findOne({ _id: new ObjectId(application.userId) }, { session })
      : null;
    if (!user) {
      throw new AdminActionError(404, "The applicant's account no longer exists.");
    }
    if (user.banned === true || user.role !== "buyer") {
      throw new AdminActionError(409, "Only an active buyer can be approved as a seller.");
    }

    const now = new Date();
    await sellerApplicationCollection.updateOne(
      { _id: application._id },
      { $set: { status: "approved", reviewedAt: now, reviewedBy: adminId, updatedAt: now } },
      { session }
    );
    await userCollection.updateOne(
      { _id: user._id },
      { $set: { role: "seller", updatedAt: now } },
      { session }
    );
  });
}

// Rejects the application with a reason. The user's role does not change.
export async function rejectSellerApplication(
  adminId: string,
  applicationId: string,
  rejectionReason: string
) {
  await runAdminChange(adminId, async (session) => {
    const application = await findPendingApplication(applicationId, session);

    const now = new Date();
    await sellerApplicationCollection.updateOne(
      { _id: application._id },
      {
        $set: {
          status: "rejected",
          rejectionReason,
          reviewedAt: now,
          reviewedBy: adminId,
          updatedAt: now,
        },
      },
      { session }
    );
  });
}
