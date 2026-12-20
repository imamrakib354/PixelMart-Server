import type { SessionUser } from "../../lib/get-session.ts";
import {
  sellerApplicationCollection,
  type SellerApplication,
} from "./seller.model.ts";

export type SellerApplicationInput = {
  storeName: string;
  storeDescription: string;
  contactEmail: string;
  contactPhone: string;
  portfolioUrl?: string;
};

type CreateResult =
  | { application: SellerApplication }
  | { status: number; message: string };

export async function createSellerApplication(
  user: SessionUser,
  input: SellerApplicationInput
): Promise<CreateResult> {
  // Only buyers can apply.
  if (user.role !== "buyer") {
    return { status: 403, message: "Only buyer accounts can apply to become a seller." };
  }

  // One application per user.
  const existing = await sellerApplicationCollection.findOne({ userId: user.id });
  if (existing) {
    return { status: 409, message: "You have already submitted a seller application." };
  }

  const now = new Date();
  const application: SellerApplication = {
    userId: user.id,
    applicantName: user.name,
    applicantEmail: user.email,
    ...input,
    status: "pending",
    createdAt: now,
    updatedAt: now,
  };

  try {
    // Insert a copy so the driver's added _id is not part of the response.
    await sellerApplicationCollection.insertOne({ ...application });
  } catch (error) {
    // The unique userId index catches two submissions racing each other.
    if ((error as { code?: number }).code === 11000) {
      return { status: 409, message: "You have already submitted a seller application." };
    }
    throw error;
  }

  return { application };
}

export async function getMySellerApplication(userId: string) {
  return sellerApplicationCollection.findOne({ userId }, { projection: { _id: 0 } });
}
