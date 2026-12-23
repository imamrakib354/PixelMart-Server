import type { Request, Response } from "express";
import { text } from "../../lib/query.ts";
import { PHONE_PATTERN, readStoreDetails } from "../seller/seller.validation.ts";
import type { AuthUser } from "./user.model.ts";
import { getProfile, updateProfile, type ProfileInput } from "./user.service.ts";

// Reads only the fields this role may change, so an email, role or status in the body is ignored.
// Returns an error message when something is invalid.
function readProfile(body: unknown, role: AuthUser["role"]): ProfileInput | string {
  const data = (body ?? {}) as Record<string, unknown>;
  const name = text(data.name);
  const image = text(data.image);

  if (!name || name.length > 60) return "Name must be 1 to 60 characters.";
  if (image && (!image.startsWith("https://") || !URL.canParse(image))) {
    return "Profile photo must be a valid https image link.";
  }
  const profile: ProfileInput = { name, ...(image ? { image } : {}) };

  if (role === "seller") {
    const store = readStoreDetails(data);
    return typeof store === "string" ? store : { ...profile, store };
  }

  const phone = text(data.phone);
  const bio = text(data.bio);
  if (phone && !PHONE_PATTERN.test(phone)) return "Enter a valid phone number.";
  if (bio.length > 300) return "Bio must be 300 characters or fewer.";
  return { ...profile, phone, bio };
}

// GET /users/me
export async function getMe(req: Request, res: Response) {
  try {
    return res.json({ user: await getProfile(req.user!) });
  } catch (error) {
    console.error("Failed to get the profile:", error);
    return res.status(500).json({ message: "Could not load your profile." });
  }
}

// PATCH /users/me
export async function updateMe(req: Request, res: Response) {
  try {
    // The id and role come from verifyToken, never from the request body.
    const user = req.user!;
    const input = readProfile(req.body, user.role);
    if (typeof input === "string") {
      return res.status(400).json({ message: input });
    }

    const updated = await updateProfile(user, input);
    if (!updated) {
      return res.status(404).json({ message: "Your profile was not found." });
    }
    return res.json({ message: "Profile updated." });
  } catch (error) {
    console.error("Failed to update the profile:", error);
    return res.status(500).json({ message: "Could not update your profile." });
  }
}
