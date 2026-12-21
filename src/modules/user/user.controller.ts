import type { Request, Response } from "express";

// GET /users/me: the signed-in user's safe identity (verifyToken already loaded it).
export function getMe(req: Request, res: Response) {
  const user = req.user!;
  return res.json({
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      accountStatus: user.banned ? "blocked" : "active",
    },
  });
}
