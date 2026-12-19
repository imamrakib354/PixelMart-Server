# AGENTS.md — pixelmart-server (`api/`)

Inherits the workspace rules in `../AGENTS.md`. This folder becomes the `pixelmart-server` repository; until T-API-001 is approved and run it contains only this file — no `package.json`, no commands.

## Scope
- Express + TypeScript (strict, ESM) + Zod + official MongoDB driver, deployed to Vercel. Base path `/api/v1`. Contract: `../docs/api/openapi.yaml`, `API_DESIGN.md`, `API_CONVENTIONS.md`. Data: `../docs/database/*`. Integrations: `../docs/integrations/*`.

## Layering (mandatory)
`route → middleware (auth, role, validate) → controller → service → repository / adapter`. Modules (per PROJECT_STRUCTURE): `health, users, categories, products, sellers, cart, wishlist, checkout, orders, payments, downloads, reviews, analytics, ai, uploads`. Services own business rules; repositories own all MongoDB access; adapters (SSLCommerz, R2, ImgBB, AI) own all network I/O and have fakes for tests.

## Rules
- Auth chain on protected routes: `verifyToken` (jose remote JWKS, EdDSA, `iss`/`aud` = web URL) → `loadUser` → `verifyActiveAccount` → `requireRole`. Identity only from `req.user`; never from body/query/token role claims.
- Every repository call for self-scoped data includes the actor filter (`buyerId`, `sellerId`, `userId`); not-owned → 404.
- Zod `.strict()` for params/query/body; `query parser: simple`; no client objects in Mongo filters; escape regex input.
- Money: integer paisa only; commission `floor((gross+5)/10)`; parse gateway amounts as decimal strings.
- Transactions: payment finalization, review rating changes, role/block changes with the last-admin guard, product delete. Never call external services inside a transaction; side effects (R2 deletes, session deletes) after commit.
- Payments: only a successful SSLCommerz validation/query changes a payment to `succeeded`; callbacks are untrusted; IPN always answers 200 after processing; redirects built from `WEB_URL` + fixed paths.
- Files: presigned PUT (10 min) under `pending/{sellerId}/`; verify HEAD + 16-byte signature; copy to `products/{id}/v{n}/`; downloads are 60 s presigned GET after entitlement checks; never serialise `storageKey`.
- Responses use the envelope from API_CONVENTIONS; errors use stable codes; logs are structured with secrets redacted.
- New collections, Redis, queues, cron or email are out of scope (DEC-041).

## Tests (planned)
Vitest + Supertest + `MongoMemoryReplSet` (transactions need a replica set); local Ed25519 keys for JWTs; fake adapters. Critical suite: `../docs/testing/TEST_STRATEGY.md` §6.
