# AGENTS.md — pixelmart-server (`api/`)

Inherits the workspace rules in `../AGENTS.md`. This folder is its own Git repository (remote `PixelMart-Server`, branch `main`); the owner makes the commits. It is a working Express app; see `../docs/project/PROJECT_STATUS.md` for what exists.

## Scope and commands
- Express 5 + TypeScript (strict, ESM, run with `tsx`) + official MongoDB driver + `@supabase/supabase-js`. Base path `/api/v1`; `GET /` returns a plain-text health message. Database `PixelMart_DB` (shared with the web app's Better Auth).
- Commands: `npm run dev` (`tsx watch src/server.ts`, default port 5000), `npm run typecheck`. `npm run build` references a missing `tsconfig.build.json` (known gap); there are no tests. Needs `.env` (see `.env.example`: `MONGODB_URI`, `BETTER_AUTH_URL`, `PORT`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SUPABASE_BUCKET_NAME`); never print or commit its values.
- Contract and docs: `../docs/api/API_DESIGN.md` (as-built endpoint table at the top), `API_CONVENTIONS.md`, `openapi.yaml` (**not yet updated** for the implemented endpoints). Data: `../docs/database/DATABASE_DESIGN.md` (as-built note). Storage: `../docs/integrations/FILE_STORAGE_AND_DOWNLOADS.md` (as-built note).

## Structure (as built)
`src/server.ts` (connect, ensure indexes, listen) → `src/app.ts` (cors from `BETTER_AUTH_URL`, json, `/api/v1`) → `src/routes/index.ts` → `src/modules/<name>/`. Modules now: `seller`, `category`, `product`; each has `<name>.model.ts` (interface, typed collection such as `db.collection<Product>("products")`, `ensure*Indexes()`), `<name>.routes.ts` (register endpoints only), `<name>.controller.ts` (read `req`, validate input by hand, call the service, send the HTTP response) and `<name>.service.ts` (business logic, Supabase and MongoDB operations). Shared: `src/config/db.ts` (the single `MongoClient`; never create another), `src/config/supabase.ts` (server client; secret key never leaves the server or logs). `src/middleware/` holds `auth.middleware.ts` (verifyToken) and `roles.middleware.ts`; `src/types/express.d.ts` adds `req.user`; `src/lib/` is empty. Use `.ts` extensions in relative imports.
- Endpoints now: `POST/GET /seller-applications(/me)`, `GET /categories`, `POST /products/upload-url`, `POST /products`.

## Rules
- Identity: `verifyToken` (`src/middleware/auth.middleware.ts`) checks the Bearer JWT (jose `createRemoteJWKSet` on `${BETTER_AUTH_URL}/api/auth/jwks`, issuer/audience = that origin), loads the current user from the Better Auth `user` collection, rejects missing (401) or `banned` (403) users and sets `req.user` (`id`, `name`, `email`, `role`, `banned`). The role always comes from MongoDB, never from the JWT claim. Role guards `verifyBuyer`/`verifySeller`/`verifyAdmin` live in `src/middleware/roles.middleware.ts`; use `router.post("/", verifyToken, verifySeller, handler)` and `req.user.id` for ownership.
- Never spread `req.body` into a document. Read allowed fields explicitly, validate them (types, lengths, ranges, https URLs) and set controlled fields on the server: `sellerId`, `status: "pending"`, `totalSales`, `averageRating`, `totalReviews`, `fileSize` (from Supabase), timestamps.
- Money is integer paisa (`pricePaisa`, `discountPricePaisa`: 1,000–10,000,000; discount < price).
- Product files: the ZIP never passes through Express. `POST /products/upload-url` validates name/size/MIME (`.zip`, ≤ 50 MB, accepted ZIP MIME types or empty) and returns a one-time signed upload token for `products/<sellerId>/<uuid>.zip` (`upsert: false`). `POST /products` checks the key belongs to the seller, the category is active, the object exists (`storage.info`, real size/MIME) and the key is unused; unique index on `storageKey` (409). Store only the key; never return it from public APIs, never create public or stored signed URLs.
- Error responses are `{ message }` with status 400 (validation), 401 (no session), 403 (wrong role), 409 (duplicate), 422 (rule failure), 500/502. Log server errors with `console.error`; never log secrets or tokens.
- Index setup lives in each model's `ensure*Indexes()` and is called from `server.ts` at startup. `categories` are seeded with the 8 launch categories when empty.
- New collections beyond the owner-approved set, Redis, queues, cron or email are out of scope (DEC-041, DEC-050). Do not implement planned-but-unrequested features (admin approval, orders, payments, downloads, reviews, AI) unless asked.

## Planned, not built
Zod validation and the response envelope, JWT/JWKS verification and role middleware, blocked-account checks, repositories/adapters (SSLCommerz, AI), rate limiting, structured logging, transactions, orphan-file cleanup, ZIP signature checks, tests (Vitest + Supertest + `MongoMemoryReplSet`, `../docs/testing/TEST_STRATEGY.md`).
