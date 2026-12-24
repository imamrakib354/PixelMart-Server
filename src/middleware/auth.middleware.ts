import type { NextFunction, Request, Response } from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { ObjectId } from "mongodb";
import { userCollection } from "../modules/user/user.model.ts";

// The Next.js app where Better Auth runs. The JWT issuer and audience are this origin.
const authOrigin = new URL(process.env.BETTER_AUTH_URL || "http://localhost:3000").origin;

// Public keys used to check the JWT signature. Created once; jose caches the keys.
const JWKS = createRemoteJWKSet(new URL("/api/auth/jwks", authOrigin));

// Checks the Bearer token, loads the current user from MongoDB and puts it on req.user.
export async function verifyToken(req: Request, res: Response, next: NextFunction) {
  // 1. Get the token from the Authorization header
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) {
    return res.status(401).json({ message: "Unauthorized" });
  }
  const token = authHeader.split(" ")[1];

  // 2. Verify signature, expiry, issuer and audience
  let userId: string | undefined;
  try {
    const { payload } = await jwtVerify(token, JWKS, {
      issuer: authOrigin,
      audience: authOrigin,
    });
    userId = payload.sub;
  } catch {
    return res.status(401).json({ message: "Invalid or expired token" });
  }

  // 3. The subject is the user's id
  if (!userId || !ObjectId.isValid(userId)) {
    return res.status(401).json({ message: "Invalid user identity" });
  }

  // 4. Find the current user (the role in the database is the one that counts)
  try {
    const user = await userCollection.findOne({ _id: new ObjectId(userId) });
    if (!user) {
      return res.status(401).json({ message: "User not found" });
    }
    if (user.banned === true) {
      return res.status(403).json({ message: "Your account has been blocked" });
    }

    // 5. Attach the verified user and continue
    req.user = {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      role: user.role,
      banned: false,
    };
    next();
  } catch (error) {
    console.error("Failed to load the user:", error);
    return res.status(500).json({ message: "Could not verify your account" });
  }
}

// For public routes that also know the signed-in user. Guests continue without req.user; a token
// that is sent must be valid, so blocked users are refused as everywhere else.
export async function optionalToken(req: Request, res: Response, next: NextFunction) {
  if (!req.headers.authorization) return next();
  return verifyToken(req, res, next);
}
