import { ObjectId } from "mongodb";
import { productCollection } from "../product/product.model.ts";
import { userCollection, type AuthUser } from "../user/user.model.ts";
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
  user: AuthUser,
  input: SellerApplicationInput
): Promise<CreateResult> {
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
  // reviewedBy (the admin's id) stays private.
  return sellerApplicationCollection.findOne(
    { userId },
    { projection: { _id: 0, reviewedBy: 0 } }
  );
}

// An active seller's public profile. Their email and phone number are not included.
export async function findPublicSeller(sellerId: string) {
  const user = await userCollection.findOne(
    { _id: new ObjectId(sellerId), role: "seller", banned: { $ne: true } },
    { projection: { name: 1, image: 1 } }
  );
  if (!user) return null;

  const [store, products] = await Promise.all([
    sellerApplicationCollection.findOne({ userId: sellerId, status: "approved" }),
    productCollection
      .find(
        { sellerId, status: "approved" },
        { projection: { totalSales: 1, totalReviews: 1, averageRating: 1 } }
      )
      .toArray(),
  ]);

  const reviews = products.reduce((sum, product) => sum + product.totalReviews, 0);
  const stars = products.reduce(
    (sum, product) => sum + product.averageRating * product.totalReviews,
    0
  );

  return {
    id: sellerId,
    name: user.name,
    image: user.image ?? null,
    storeName: store?.storeName ?? user.name,
    about: store?.storeDescription ?? "",
    portfolioUrl: store?.portfolioUrl ?? null,
    sellerSince: store?.reviewedAt ?? null,
    products: products.length,
    sales: products.reduce((sum, product) => sum + product.totalSales, 0),
    reviews,
    rating: reviews > 0 ? stars / reviews : null,
  };
}
