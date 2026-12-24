import { once } from "node:events";
import type { AddressInfo } from "node:net";
import app from "../../src/app.ts";

// Netlify calls a function for every request, but Express needs a server. So Express listens on a
// free local port inside the function, and each request is passed on to it unchanged.
// This runs once per function instance; later requests reuse the server and the MongoDB connection.
const server = app.listen(0, "127.0.0.1");
// A new local connection per request: Netlify pauses idle functions, which breaks kept-open ones.
server.maxRequestsPerSocket = 1;
await once(server, "listening");
const { port } = server.address() as AddressInfo;

// These describe one connection only, so they are not passed on.
const connectionHeaders = ["connection", "keep-alive", "transfer-encoding"];

export default async function handler(request: Request) {
  const { pathname, search } = new URL(request.url);
  const headers = new Headers(request.headers);
  for (const name of [...connectionHeaders, "host", "content-length"]) headers.delete(name);

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const response = await fetch(`http://127.0.0.1:${port}${pathname}${search}`, {
    method: request.method,
    headers,
    // The exact bytes: Stripe signs the raw body.
    body: hasBody ? await request.arrayBuffer() : undefined,
    // Redirects (back from SSLCommerz) are for the browser, not for this function.
    redirect: "manual",
  });

  const responseHeaders = new Headers(response.headers);
  for (const name of connectionHeaders) responseHeaders.delete(name);
  return new Response(response.body, { status: response.status, headers: responseHeaders });
}

// Every URL of this site goes to Express.
export const config = { path: "/*" };
