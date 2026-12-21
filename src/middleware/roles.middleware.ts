import type { NextFunction, Request, Response } from "express";

// Use these after verifyToken: router.post("/", verifyToken, verifySeller, handler)
export function verifyBuyer(req: Request, res: Response, next: NextFunction) {
  if (req.user?.role !== "buyer") {
    return res.status(403).json({ message: "Forbidden" });
  }
  next();
}

export function verifySeller(req: Request, res: Response, next: NextFunction) {
  if (req.user?.role !== "seller") {
    return res.status(403).json({ message: "Forbidden" });
  }
  next();
}

export function verifyAdmin(req: Request, res: Response, next: NextFunction) {
  if (req.user?.role !== "admin") {
    return res.status(403).json({ message: "Forbidden" });
  }
  next();
}
