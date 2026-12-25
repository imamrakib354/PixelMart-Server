<div align="center">

# PixelMart API

**REST API for a multi-vendor digital product marketplace**

Authentication checks, catalogue, orders, payments, private file delivery, analytics and AI search for PixelMart.

[![Node.js](https://img.shields.io/badge/Node.js-22%2B-3c873a?logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![Express](https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white)](https://expressjs.com)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![MongoDB](https://img.shields.io/badge/MongoDB-native_driver-13aa52?logo=mongodb&logoColor=white)](https://www.mongodb.com)
[![Stripe](https://img.shields.io/badge/Stripe-test_mode-635bff?logo=stripe&logoColor=white)](https://stripe.com)

[**Live API**](https://pixelmart-server.netlify.app) · [**Live Website**](https://pixelmart-client.netlify.app) · [**Backend Repository**](https://github.com/imamrakib354/PixelMart-Server) · [**Frontend Repository**](https://github.com/imamrakib354/PixelMart-Client)

Base URL: `https://pixelmart-server.netlify.app/api/v1`

</div>

---

PixelMart lets independent creators sell digital files such as templates, UI kits and e-books. This service holds every business rule of the marketplace. The [Next.js frontend](https://github.com/imamrakib354/PixelMart-Client) renders the pages and hosts sign-in, but it decides nothing about prices, payments, permissions or file access.

**Backend highlights**

- **Stateless verification of Better Auth JWTs** through a remote JWKS, with the role and blocked status read from MongoDB on every request
- **Two payment gateways behind one verification path**, safe against repeated webhooks and price changes
- **MongoDB transactions and partial unique indexes** that prevent double purchases, duplicate reviews and removing the last admin
- **Aggregation pipelines** for the homepage, the public catalogue and three role dashboards
- **Private file storage**, with checks on the real file contents and downloads that never expose a storage link
- **AI product search** that can only select from real catalogue results, and works without the AI when it has to

> [!NOTE]
> Only Stripe test keys and the SSLCommerz sandbox are accepted. The code refuses live credentials.

## Table of Contents

- [Overview](#overview)
- [Core Features](#core-features)
- [Technology Stack](#technology-stack)
- [System Architecture](#system-architecture)
- [Folder Structure](#folder-structure)
- [Authentication and JWT Verification](#authentication-and-jwt-verification)
- [Role-Based Access Control](#role-based-access-control)
- [Database Design](#database-design)
- [Indexing and Query Design](#indexing-and-query-design)
- [Aggregation Pipelines](#aggregation-pipelines)
- [API Reference](#api-reference)
- [Search, Filtering, Sorting and Pagination](#search-filtering-sorting-and-pagination)
- [Payment Architecture](#payment-architecture)
- [Seller Earnings and Commission](#seller-earnings-and-commission)
- [File Storage and Secure Downloads](#file-storage-and-secure-downloads)
- [AI and Recommendations](#ai-and-recommendations)
- [Security and Data Integrity](#security-and-data-integrity)
- [Local Installation](#local-installation)
- [Environment Variables](#environment-variables)
- [Local Payment Testing](#local-payment-testing)
- [Deployment](#deployment)
- [Errors and Troubleshooting](#errors-and-troubleshooting)
- [Scripts and Testing](#scripts-and-testing)
- [Engineering Decisions](#engineering-decisions)
- [Known Limitations](#known-limitations)
- [Author](#author)

## Overview

The API serves three roles whose interests differ. A buyer must get exactly what was paid for, a seller must be credited correctly even when one order contains products from several sellers, and an admin must be able to step in without being able to fake a payment.

Its responsibilities:

- verify who is calling and what they may do
- run the seller application and product approval workflows
- search, filter, sort and page the public catalogue
- calculate prices, create orders and confirm payments with the gateways
- protect product files, and stream them to verified buyers
- calculate sales, earnings, commission and platform statistics
- control what the AI provider can see and do

Requests normally come from the Next.js server, which adds the user's token. The API can be used by any client that sends a valid token.

## Core Features

| Area | Implemented |
| --- | --- |
| **Authentication and authorization** | JWT and JWKS verification, three role guards, ownership checks, account blocking with session removal, protection of the last active admin |
| **Marketplace** | Seller applications, product publishing and moderation, categories, public seller profiles, search with filters, sorting and paging |
| **Orders and payments** | Saved cart, price quote, Stripe Checkout, SSLCommerz, signed webhook, IPN, verified fulfilment, order history, protection against duplicate processing |
| **Digital assets** | One-time upload permissions, file size and signature checks, purchase checks, streamed downloads, last-download record |
| **Reviews** | Verified purchases only, one review per product, transactional rating totals, moderation with a reason |
| **Analytics** | Buyer, seller and admin dashboards, monthly charts, commission, best sellers, earning statements |
| **AI** | Product search from a description, Help Center answers, fallback model, rule-based fallback search, request limit |
| **Personalization** | Rule-based ranking from purchases and recent searches |

## Technology Stack

"Declared" is the range in [`package.json`](package.json); "Resolved" is the exact version in [`package-lock.json`](package-lock.json).

**Runtime dependencies**

| Package | Declared | Resolved | Purpose in PixelMart |
| --- | --- | --- | --- |
| `express` | ^5.3.0 | 5.3.0 | HTTP server, routing and middleware |
| `mongodb` | ^7.10.1 | 7.10.1 | Native driver: queries, aggregation, transactions, indexes |
| `jose` | ^6.3.1 | 6.3.1 | JWT verification with a cached remote key set |
| `stripe` | ^23.4.0 | 23.4.0 | Checkout Sessions and webhook signatures |
| `@supabase/supabase-js` | ^2.120.1 | 2.120.1 | Private bucket: upload permissions, file info, signed URLs |
| `@google/genai` | ^3.12.0 | 3.12.0 | Gemini: function calling and structured output |
| `cors` | ^2.8.6 | 2.8.6 | Allows browser calls from the frontend's origin only |
| `dotenv` | ^18.0.10 | 18.0.10 | Loads `.env` for local development |

**Development dependencies**

| Package | Declared | Resolved | Purpose |
| --- | --- | --- | --- |
| `typescript` | ^7.1.2 | 7.1.2 | Strict type checking and the build |
| `tsx` | ^4.23.16 | 4.23.16 | Runs TypeScript with reload in development |
| `@types/express`, `@types/cors`, `@types/node` | ^5.0.6, ^2.8.19, ^26.6.12 | 5.0.6, 2.8.19, 26.6.12 | Type definitions |

- **External services:** MongoDB, Supabase Storage, Stripe, SSLCommerz, Google Gemini.
- **Built into Node.js:** `fetch` for the SSLCommerz REST API (it has no SDK here), streams for downloads, `crypto.randomUUID` for file names.
- **Not installed here:** Better Auth. It runs in the Next.js application, and this service only verifies the tokens that it issues.

## System Architecture

```mermaid
flowchart LR
  B["Browser"]

  subgraph Web["Next.js application"]
    N["Pages and Server Actions"]
    BA["Better Auth: sessions, JWT, JWKS"]
  end

  subgraph API["Express API"]
    MW["Token, role and rate-limit middleware"]
    C["Controllers"]
    S["Services"]
  end

  DB[("MongoDB")]
  SB[("Supabase private bucket")]
  ST["Stripe"]
  SSL["SSLCommerz"]
  G["Google Gemini"]

  B --> N
  B --> BA
  N -->|"Authorization Bearer JWT"| MW
  MW -->|"public keys"| BA
  MW -->|"current user"| DB
  MW --> C
  C --> S
  S --> DB
  S --> SB
  S --> ST
  S --> SSL
  S --> G
  ST -->|"signed webhook"| C
  SSL -->|"callbacks and IPN"| C
  BA --> DB
```

| Layer | Responsibility |
| --- | --- |
| **Routes** | Connect a method and path to its guards and controller |
| **Middleware** | Identify the user, check the role, limit AI requests |
| **Controllers** | Read and validate input, choose the status code, shape the response |
| **Services** | Business rules, database work and calls to other services |
| **Models** | Document types, collections and index definitions |

### A request from start to end

`PATCH /api/v1/products/:id`, a seller editing a product:

1. **Route.** [`product.routes.ts`](src/modules/product/product.routes.ts) runs `verifyToken`, `verifySeller` and then `updateMyProduct`.
2. **Authentication.** `verifyToken` checks the JWT, loads the user from MongoDB and sets `req.user`.
3. **Authorization.** `verifySeller` answers `403` for any other role.
4. **Controller.** `updateMyProduct` checks the id and every field. It reads only known fields, so a `status` or `sellerId` in the body is ignored.
5. **Service.** `updateSellerProduct` looks for `{ _id, sellerId }` with the id from the token, so another seller's product is simply not found. It checks the category and any new file, then saves the product as `pending`.
6. **Response.** `200` with a message, or `400`, `404`, `409` or `422` with the reason.

## Folder Structure

```text
api/
├── src/
│   ├── server.ts            # Local start: connect, create indexes, seed, listen
│   ├── app.ts               # Express app: CORS, Stripe webhook, parsers, routes, errors
│   ├── config/              # MongoDB, Supabase and Gemini clients
│   ├── middleware/          # auth, roles and rate-limit
│   ├── routes/index.ts      # Joins all module routers under /api/v1
│   ├── lib/                 # Query-string helpers and the sensitive-data check
│   ├── types/express.d.ts   # Adds req.user to Express
│   └── modules/
│       ├── admin/           # Users, applications, moderation, order monitoring
│       ├── ai/              # Product search and Help Center with Gemini
│       ├── cart/
│       ├── category/        # Also seeds the eight categories
│       ├── dashboard/       # Statistics for the three dashboards
│       ├── download/        # Purchase check and file streaming
│       ├── home/            # Homepage sections
│       ├── order/           # Quotes, order history, order model
│       ├── payment/         # Stripe, SSLCommerz, verification, fulfilment
│       ├── product/         # Catalogue, seller products, file checks
│       ├── recommendation/  # Personal ranking and search history
│       ├── review/          # Reviews and rating totals
│       ├── seller/          # Applications, public profile, sales, earnings
│       └── user/            # Own profile
├── netlify/functions/api.mts  # Runs the Express app as one Netlify function
├── netlify.toml
├── tsconfig.json            # Type checking
├── tsconfig.build.json      # Build into dist/
└── .env.example
```

One module in detail, `payment/`:

| File | Responsibility |
| --- | --- |
| [`payment.routes.ts`](src/modules/payment/payment.routes.ts) | Buyer routes with guards, gateway callbacks without |
| [`payment.controller.ts`](src/modules/payment/payment.controller.ts) | Reads input, checks the webhook signature, sends responses |
| [`payment.service.ts`](src/modules/payment/payment.service.ts) | Starts, verifies and completes payments, for both gateways |
| [`stripe.ts`](src/modules/payment/stripe.ts), [`sslcommerz.ts`](src/modules/payment/sslcommerz.ts) | Everything specific to one gateway |
| [`payment.model.ts`](src/modules/payment/payment.model.ts) | Types, collection and indexes |

Modules follow features, not technical layers, so a change to reviews stays inside `review/`. A module has only the files it needs; `home/`, for example, has no model.

## Authentication and JWT Verification

Better Auth runs in the Next.js application and owns accounts and sessions. Express shares neither its session nor its secret. It trusts a token only after checking it against Better Auth's **public** keys.

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant N as Next.js with Better Auth
  participant E as Express API
  participant D as MongoDB

  U->>N: Register or sign in
  N->>D: Save the account and the session
  N-->>U: Session cookie
  U->>N: Request that needs the API
  N->>N: Create a JWT for this session (15 minutes)
  N->>E: Authorization Bearer JWT
  E->>N: GET /api/auth/jwks when the key is not cached
  N-->>E: Public keys
  E->>E: Verify signature, expiry, issuer and audience
  E->>D: Load the user by the token subject
  D-->>E: Current role and blocked status
  E->>E: Role guard, then ownership check in the query
  E-->>N: Response
```

1. **The user signs in** through Better Auth, with email or Google. New accounts always get the role `buyer`.
2. **Better Auth saves the session** in MongoDB and sets a cookie for the website.
3. **The Next.js server asks Better Auth for a JWT.** It lasts 15 minutes. The issuer and the audience are the website's origin, and the subject is the user's id.
4. **The token travels in a header:**

   ```http
   Authorization: Bearer <access_token>
   ```

5. **Express extracts the token.** A missing or malformed header gives `401`.
6. **`jose` verifies it.** `createRemoteJWKSet` downloads the public keys from `<BETTER_AUTH_URL>/api/auth/jwks` and caches them. `jwtVerify` checks the signature, expiry, issuer and audience.
7. **The current user is loaded** from MongoDB by the token's subject.
8. **Blocked accounts stop here** with `403`.
9. **A role guard** compares the role from the database.
10. **The service checks ownership** by adding the user's id to the database query.

```ts
// src/middleware/auth.middleware.ts
const JWKS = createRemoteJWKSet(new URL("/api/auth/jwks", authOrigin));

const { payload } = await jwtVerify(token, JWKS, {
  issuer: authOrigin,
  audience: authOrigin,
});
```

| Situation | Status | Body |
| --- | --- | --- |
| No `Bearer` header | 401 | `{ "message": "Unauthorized" }` |
| Wrong signature, expired, wrong issuer or audience | 401 | `{ "message": "Invalid or expired token" }` |
| Subject is not a valid id | 401 | `{ "message": "Invalid user identity" }` |
| The account no longer exists | 401 | `{ "message": "User not found" }` |
| Blocked account | 403 | `{ "message": "Your account has been blocked" }` |
| Wrong role | 403 | `{ "message": "Forbidden" }` |

**Why it works this way**

- **Sessions and JWTs together.** The session keeps a person signed in to the website and can be ended at any time. The JWT proves that identity to a second service without sharing a cookie or a secret.
- **JWKS.** It publishes only public keys. Express can verify tokens but can never create one, and there is no shared secret to leak.
- **The role comes from the database.** The token does contain a role, but Express ignores it. Otherwise a demoted admin would keep admin rights until the token expired.
- **Blocking works immediately.** Blocking deletes the user's sessions, and any token that is still valid fails the check on the next request.
- **Optional sign-in.** Public routes that also know the user (`/ai/*`, `/recommendations`) accept guests. A token that is sent must still be valid.

One variable controls all of this. `BETTER_AUTH_URL` sets the JWKS address, the issuer, the audience and the CORS origin, and it must equal the website's own `BETTER_AUTH_URL`.

Source: [`auth.middleware.ts`](src/middleware/auth.middleware.ts), and [`lib/auth.ts`](https://github.com/imamrakib354/PixelMart-Client/blob/main/lib/auth.ts) in the frontend.

## Role-Based Access Control

| Action | Guest | Buyer | Seller | Admin |
| --- | :---: | :---: | :---: | :---: |
| Browse approved products, reviews and seller pages | ✓ | ✓ | ✓ | ✓ |
| AI search and Help Center | ✓ | ✓ | ✓ | ✓ |
| Edit own profile | | ✓ | ✓ | ✓ |
| Cart, checkout and own orders | | ✓ | | |
| Download purchased products | | ✓ | | |
| Write, edit and delete own reviews | | ✓ | | |
| Apply to become a seller | | ✓ | | |
| Publish products and manage own products | | | ✓ | |
| See own sales, earnings and product reviews | | | ✓ | |
| Approve, reject, archive and delete products | | | | ✓ |
| Review seller applications | | | | ✓ |
| Change roles, block and unblock users | | | | ✓ |
| Monitor all orders and payments | | | | ✓ (read only) |
| Remove reviews with a reason | | | | ✓ |

**Admins do not inherit other roles.** Each guard accepts exactly one role, so an admin cannot buy products or publish them.

Three different questions are asked, in this order:

1. **Authentication:** who is this? (`verifyToken`)
2. **Role:** may this kind of user do this? (`verifyBuyer`, `verifySeller`, `verifyAdmin`)
3. **Ownership:** is this *their* record? The id from the token is part of the query, for example `{ _id, sellerId }`. Other people's records answer `404`, which does not reveal that they exist.

**Safeguards for admin actions** ([`admin.service.ts`](src/modules/admin/admin.service.ts))

- Role changes, blocking and application decisions run in a transaction that first checks that the acting admin is still active.
- The last active admin cannot be demoted or blocked. Every such change also writes to one shared guard document, so two admins acting at the same moment run one after the other.
- A user can become a seller only with an approved application.
- No endpoint changes an order or a payment by hand.

## Database Design

One MongoDB database, `PixelMart_DB`, is shared with the website.

**Managed by this API**

| Collection | Purpose | Important fields | Refers to |
| --- | --- | --- | --- |
| `products` | Catalogue and moderation state | name, prices, tags, `storageKey`, file type and size, `status`, reasons, rating and sales totals | user (seller), category |
| `categories` | The eight product categories | name, `slug`, `sortOrder`, `isActive` | |
| `sellerApplications` | Seller requests; later the store profile | store and contact details, `status`, `rejectionReason` | user |
| `cart` | One document per product in a cart | `buyerId`, `productId` | user, product |
| `orders` | Purchases with product snapshots | buyer, `items[]`, totals, statuses, `reserved`, `paidAt` | user, products |
| `payments` | One payment attempt per order | `transactionId`, gateway, amount, `status`, gateway references | order, user |
| `reviews` | Ratings, comments and moderation | rating, comment, `status`, moderation details | product, user |
| `downloads` | When a buyer last downloaded a product | `lastAccessedAt` | user, product |
| `searches` | What buyers searched for; deleted after 90 days | keyword, category slug | user |
| `adminGuards` | One document that puts admin changes in sequence | `changedAt` | |

**Managed by Better Auth**

| Collection | Purpose | Use in this API |
| --- | --- | --- |
| `user` | Accounts | Reads role and blocked status; writes role, `banned`, name, photo, phone and bio |
| `session` | Sessions | Deletes a user's sessions when the account is blocked |
| `account`, `verification`, `jwks` | Sign-in methods, verification values, signing keys | Not used directly |

```mermaid
erDiagram
  USER ||--o| SELLER_APPLICATION : "submits"
  USER ||--o{ PRODUCT : "sells"
  CATEGORY ||--o{ PRODUCT : "groups"
  USER ||--o{ CART : "saves"
  PRODUCT ||--o{ CART : "is saved in"
  USER ||--o{ ORDER : "places"
  ORDER ||--|| PAYMENT : "is paid by"
  ORDER ||--|{ ORDER_ITEM : "embeds"
  PRODUCT ||--o{ ORDER_ITEM : "is copied into"
  USER ||--o{ REVIEW : "writes"
  PRODUCT ||--o{ REVIEW : "receives"
  USER ||--o{ DOWNLOAD : "makes"
  PRODUCT ||--o{ DOWNLOAD : "is opened by"
  USER ||--o{ SEARCH : "runs"
```

These are logical relationships. MongoDB does not enforce them as foreign keys; the services and unique indexes keep the data consistent.

**Embedded or referenced**

- **Order items are embedded copies.** They keep the name, price, commission and seller from the day of the purchase, so later product changes never rewrite history.
- **Everything that changes on its own is referenced:** products, users, categories and reviews.
- **Rating and sales totals are stored on the product**, so lists can sort by them without a join. They are updated in the same transaction as the review or payment that changes them.
- **Money is stored as whole paisa** (1 BDT = 100 paisa), which avoids decimal rounding errors.

<details>
<summary><strong>Example order document (illustrative data)</strong></summary>

```json
{
  "_id": "665f00000000000000000101",
  "buyerId": "665f00000000000000000001",
  "buyerName": "Example Buyer",
  "buyerEmail": "buyer@example.com",
  "items": [
    {
      "productId": "665f00000000000000000201",
      "sellerId": "665f00000000000000000002",
      "name": "Example UI Kit",
      "thumbnailUrl": "https://i.ibb.co/example/cover.webp",
      "fileType": "fig",
      "quantity": 1,
      "pricePaisa": 120000,
      "sellingPricePaisa": 100000,
      "commissionPaisa": 10000,
      "earningsPaisa": 90000
    }
  ],
  "subtotalPaisa": 120000,
  "discountPaisa": 20000,
  "totalPaisa": 100000,
  "currency": "BDT",
  "paymentStatus": "paid",
  "orderStatus": "completed",
  "reserved": true,
  "createdAt": "2026-12-01T09:00:00.000Z",
  "updatedAt": "2026-12-01T09:02:00.000Z",
  "paidAt": "2026-12-01T09:02:00.000Z"
}
```

</details>

## Indexing and Query Design

| Collection | Indexed fields | Type | Purpose |
| --- | --- | --- | --- |
| `products` | `storageKey` | Unique | One product per stored file |
| `products` | `status, createdAt` | Compound | Newest products and the review queue |
| `products` | `sellerId, createdAt` | Compound | A seller's own list |
| `products` | `status, totalSales` | Compound | Best-selling sort |
| `products` | `status, averageRating, totalSales, _id` | Compound | Featured products: best rated first, then sales |
| `categories` | `slug` | Unique | Category lookup from the URL |
| `cart` | `buyerId, productId` | Unique compound | A product is only once in a cart |
| `cart` | `productId` | Single | Remove a deleted product from all carts |
| `orders` | `buyerId, items.productId` | **Partial unique**, multikey | No second open or paid order for the same product |
| `orders` | `buyerId, createdAt` | Compound | Order history |
| `orders` | `buyerId, paymentStatus, paidAt` | Compound | Paid orders of one buyer |
| `orders` | `items.sellerId, paymentStatus, paidAt` | Compound, multikey | Seller sales and earnings |
| `orders` | `paymentStatus, paidAt` | Compound | Platform revenue by date |
| `orders` | `items.productId` | Multikey | "Has anyone ordered this product?" |
| `payments` | `transactionId` | Unique | Find a payment from a gateway callback |
| `payments` | `orderId` | Unique | One payment per order |
| `payments` | `gatewaySessionId` | Partial unique | One payment per gateway session, once it exists |
| `payments` | `status, createdAt` | Compound | Admin payment tabs |
| `reviews` | `buyerId, productId` | Unique compound | One review per buyer and product |
| `reviews` | `productId, status, createdAt` | Compound | Reviews on a product page |
| `reviews` | `status, createdAt` | Compound | Moderation list |
| `downloads` | `buyerId, productId` | Unique compound | One record per buyer and product |
| `searches` | `buyerId, createdAt` | Compound | A buyer's newest searches |
| `searches` | `createdAt` | TTL, 90 days | Old searches delete themselves |
| `sellerApplications` | `userId` | Unique | One application per user |
| `sellerApplications` | `status, createdAt` | Compound | Application queue |
| `user` | `createdAt` | Single | Newest users and registrations by month |

**The index that prevents double purchases.** Two quick clicks on *Pay*, or two open tabs, could both pass a check in code. This index cannot be passed twice:

```ts
await orderCollection.createIndex(
  { buyerId: 1, "items.productId": 1 },
  { unique: true, partialFilterExpression: { reserved: true } }
);
```

`reserved` is true while an order is pending, paid or in review. When a payment fails it becomes false, the order leaves the index, and the buyer can try again.

**Query design**

- Lists use a stable sort that ends with `_id`, so pages do not repeat or skip a record. They page with `skip` and `limit`.
- Projections leave out private fields such as `storageKey` inside the database.
- Related names are loaded with one query for the whole page, not one per row.
- Keyword search uses case-insensitive regular expressions. It finds parts of words and suits a small catalogue, but it cannot use these indexes efficiently.

**Where indexes are created.** `src/server.ts` creates all of them on every local start, together with the default categories and the admin guard document. The Netlify function loads only `src/app.ts`, so it creates **none** of them. Run the API once against a new production database before using it there. Better Auth's own collections are looked after by its MongoDB adapter in the website.

No benchmarks have been recorded, so this README makes no claims about speed.

## Aggregation Pipelines

| Used for | Source |
| --- | --- |
| Homepage: featured, trending this month, new, reviewed, top creators | [`home.service.ts`](src/modules/home/home.service.ts) |
| Public catalogue: filter, effective price, sort and count in one query | [`product.service.ts`](src/modules/product/product.service.ts) |
| Admin statistics: revenue, users by role, monthly charts, category distribution | [`dashboard.service.ts`](src/modules/dashboard/dashboard.service.ts) |
| Seller statistics: units, earnings, rating, best sellers | [`dashboard.service.ts`](src/modules/dashboard/dashboard.service.ts), [`seller.sales.ts`](src/modules/seller/seller.sales.ts) |
| Buyer library: owned, recently downloaded, not downloaded yet | [`dashboard.service.ts`](src/modules/dashboard/dashboard.service.ts) |
| Rating average and star distribution | [`review.service.ts`](src/modules/review/review.service.ts) |
| Personal recommendations | [`recommendation.service.ts`](src/modules/recommendation/recommendation.service.ts) |

Aggregation is used where many documents become a few numbers, or where a sort depends on a calculated value. Simple lookups, such as one order or a page of users, use `find`.

### Example 1: a seller's best sellers

An order can contain products from several sellers, so summing whole orders would be wrong. Simplified from `soldItems` and `findBestSellers`:

```js
[
  { $match: { "items.sellerId": sellerId, paymentStatus: "paid" } },
  { $unwind: "$items" },
  { $match: { "items.sellerId": sellerId } },
  {
    $group: {
      _id: "$items.productId",
      units: { $sum: "$items.quantity" },
      earningsPaisa: { $sum: "$items.earningsPaisa" },
    },
  },
  { $sort: { units: -1, earningsPaisa: -1, _id: 1 } },
  { $limit: 6 },
  { $lookup: { from: "products", localField: "_id", foreignField: "_id", as: "product" } },
]
```

| Stage | Why it is there |
| --- | --- |
| `$match` | Only paid orders with something from this seller. It comes first so that it can use the index |
| `$unwind` | One document per purchased item |
| `$match` | Removes the items of other sellers in the same order |
| `$group` | Adds up units and earnings per product |
| `$sort`, `$limit` | Keeps the top six **before** the join |
| `$lookup` | Adds the current name, picture and rating of only those six products |

### Example 2: products and total in one query

The price filter and price sort must use what the buyer really pays, which is the discount price when there is one. Simplified from `findPublicProducts`:

```js
[
  { $match: { status: "approved", categoryId } },
  { $addFields: { effectivePricePaisa: effectivePrice } },
  { $match: { effectivePricePaisa: { $lte: 150000 } } },
  {
    $facet: {
      products: [
        { $sort: { effectivePricePaisa: 1, _id: 1 } },
        { $skip: 0 },
        { $limit: 9 },
        { $project: publicFields },
      ],
      total: [{ $count: "count" }],
    },
  },
]
```

`$addFields` calculates the effective price, the second `$match` filters by it, and `$facet` returns one page and the total count from the same filtered set.

## API Reference

| Environment | Base URL |
| --- | --- |
| Local | `http://localhost:5000/api/v1` |
| Deployed | `https://pixelmart-server.netlify.app/api/v1` |

**Conventions**

- Requests and responses are JSON, except downloads and the root address. The default body limit of Express, 100 KB, applies.
- Errors have a `message`. The two AI routes also send `success: false`.
- Prices in responses and request bodies are paisa. The price filters in the query string are BDT.
- "Signed in" means any role with a valid token. "Optional" means that guests are welcome.
- Any protected route can answer `401`, or `403` for a wrong role or a blocked account.

<details>
<summary><strong>Health, home, categories, sellers and recommendations</strong></summary>

| Method | Endpoint | Auth | Role | Description |
| --- | --- | --- | --- | --- |
| GET | `/` (outside the base path) | No | Any | Text: `PixelMart API is running` |
| GET | `/home` | No | Any | The five homepage sections |
| GET | `/categories` | No | Any | Active categories in display order |
| GET | `/recommendations` | Optional | Any | Up to 12 products, personal for buyers with activity |
| GET | `/sellers/:id` | No | Any | Public profile of an active seller |
| POST | `/seller-applications` | Yes | Buyer | Apply to become a seller |
| GET | `/seller-applications/me` | Yes | Signed in | Own application, or `null` |
| GET | `/seller/sales` | Yes | Seller | Sales table, totals, daily chart, top products |
| GET | `/seller/earnings` | Yes | Seller | Monthly statements with commission |

</details>

<details>
<summary><strong>Products</strong></summary>

| Method | Endpoint | Auth | Role | Description |
| --- | --- | --- | --- | --- |
| GET | `/products` | No | Any | Search and filter approved products |
| GET | `/products/:id` | No | Any | One approved product |
| GET | `/products/mine` | Yes | Seller | Own products, status counts and rejected products |
| POST | `/products/upload-url` | Yes | Seller | One-time permission to upload a product file |
| POST | `/products` | Yes | Seller | Submit a product for approval |
| PATCH | `/products/:id` | Yes | Seller, owner | Edit; the product becomes pending again |
| PATCH | `/products/:id/archive` | Yes | Seller, owner | Hide from the marketplace |
| PATCH | `/products/:id/unarchive` | Yes | Seller, owner | Restore; goes to review if an admin archived it |
| DELETE | `/products/:id` | Yes | Seller, owner | Delete a product that has no orders |

**`GET /products/:id`** answers `200` with `{ "product": … }`, or `404`. Private fields are never included.

**`POST /products`** takes this body (illustrative):

```json
{
  "categoryId": "665f00000000000000000301",
  "name": "Example UI Kit",
  "shortDescription": "Forty clean screens for a finance app.",
  "fullDescription": "At least 100 characters that describe what is included in the product, how the files are organised and who it is for.",
  "thumbnailUrl": "https://i.ibb.co/example/cover.webp",
  "previewImages": ["https://i.ibb.co/example/preview-1.webp"],
  "tags": ["figma", "finance"],
  "pricePaisa": 120000,
  "discountPricePaisa": 100000,
  "storageKey": "<storageKey from /products/upload-url>",
  "fileName": "example-ui-kit.fig"
}
```

`201`:

```json
{
  "message": "Product submitted for admin approval.",
  "productId": "665f00000000000000000201"
}
```

Errors: `400` invalid field, `409` file already used, `422` inactive category, missing upload or wrong file contents, `502` storage unavailable.

</details>

<details>
<summary><strong>Cart</strong></summary>

| Method | Endpoint | Auth | Role | Description |
| --- | --- | --- | --- | --- |
| GET | `/cart` | Yes | Buyer | Products with current prices and an `available` flag |
| GET | `/cart/ids` | Yes | Buyer | Only the product ids |
| POST | `/cart` | Yes | Buyer | Add `{ "productId": "…" }`, up to 20 products |
| DELETE | `/cart/:productId` | Yes | Buyer | Remove a product |

Adding runs the same checks as checkout, so a product that cannot be bought cannot be added.

</details>

<details>
<summary><strong>Payments, orders and downloads</strong></summary>

| Method | Endpoint | Auth | Role | Description |
| --- | --- | --- | --- | --- |
| POST | `/payments/quote` | Yes | Buyer | Check products and calculate totals; saves nothing |
| POST | `/payments/init` | Yes | Buyer | Create a pending order and open a gateway page |
| POST | `/payments/status` | Yes | Buyer, owner | Verified status of one payment |
| POST | `/payments/stripe/cancel` | Yes | Buyer, owner | Close an open Stripe page |
| POST | `/payments/stripe/webhook` | Stripe signature | Stripe | Payment events, raw body |
| POST | `/payments/sslcommerz/success` | No | SSLCommerz | Buyer returns after paying |
| POST | `/payments/sslcommerz/fail` | No | SSLCommerz | Buyer returns after a failure |
| POST | `/payments/sslcommerz/cancel` | No | SSLCommerz | Buyer returns after cancelling |
| POST | `/payments/sslcommerz/ipn` | No | SSLCommerz | Server-to-server notification |
| GET | `/orders/my` | Yes | Buyer | Own orders, filters and statistics |
| GET | `/orders/my/:id` | Yes | Buyer, owner | One order with its transaction |
| GET | `/orders/ownership/:productId` | Yes | Buyer | Whether and when the buyer bought a product |
| GET | `/downloads/:productId` | Yes | Buyer, owner | The purchased file as a stream |

The SSLCommerz routes need no token because their body is never trusted: each one asks SSLCommerz for the real result.

**`POST /payments/quote`** with `{ "productIds": ["665f00000000000000000201"] }` answers `200`:

```json
{
  "items": [
    {
      "productId": "665f00000000000000000201",
      "name": "Example UI Kit",
      "thumbnailUrl": "https://i.ibb.co/example/cover.webp",
      "fileType": "fig",
      "pricePaisa": 120000,
      "sellingPricePaisa": 100000
    }
  ],
  "subtotalPaisa": 120000,
  "discountPaisa": 20000,
  "totalPaisa": 100000
}
```

**`POST /payments/init`** body:

```json
{
  "productIds": ["665f00000000000000000201"],
  "gateway": "sslcommerz",
  "expectedPaisa": 100000,
  "phone": "01700000000",
  "address": "Example Road 1",
  "city": "Dhaka",
  "postcode": "1200"
}
```

The contact fields are needed for SSLCommerz only. `200`:

```json
{
  "transactionId": "PM665f00000000000000000401",
  "paymentUrl": "https://sandbox.sslcommerz.com/…"
}
```

`paymentUrl` is missing when the buyer already has an open payment for one of the products.

Errors of both routes: `400` invalid input, `403` own product, `404` product not available, `409` already owned, price changed or inactive seller, `422` invalid price, and for `init` also `502` gateway refused, `503` gateway not configured.

**`GET /downloads/:productId`** answers `200` with the file as an attachment. Errors: `400`, `404` not bought, `410` product removed, `502` storage unavailable.

</details>

<details>
<summary><strong>Reviews</strong></summary>

| Method | Endpoint | Auth | Role | Description |
| --- | --- | --- | --- | --- |
| GET | `/products/:id/reviews` | No | Any | Published reviews and rating summary |
| GET | `/products/:id/review-eligibility` | Yes | Buyer | May this buyer review it? Includes an own review |
| POST | `/reviews` | Yes | Buyer | Create a review for a purchased product |
| PATCH | `/reviews/:id` | Yes | Buyer, owner | Edit own review |
| DELETE | `/reviews/:id` | Yes | Buyer, owner | Delete own review |
| GET | `/buyer/reviews` | Yes | Buyer | Own reviews, published or removed |
| GET | `/buyer/reviews/eligible-products` | Yes | Buyer | Purchases that are still waiting for a review |
| GET | `/seller/reviews` | Yes | Seller | Reviews of own products |
| GET | `/admin/reviews` | Yes | Admin | All reviews with reviewer statistics |
| PATCH | `/admin/reviews/:id/remove` | Yes | Admin | Remove with `{ "moderationReason": "…" }` |

**`POST /reviews`** with `{ "productId": "…", "rating": 5, "comment": "Well organised files." }` answers `201` with `{ "reviewId": "…" }`. Errors: `400` invalid input, `403` not purchased or own product, `404` no such product, `409` already reviewed or not available.

</details>

<details>
<summary><strong>Users and dashboards</strong></summary>

| Method | Endpoint | Auth | Role | Description |
| --- | --- | --- | --- | --- |
| GET | `/users/me` | Yes | Signed in | Own profile |
| PATCH | `/users/me` | Yes | Signed in | Edit own profile; email, role and status are ignored |
| GET | `/dashboard/buyer` | Yes | Buyer | Library, spending, recent purchases |
| GET | `/dashboard/seller` | Yes | Seller | `?months=3\|6\|12&productId=` |
| GET | `/dashboard/admin` | Yes | Admin | `?months=3\|6\|12` |

</details>

<details>
<summary><strong>AI</strong></summary>

| Method | Endpoint | Auth | Role | Description |
| --- | --- | --- | --- | --- |
| POST | `/ai/recommend` | Optional | Any | Find products from a description |
| POST | `/ai/chat` | Optional | Any | Ask one question about PixelMart |

Both take `{ "message": "…" }` with 2 to 300 characters. `/ai/recommend` answers (illustrative):

```json
{
  "success": true,
  "answer": "These two kits fit a finance app and your budget.",
  "products": [
    {
      "id": "665f00000000000000000201",
      "name": "Example UI Kit",
      "thumbnailUrl": "https://i.ibb.co/example/cover.webp",
      "category": { "name": "UI Kits", "slug": "ui-kits" },
      "seller": { "name": "Example Studio", "image": null },
      "pricePaisa": 120000,
      "discountPricePaisa": 100000,
      "fileType": "fig",
      "totalSales": 12,
      "averageRating": 4.8,
      "totalReviews": 5,
      "createdAt": "2026-11-20T08:00:00.000Z",
      "reason": "Includes ready-made transfer and card screens."
    }
  ]
}
```

`reason` is empty when the fallback search answered. `/ai/chat` answers `{ "success": true, "answer": "…" }`. Errors: `400` invalid message or personal data in it, `429` too many requests, `502` or `503` AI unavailable.

</details>

<details>
<summary><strong>Admin</strong></summary>

| Method | Endpoint | Auth | Role | Description |
| --- | --- | --- | --- | --- |
| GET | `/admin/users` | Yes | Admin | Search and filter users |
| PATCH | `/admin/users/:id/role` | Yes | Admin | `{ "role": "buyer" }`, `seller` or `admin` |
| PATCH | `/admin/users/:id/status` | Yes | Admin | `{ "banned": true }` or `false` |
| GET | `/admin/sellers` | Yes | Admin | Seller applications by status |
| PATCH | `/admin/sellers/:id/status` | Yes | Admin | Approve, or reject with `rejectionReason` |
| GET | `/admin/products` | Yes | Admin | All products with filters |
| GET | `/admin/products/:id` | Yes | Admin | One product, any status |
| PATCH | `/admin/products/:id/status` | Yes | Admin | Approve, or reject or archive with a reason |
| DELETE | `/admin/products/:id` | Yes | Admin | Delete a rejected or archived product that nobody bought |
| GET | `/admin/orders` | Yes | Admin | All orders |
| GET | `/admin/orders/:id` | Yes | Admin | One order with sellers and payment |
| GET | `/admin/payments` | Yes | Admin | All payments |
| GET | `/admin/payments/:id` | Yes | Admin | One payment with its validation details |

Changes answer `400` for invalid input, `404` when nothing is found, and `409` for a conflict such as an application that was already reviewed or the last active admin.

</details>

<details>
<summary><strong>cURL examples</strong></summary>

In PowerShell use `curl.exe`, and put each command on one line without the `\`.

```bash
# Public: the cheapest UI kits under 1,500 BDT
curl "http://localhost:5000/api/v1/products?category=ui-kits&maxPrice=1500&sort=price-asc"

# Protected: the signed-in user's profile
curl http://localhost:5000/api/v1/users/me \
  -H "Authorization: Bearer <access_token>"

# Buyer: add a product to the cart
curl -X POST http://localhost:5000/api/v1/cart \
  -H "Authorization: Bearer <access_token>" \
  -H "Content-Type: application/json" \
  -d '{"productId":"<productId>"}'
```

To get a token for local testing, sign in on the website and open `http://localhost:3000/api/auth/token` in the same browser. It returns a JWT for your own session that is valid for 15 minutes. Treat it like a password.

</details>

## Search, Filtering, Sorting and Pagination

`GET /products` is public and always limited to approved products. Every parameter is optional.

| Parameter | Type | Default | Description | Example |
| --- | --- | --- | --- | --- |
| `search` | Text, first 100 characters | | Looks in the name, descriptions, tags and seller name | `dashboard` |
| `category` | Slug | | One active category | `ui-kits` |
| `seller` | User id | | Products of one seller | `665f…0002` |
| `minPrice` | Number, BDT | | Lowest effective price, 0 to 100,000 | `200` |
| `maxPrice` | Number, BDT | | Highest effective price, 0 to 100,000 | `1500` |
| `rating` | Number, 0 to 5 | | Lowest average rating | `4` |
| `fileType` | `zip`, `pdf`, `fig`, `psd`, `pptx` | | File format | `fig` |
| `sort` | `newest`, `price-asc`, `price-desc`, `best-selling`, `top-rated` | `newest` | Order of the results | `top-rated` |
| `page` | Whole number from 1 | `1` | Page number | `2` |
| `limit` | 1 to 48 | `9` | Products per page | `12` |

```http
GET /api/v1/products?search=dashboard&category=ui-kits&minPrice=200&maxPrice=1500&rating=4&fileType=fig&sort=top-rated&page=1&limit=9
```

```json
{
  "products": [],
  "total": 0,
  "page": 1,
  "limit": 9,
  "totalPages": 1
}
```

- **Filters combine with AND.** Within `search`, any matching field is enough.
- **The order of work is filter, calculate the effective price, filter by price, sort, page.** The total counts all matches, not only the page.
- **Invalid values answer `400` with a clear message.** An unknown category gives an empty list.

The account lists (`/orders/my`, `/seller/sales`, `/admin/*` and others) use a `pagination` object with the same four numbers. There an unknown filter value is ignored, `limit` is capped at 50, and dates are `YYYY-MM-DD` in Bangladesh time.

## Payment Architecture

Both gateways share one rule: **only the gateway's own answer to a request from this server can mark a payment as paid.** A redirect, a callback body or a value from the browser never can.

### Shared steps

1. **Quote.** The API loads the products and checks that they are approved, that every seller is active, and that the buyer neither owns nor sells them. It calculates subtotal, discount and total from the database.
2. **Start.** The quote is calculated again. If the total differs from the one that the buyer saw, the answer is `409`.
3. **Save first.** A pending order and payment are written in one transaction, before the gateway is contacted. The partial unique index refuses a second open order for the same product.
4. **Redirect.** The buyer pays on the gateway's own page.
5. **Verify.** A webhook, IPN, callback or status request makes the API ask the gateway for the real payment. It compares the transaction, amount and currency.
6. **Complete.** In one transaction the payment and the order change, the products' sales totals increase, and the bought products leave the cart.

| Payment status | Order status | Meaning |
| --- | --- | --- |
| `pending` | `pending` | Waiting for the gateway |
| `paid` | `completed` | Verified; files are unlocked |
| `failed` | `failed` | The products are free for a new attempt |
| `cancelled`, `expired` | `cancelled` | The products are free for a new attempt |
| `review` | `review` | Money may have arrived, but something does not match. A person has to look at it |

### Protection against duplicates

- **Repeated events are harmless.** The update only matches a payment that is still open, so a second webhook changes nothing and counts no extra sale.
- **Stripe sessions use an idempotency key**, the transaction id, so a repeated request cannot open two sessions.
- **A late payment is not lost.** If a closed attempt turns out to be paid, it is completed. If the buyer already has another order for the product, it goes to `review`.

### Stripe

```mermaid
sequenceDiagram
  autonumber
  actor B as Buyer
  participant A as Express API
  participant S as Stripe

  B->>A: POST /payments/init
  A->>A: Quote, save pending order and payment
  A->>S: Create a Checkout Session in BDT
  S-->>A: Session id and page URL
  A-->>B: Page URL
  B->>S: Pay on the Stripe page
  S->>A: Signed webhook
  A->>A: Verify the signature on the raw body
  A->>S: Retrieve the session
  A->>A: Compare ids, amount, currency and test mode
  A->>A: Complete the order in one transaction
  A-->>S: 200
  B->>A: Status request from the result page
  A-->>B: Verified status
```

- **Webhook:** `POST /api/v1/payments/stripe/webhook`
- **Handled events:** `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed` and `payment_intent.payment_failed`. A declined card only adds a note, because the buyer can try again on the same page.
- **Signature:** Stripe signs the exact bytes of the body. `constructEvent` checks them against `STRIPE_WEBHOOK_SECRET`; a wrong signature gives `400`.
- **Why `express.raw()` comes first:** `express.json()` would replace those bytes with a parsed object, and the signature could no longer be checked. The webhook is therefore registered in [`app.ts`](src/app.ts) before the JSON parser.
- **Failures are retried:** an unexpected error gives `500`, so Stripe sends the event again.

### SSLCommerz

```mermaid
sequenceDiagram
  autonumber
  actor B as Buyer
  participant A as Express API
  participant G as SSLCommerz sandbox

  B->>A: POST /payments/init with contact details
  A->>A: Quote, save pending order and payment
  A->>G: Create a session with callback and IPN addresses
  G-->>A: Session key and page URL
  A-->>B: Page URL
  B->>G: Pay on the SSLCommerz page
  par Browser
    G->>A: POST success, fail or cancel
  and Server to server
    G->>A: POST ipn
  end
  A->>G: Validation API
  A->>A: Compare transaction, amount, currency and risk
  A->>A: Complete the order in one transaction
  A-->>B: Redirect to the result page
```

There is no SDK: the API sends form requests with `fetch` to the sandbox.

| Endpoint | Called by | Purpose |
| --- | --- | --- |
| `POST /api/v1/payments/sslcommerz/success` | Buyer's browser | Verify, then redirect to the result page |
| `POST /api/v1/payments/sslcommerz/fail` | Buyer's browser | Same, with "failed" as a hint |
| `POST /api/v1/payments/sslcommerz/cancel` | Buyer's browser | Same, with "cancelled" as a hint |
| `POST /api/v1/payments/sslcommerz/ipn` | SSLCommerz server | Verify, even if the browser was closed |

The API checks `val_id` with the validation API, or looks the transaction up by its own id. A valid payment with a risk flag or a different amount goes to `review`.

**Why a browser redirect proves nothing:** anyone can open or post to a "success" address. The callback only tells the API *when* to ask; SSLCommerz's own API says *what* happened.

**Test mode only.** `STRIPE_SECRET_KEY` must start with `sk_test_`, `SSLCOMMERZ_STORE_IS_LIVE` must be the text `false`, and the SSLCommerz address in the code is the sandbox. Otherwise the gateway answers `503`.

## Seller Earnings and Commission

The platform keeps 10% of the price that was really paid. The amounts are calculated once, when the order is created, and saved on every order item.

| Example | Amount |
| --- | --- |
| Product sale | ৳1,000 |
| Platform commission, 10% | ৳100 |
| Seller earnings, 90% | ৳900 |

- **Gross sales** are the selling prices, after discounts.
- **Only verified payments count.** Pending, failed, cancelled and in-review orders are never included.
- **Orders with several sellers** are split by item. A seller sees only their own items, and never the order's total or another seller's products.
- **Rounding:** the commission is rounded to a whole paisa, and the seller gets the rest. The two parts always add up to the price.
- **Periods** follow Bangladesh time, so a payment just after midnight in Dhaka counts for the right day.

These figures are reports. PixelMart does not transfer money to sellers.

## File Storage and Secure Downloads

**Upload**

```mermaid
flowchart TD
  U1["Seller asks for an upload permission"] --> U2["API creates a private path and a one-time token"]
  U2 --> U3["Browser uploads directly to the private bucket"]
  U3 --> U4["Seller submits the product"]
  U4 --> U5{"Own path, real size and signature correct?"}
  U5 -->|"yes"| U6["Product saved as pending"]
  U5 -->|"no"| U7["Refused"]
```

**Download**

```mermaid
flowchart TD
  D1["Buyer asks for the file"] --> D2{"Paid order for this product?"}
  D2 -->|"no"| D3["404"]
  D2 -->|"yes"| D4["API creates a 60-second signed URL for itself"]
  D4 --> D5["API streams the file to the buyer"]
```

- **Upload permission.** The path is `products/<sellerId>/<uuid>.<type>`, chosen by the API. The token works for that path only and cannot overwrite a file.
- **Validation.** ZIP, PDF, FIG, PSD or PPTX, up to 50 MB. After the upload the API reads the real size and the first bytes from storage, so a renamed file is refused and deleted.
- **Metadata.** The product stores the path, file name, type and size. The path is never part of a response, except to the seller who is uploading.
- **Signed URLs stay on the server.** Express uses the URL itself and streams the file in small pieces. The buyer never receives a link that could be shared.
- **Download record.** One document per buyer and product keeps the time of the last download. It is not a full history.
- **Archived products** disappear from the marketplace, but earlier buyers can still download them. A product with orders cannot be deleted.
- **Edited products.** When a seller uploads a new file, it replaces the old one, also for earlier buyers.

Source: [`product.service.ts`](src/modules/product/product.service.ts), [`download.service.ts`](src/modules/download/download.service.ts)

## AI and Recommendations

| | Method | AI? |
| --- | --- | :---: |
| Product search from a description | Gemini chooses the search and explains the results; MongoDB finds the products | ✓ |
| Help Center | Gemini answers from a fixed list of facts | ✓ |
| Personal recommendations | Points for matching words, categories, file types and prices | |
| Guest recommendations | Best rated products | |

There is no custom-trained model.

### How the AI search works

1. The message is checked for length and for personal data such as emails, phone numbers, card numbers or passwords.
2. Gemini gets the message and **one** function that it may ask for: `searchProducts`.
3. The API validates the requested arguments like any other user input and runs the MongoDB search itself, at most three times.
4. Gemini gets short public summaries of the products found. It answers in a fixed JSON format that accepts only those product ids.
5. Names, prices and images in the response come from MongoDB. Gemini adds only the order and the reasons.

### Limits on the AI

- It has no database access and no other function, and it cannot change anything.
- It receives no user ids, names, emails, orders, file paths or purchase history. Preferences only influence the ranking inside MongoDB.
- Requests use `store: false`, which asks Google not to keep the conversation.
- Its instructions say to treat user messages and product texts as data. This reduces the risk of prompt injection, and the design limits what an attack could reach.

### When Gemini fails

1. The model in `GEMINI_AI_MODEL` gets 20 seconds.
2. If it fails, `GEMINI_FALLBACK_MODEL` gets the same request, when it is set.
3. If that fails too, product search uses a rule-based reader for keywords and budget. The Help Center answers with a clear error.

Each person can send 10 AI requests per minute, and one server instance accepts 60 in total. The counters are kept in memory. On top of that, the provider's own quota applies.

### Personal recommendations

For a buyer, the API reads the last 50 paid orders and 20 searches. It scores approved products that the buyer does not own: matching words from past searches, a familiar category, file type and price range. Equal scores are ordered by rating and sales. Only the keyword and category of a search are saved, never the sentence, and they are deleted after 90 days.

Source: [`ai.service.ts`](src/modules/ai/ai.service.ts), [`ai.tools.ts`](src/modules/ai/ai.tools.ts), [`recommendation.service.ts`](src/modules/recommendation/recommendation.service.ts)

## Security and Data Integrity

| Control | Implementation |
| --- | --- |
| Token verification | Signature, expiry, issuer and audience, with public keys only |
| Current user | Role and blocked status from MongoDB on every protected request |
| Authorization | A guard for one role on each route, and the owner's id inside the query |
| Input | Known fields only, with type, length and format checks; search text is escaped before it becomes a pattern |
| Prices | Never accepted from the client; a wrong total stops the payment |
| Payments | Confirmed with the gateway; signed Stripe webhook; no manual "paid" |
| Files | Private bucket, content check, purchase check, no public links |
| Duplicates | Unique indexes and transactions |
| Responses | No storage paths, gateway session ids or full gateway responses. Commission is shown only to the seller |
| Errors | Plain messages; no stack traces |
| CORS | One allowed browser origin |
| Secrets | Environment variables only; `.env` is ignored by Git |
| AI | One read-only function, personal-data check, request limit |

CORS restricts browsers and is not an access control; the token checks are. Only the AI routes have a request limit. The project has not had an independent security audit.

## Local Installation

### Prerequisites

- [Git](https://git-scm.com)
- [Node.js](https://nodejs.org) **22 or newer** with npm. Two dependencies need 22, and the deployment uses 24.
- **MongoDB with transactions:** a free [Atlas](https://www.mongodb.com/atlas) cluster, or a local server started as a replica set. A standalone server cannot run checkout, reviews or admin changes.

| Service | Needed to start the API? | Needed for |
| --- | --- | --- |
| MongoDB | **Yes** | Everything |
| Supabase | **Values must be set** | Product files |
| Google Gemini | **Values must be set**; placeholders are enough to start | AI answers. With placeholders, product search uses its fallback |
| The PixelMart website | No | Signing in and any protected route |
| Stripe, SSLCommerz | No | Payments; without them the gateway answers `503` |

### 1. Clone and install

```bash
mkdir PixelMart
cd PixelMart
git clone https://github.com/imamrakib354/PixelMart-Server.git api
git clone https://github.com/imamrakib354/PixelMart-Client.git web
cd api
npm ci
```

### 2. Create the environment file

macOS or Linux:

```bash
cp .env.example .env
```

Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Fill in the values described under [Environment Variables](#environment-variables).

### 3. Start the API

```bash
npm run dev
```

The first start connects to `PixelMart_DB`, creates the collections' indexes, and adds the eight categories when there are none. Expected output:

```text
MongoDB connected successfully!
PixelMart API listening on http://localhost:5000
```

Then open <http://localhost:5000> (`PixelMart API is running`) and <http://localhost:5000/api/v1/categories> (eight categories).

### 4. Start the website

Protected routes need tokens from the website. In a second terminal:

```bash
cd PixelMart/web
npm ci
npm run dev
```

Its environment, including Google sign-in, is described in the [frontend README](https://github.com/imamrakib354/PixelMart-Client#readme).

### 5. Create the first admin and seller

There is no seed command for users or products.

1. Register at `http://localhost:3000/register`.
2. Set the first admin directly in your own database, with Atlas, Compass or `mongosh`:

   ```js
   use PixelMart_DB
   db.user.updateOne({ email: "you@example.com" }, { $set: { role: "admin" } })
   ```

3. Register a second account, apply at `/become-a-seller`, and approve it as the admin.
4. Add a product as the seller and approve it as the admin.

After the first one, admins can be added in the dashboard. Never commit account details.

<details>
<summary><strong>Setting up the external services</strong></summary>

- **MongoDB Atlas:** create a cluster and a database user, allow your IP address under *Network Access*, and copy the connection string from *Connect → Drivers*.
- **Supabase:** create a project and a **private** bucket named `pixelmart-products`. If you limit file types there, allow the content types of all five formats. Use the project URL and a **secret** key.
- **Stripe:** turn on test mode and copy the secret key that starts with `sk_test_`.
- **SSLCommerz:** register a [sandbox store](https://developer.sslcommerz.com/registration/) and use its store id and password.
- **Gemini:** create a key in [Google AI Studio](https://aistudio.google.com). The code expects a Gemini 3 or newer text model that supports function calling with structured output.
- **Google sign-in:** is configured in the website, not here.

</details>

## Environment Variables

| Variable | Required | Purpose | Safe example |
| --- | --- | --- | --- |
| `MONGODB_URI` | To start | Connection string; the database name is set in the code | `mongodb+srv://<user>:<password>@<cluster>.mongodb.net/` |
| `BETTER_AUTH_URL` | In production | Website origin: CORS, JWKS address, issuer and audience (default `http://localhost:3000`) | `http://localhost:3000` |
| `PORT` | No | Local port (default 5000) | `5000` |
| `SUPABASE_URL` | To start | Supabase project address | `https://<project-ref>.supabase.co` |
| `SUPABASE_SECRET_KEY` | To start | Server key for the private bucket | `<secret-key>` |
| `SUPABASE_BUCKET_NAME` | No | Bucket name (default `pixelmart-products`; the website uses this name too) | `pixelmart-products` |
| `STRIPE_SECRET_KEY` | For Stripe | Test key; must start with `sk_test_` | `sk_test_replace_me` |
| `STRIPE_WEBHOOK_SECRET` | For the webhook | Checks the signature of events | `whsec_replace_me` |
| `SSLCOMMERZ_STORE_ID` | For SSLCommerz | Sandbox store id | `<sandbox-store-id>` |
| `SSLCOMMERZ_STORE_PASSWORD` | For SSLCommerz | Sandbox store password | `<sandbox-store-password>` |
| `SSLCOMMERZ_STORE_IS_LIVE` | For SSLCommerz | Must be the text `false` | `false` |
| `CLIENT_HOST_URL` | In production | Website origin for the return after payment (default `http://localhost:3000`) | `http://localhost:3000` |
| `SERVER_HOST_URL` | In production | This API's public origin, for the SSLCommerz callbacks (default `http://localhost:5000`) | `http://localhost:5000` |
| `GEMINI_API_KEY` | To start | Gemini key | `<gemini-api-key>` |
| `GEMINI_AI_MODEL` | To start | Main model id | `<gemini-model-id>` |
| `GEMINI_FALLBACK_MODEL` | No | Second model, used when the first one fails | `<gemini-model-id>` |

```dotenv
MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/
BETTER_AUTH_URL=http://localhost:3000
PORT=5000

SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_SECRET_KEY=<secret-key>
SUPABASE_BUCKET_NAME=pixelmart-products

STRIPE_SECRET_KEY=sk_test_replace_me
STRIPE_WEBHOOK_SECRET=whsec_replace_me
SSLCOMMERZ_STORE_ID=<sandbox-store-id>
SSLCOMMERZ_STORE_PASSWORD=<sandbox-store-password>
SSLCOMMERZ_STORE_IS_LIVE=false

CLIENT_HOST_URL=http://localhost:3000
SERVER_HOST_URL=http://localhost:5000

GEMINI_API_KEY=<gemini-api-key>
GEMINI_AI_MODEL=<gemini-model-id>
GEMINI_FALLBACK_MODEL=<gemini-model-id>
```

**Which address is which**

| Variable | Points to | Local | Deployed |
| --- | --- | --- | --- |
| `BETTER_AUTH_URL` | Website, where Better Auth runs | `http://localhost:3000` | Public website address |
| `CLIENT_HOST_URL` | Website, where buyers return | `http://localhost:3000` | Public website address |
| `SERVER_HOST_URL` | This API, as the internet sees it | Localhost, or a tunnel for IPN tests | Public API address |

The SSLCommerz addresses are built as `<SERVER_HOST_URL>/api/v1/payments/sslcommerz/<success|fail|cancel|ipn>`. Restart the server after every change.

## Local Payment Testing

Payments can be completed on localhost without any tunnel, because the result page asks the gateway for the status. Webhooks and IPN messages come from the internet, so they need one of the tools below.

### Stripe webhook with the Stripe CLI

```bash
stripe login
stripe listen --events checkout.session.completed,checkout.session.expired,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed,payment_intent.payment_failed --forward-to localhost:5000/api/v1/payments/stripe/webhook
```

The command prints a signing secret that starts with `whsec_`. Put it in the local `STRIPE_WEBHOOK_SECRET` and restart the API. This secret is different from the one of an endpoint in the Stripe Dashboard. See the [Stripe webhook guide](https://docs.stripe.com/webhooks).

### SSLCommerz IPN with a Cloudflare Tunnel

```bash
cloudflared tunnel --url http://localhost:5000
```

1. Copy the printed `https://….trycloudflare.com` address to the local `SERVER_HOST_URL`, without a slash at the end.
2. Restart the API and start a **new** payment. The callback addresses are sent when a payment starts.
3. Pay on the sandbox page. The API logs `SSLCommerz IPN handled`.

A quick tunnel gets a new address each time it starts, so repeat step 1 after a restart. While it runs, anyone with the address can reach your local API. See [Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/).

The tunnel also works for Stripe: add `<tunnel>/api/v1/payments/stripe/webhook` as an endpoint in test mode, with the five events listed above.

### Keep local and deployed settings apart

- Create a **second** Stripe endpoint for local tests. Do not edit the deployed one, because each endpoint has its own secret.
- Change `SERVER_HOST_URL` only in the local `.env`. SSLCommerz gets the callback addresses with every payment, so the deployed site is not affected.

Use only the test cards from the [Stripe](https://docs.stripe.com/testing) and [SSLCommerz](https://developer.sslcommerz.com) documentation.

## Deployment

The API runs on [Netlify](https://www.netlify.com) as a single function, and each push to `main` deploys it.

| Part | File |
| --- | --- |
| Build settings: `npm run typecheck`, Node.js 24, functions folder | [`netlify.toml`](netlify.toml) |
| Function for every path (`/*`) | [`netlify/functions/api.mts`](netlify/functions/api.mts) |

The function starts the same Express app on a local port inside the function and passes each request on. The body is passed byte for byte, so the Stripe signature stays valid. Netlify bundles the TypeScript itself, so `npm run build` is not part of this deployment.

**Steps**

1. **Prepare the database.** Run the API once locally with the production `MONGODB_URI` to create the indexes, categories and admin guard.
2. **Import this repository** in Netlify. The settings are read from `netlify.toml`.
3. **Add the environment variables.** `BETTER_AUTH_URL` and `CLIENT_HOST_URL` are the public website address, `SERVER_HOST_URL` is the public API address. `PORT` is not needed.
4. **Allow the connection in Atlas.** Netlify functions have no fixed address, so *Network Access* must allow access from anywhere. Use a strong database password.
5. **Add the Stripe webhook** in test mode: `<api>/api/v1/payments/stripe/webhook` with the five events, and copy its secret to `STRIPE_WEBHOOK_SECRET`.
6. **Deploy, then deploy the website** with this API's address in its `API_BASE_URL`.
7. **Check** the root address, `/api/v1/categories`, a sign-in on the website and one test payment.

| | Local | Netlify |
| --- | --- | --- |
| Entry point | `src/server.ts` | `netlify/functions/api.mts` |
| Indexes, categories and admin guard | Created at start | Not created |
| MongoDB connection | Opened at start | Opened by the first query, then reused by the same instance |
| AI request counter | One counter | One counter per function instance |
| Long responses | No limit | Limited by Netlify's time and response size limits |

## Errors and Troubleshooting

```json
{ "message": "You already own this product." }
```

| Status | Used for |
| --- | --- |
| 400 | Invalid input, broken JSON, wrong webhook signature |
| 401 | Missing, invalid or expired token |
| 403 | Wrong role, blocked account, or an action on an own product |
| 404 | Not found, or not yours |
| 409 | Conflict: duplicate, wrong state, changed price, last admin |
| 410 | The purchased product no longer exists |
| 413 | Request body too large |
| 422 | Valid format, but not acceptable, such as a file with the wrong contents |
| 429 | AI limit reached |
| 500 | Unexpected error; details are only in the server log |
| 502, 503 | A gateway, storage or the AI failed, or is not configured |

| Problem | Solution |
| --- | --- |
| `MONGODB_URI is required`, or a similar message at start | The variable is missing in `.env`. MongoDB, Supabase and Gemini values are needed to start |
| Connection timeout to MongoDB | Check the user and password, and allow your address in Atlas *Network Access* |
| "Transaction numbers are only allowed on a replica set" | The local MongoDB is standalone. Use Atlas or a replica set |
| Every token gives `401 Invalid or expired token` | `BETTER_AUTH_URL` must be the same origin as in the website, with the same `http` or `https`. The token may also be older than 15 minutes |
| Same error although the addresses match | Open `<BETTER_AUTH_URL>/api/auth/jwks`. If it does not return keys, the website or its database connection is the problem |
| `403 Your account has been blocked` | An admin has to unblock the account |
| `403 Forbidden` | The role does not fit. Roles are exclusive, so admins cannot use buyer routes |
| CORS error | The page's origin is not `BETTER_AUTH_URL` |
| `E11000 duplicate key` at start | The database holds duplicates that a unique index forbids. Remove them, then start again |
| Stripe webhook gives `400` | The secret belongs to another endpoint, or the CLI secret was not copied |
| "Stripe test payments are not configured" | The key is missing or does not start with `sk_test_` |
| SSLCommerz payment stays pending | IPN cannot reach localhost. Use **Check again** on the result page, or a tunnel |
| Payment in `review` | The amount, ids or risk level did not match. Compare it with the gateway's dashboard |
| `502` for uploads or downloads | Check the Supabase URL, secret key and bucket name |
| `429` from the AI routes | Wait a minute. If the message mentions the assistant's limit, the Gemini quota is used up; set `GEMINI_FALLBACK_MODEL` |
| Every deployed address gives `502` | A variable that is needed to start is missing. See the function log in Netlify |
| A changed variable has no effect | Restart locally, or deploy again |

## Scripts and Testing

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start with reload through `tsx` |
| `npm run typecheck` | Strict TypeScript check |
| `npm run build` | Compile `src/` to `dist/` |
| `npm run start` | Run the compiled server |

**There is no automated test suite.** `npm test` is npm's default placeholder and always fails. `npm run typecheck` passes.

<details>
<summary><strong>Manual verification checklist</strong></summary>

- [ ] **Availability:** the root address and `/categories` answer
- [ ] **Authentication:** `/users/me` gives `401` without a token and with a changed token, and `200` with a valid one
- [ ] **Roles:** a buyer gets `403` from `/admin/users` and `/products/mine`
- [ ] **Discovery:** filters, every sort and page 2 of `/products` give correct results; pending products never appear
- [ ] **Ownership:** a seller gets `404` when editing another seller's product
- [ ] **Checkout:** a wrong `expectedPaisa` gives `409`
- [ ] **Payment:** a successful, a failed and a cancelled test payment end in the right status with both gateways
- [ ] **Duplicates:** resending a Stripe event does not count a second sale
- [ ] **Downloads:** a buyer gets the file, another buyer gets `404`
- [ ] **Reviews:** only a paying buyer can write one, and the product's average changes
- [ ] **Admin:** rejecting needs a reason, and the last active admin cannot be blocked

</details>

## Engineering Decisions

| Decision | Reason | Trade-off |
| --- | --- | --- |
| Separate API and website | Business rules live in one place, with separate deployments | Two services to run, and tokens between them |
| Modules by feature | A change stays in one folder | Shared logic needs care when modules use each other |
| MongoDB native driver | Direct control of pipelines, transactions and partial indexes | Types and validation are written by hand |
| JWT with JWKS | No shared secret; the API cannot create tokens | Verification depends on the website being reachable when keys are not cached |
| Role from the database | Role changes and blocking apply at once | One extra read per protected request |
| Aggregation in the database | Large sets are reduced where the data is | Longer queries that need explaining |
| Prices calculated twice | The client cannot influence the amount | An extra query at payment start |
| Order saved before the payment | A paid session always has an order | Unfinished attempts must expire |
| Webhook, IPN **and** status checks | Any one of them can complete the order | Completion has to be idempotent |
| Files streamed by the API | No link that could be shared | Files pass through the server, and hosting limits apply |
| AI selects, the database answers | No invented products or prices, and a fallback is possible | Two model calls for one search |

## Known Limitations

- **Test payments only.** Live credentials are refused.
- **No payouts and no refunds.** Earnings are calculated, not transferred.
- **No automated tests.**
- **One request limit.** Only the AI routes are limited, with counters in memory that restart with each instance.
- **Large downloads on Netlify.** Sellers can upload up to 50 MB, but Netlify limits the size of a function's response (20 MB for streamed responses at the time of writing). Larger files download locally, not from the deployed API.
- **Roles are exclusive.** A buyer who becomes a seller loses access to buyer routes, including earlier downloads.
- **One seller application per account.** A rejected applicant cannot apply again.
- **Keyword search** uses regular expressions, not a text index.
- **External services.** Payments, files and AI depend on third parties and their quotas.

## Author

**Imam Hossain**, full-stack developer

[GitHub](https://github.com/imamrakib354) · [LinkedIn](https://www.linkedin.com/in/imam-hossain-rakib/) · [Portfolio](https://imamhossainportfolio.vercel.app/) · [rakibimam50@gmail.com](mailto:rakibimam50@gmail.com)
