import { ObjectId } from "mongodb";
import { sellerApplicationCollection } from "../seller/seller.model.ts";
import type { StoreDetails } from "../seller/seller.validation.ts";
import { userCollection, type AuthUser } from "./user.model.ts";

export type ProfileInput = {
  name: string;
  /** Only sent when the photo changes. */
  image?: string;
  /** Buyers and admins. */
  phone?: string;
  bio?: string;
  /** Sellers: saved on their store instead of phone and bio. */
  store?: StoreDetails;
};

// The signed-in user's own profile (safe fields only).
export async function getProfile(user: AuthUser) {
  const profile = await userCollection.findOne(
    { _id: new ObjectId(user.id) },
    { projection: { image: 1, phone: 1, bio: 1 } }
  );
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    accountStatus: user.banned ? "blocked" : "active",
    image: profile?.image ?? null,
    phone: profile?.phone ?? "",
    bio: profile?.bio ?? "",
  };
}

// Saves the profile of the signed-in user. `user` comes from the verified JWT, so nobody can change
// another account. Returns false when the account or store was not found.
export async function updateProfile(user: AuthUser, input: ProfileInput) {
  const { store, ...profile } = input;
  const updatedAt = new Date();

  if (store) {
    const result = await sellerApplicationCollection.updateOne(
      { userId: user.id, status: "approved" },
      {
        $set: { ...store, updatedAt },
        // An emptied portfolio link is removed.
        ...(store.portfolioUrl ? {} : { $unset: { portfolioUrl: "" } }),
      }
    );
    if (result.matchedCount === 0) return false;
  }

  const result = await userCollection.updateOne(
    { _id: new ObjectId(user.id), role: user.role },
    { $set: { ...profile, updatedAt } }
  );
  return result.matchedCount === 1;
}
