import type { Request } from "express";

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role?: string;
};

/**
 * Verifies the request's Better Auth session. The browser session cookie is forwarded by the
 * Next.js server action; Better Auth (hosted in the Next.js app) answers whether it is valid.
 * Returns the user, or null when there is no valid session.
 */
export async function getSessionUser(req: Request): Promise<SessionUser | null> {
  const cookie = req.headers.cookie;
  if (!cookie) return null;

  const authUrl = process.env.BETTER_AUTH_URL || "http://localhost:3000";
  const response = await fetch(new URL("/api/auth/get-session", authUrl), {
    headers: { cookie },
  });
  if (!response.ok) return null;

  const data = (await response.json().catch(() => null)) as {
    user?: SessionUser;
  } | null;
  return data?.user ?? null;
}
