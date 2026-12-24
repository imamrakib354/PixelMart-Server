import type { NextFunction, Request, Response } from "express";

const WINDOW_MS = 60_000;
const MAX_PER_PERSON = 10;
const MAX_TOTAL = 60;

// Kept in memory only: the counters start again every minute.
let windowStart = Date.now();
let total = 0;
const requests = new Map<string, number>();

// Limits the AI routes, because every request uses the Gemini quota. Use it after optionalToken.
export function aiRateLimit(req: Request, res: Response, next: NextFunction) {
  if (Date.now() - windowStart >= WINDOW_MS) {
    windowStart = Date.now();
    total = 0;
    requests.clear();
  }

  // Guests come through the Next.js server, which passes on the visitor's address. That header can
  // be faked, so the total limit protects the quota as well.
  const address = req.get("x-forwarded-for")?.split(",")[0].trim().slice(0, 64);
  const person = req.user?.id || address || req.ip || "unknown";
  const count = requests.get(person) ?? 0;

  if (count >= MAX_PER_PERSON || total >= MAX_TOTAL) {
    return res.status(429).json({
      success: false,
      message: "Too many AI requests. Please wait a minute and try again.",
    });
  }

  requests.set(person, count + 1);
  total += 1;
  next();
}
