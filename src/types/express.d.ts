import type { AuthUser } from "../modules/user/user.model.ts";

// Adds req.user (set by verifyToken) to Express's Request type.
declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export {};
