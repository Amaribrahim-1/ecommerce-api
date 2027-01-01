# Decisions

## Decided by the learner
- **Stack:** Node.js, Express 5, MongoDB + Mongoose, Zod, JavaScript (no TypeScript for now).
- **Versions:** latest stable of every package unless there is a known problem.
- **Email:** Resend (instead of Nodemailer).
- **API testing and docs:** Postman for now. Swagger/OpenAPI was added after the MVP (see "API documentation"); automated tests are still deferred.
- **Scope:** MVP is what the learner has studied plus what is easy to pick up. Webhooks, payments, file upload, testing, and Swagger are deferred (Swagger was added after the MVP).
- **AI tooling:** Claude Code on a Claude Pro plan (instead of Cursor).
- **AI role:** mentor, not code writer. Code is written only on explicit request.
- **Docs rule:** the mentor checks the latest official docs (Context7 MCP first) before writing or reviewing code, and may search the web for how people apply things when opinions differ.

- **Module system:** ESM.
- **MongoDB hosting:** MongoDB Atlas (replica set, so transactions are available).

## Confirmed in the Understand step (2026-11-22)
- Cash on Delivery only. The Order has `paymentMethod` and `paymentStatus` fields (default status for COD is pending) so a gateway can be added later without redesigning the Order.
- Product `images` is an array of URL strings until file upload is learned.
- Stock is deducted atomically when the order is created. No `StockReservation` with expiry and no scheduled job while there is no online payment.
- Guest carts are deferred (logged-in carts only). Tax is not implemented. Basic returns are a stretch item in the last phase. Docker is out.

### Order flow
- An order is created as `pending`. An order operator or admin moves it `pending -> accepted -> packing -> shipped -> delivered`. Any other transition is rejected.
- A customer may cancel their own order only while it is `pending` or `accepted`. Staff may cancel until before `shipped`. After `shipped` there is no cancellation (returns instead).
- Cancellation restores the stock and the coupon usage in the same transaction.
- COD `paymentStatus` becomes `paid` at `delivered`, set by an order operator or admin. Refined in P1-T09: it is a separate "mark paid" action, allowed only once the order is `delivered` (see "Order and payment state machines" below).

### Shipping
- Shipping zones by governorate: a `ShippingZone` holds a list of governorates and a fee. Admin has CRUD on zones.
- No separate Shipment entity. Shipment fields and a `statusHistory` live inside the Order.

### Staff and roles
- Register always creates a customer. Admin creates staff accounts and changes roles.
- The first admin is created by a seed script that reads its credentials from the environment (through the config module).

### Audit log
- Built as a small task at the end of Phase 2. Every later task that changes prices, stock, coupons, or orders writes to it.

### Inventory
- Catalog managers have an inventory-adjustment endpoint that requires a reason. Every adjustment is written to the audit log.

### Coupons
- Rules: expiry, global usage limit, minimum subtotal, maximum cap for percent coupons. The discount applies to the subtotal only (not shipping).
- Usage is counted at order creation and released when the order is cancelled.
- Per-user usage limit: deferred.

### Quote and order
- No stored quote. Order creation recomputes everything from scratch using the same pricing service as the quote endpoint.
- The client may send an `expectedTotal`. The server rejects the order if the recomputed total differs. Refined in P5-T01: it is required.

### Concurrency check
- A script in `scripts/` fires concurrent requests (for example with `Promise.all`) to verify the "last unit" race. This is a manual verification aid, not an automated test suite.

### Task size
- One focused session is 1 to 1.5 hours. A task that does not fit in one session is split.

### Optional extras
- Written as an optional final phase, one task each: Brands, Subcategories, Reviews and ratings, Wishlist.

## Confirmed after task generation (2026-11-22)

### API conventions
- Base path `/api/v1`; staff-only routes under `/api/v1/admin/...`.
- Role names: `admin`, `catalog_manager`, `order_operator`, `customer`. "Staff" means the first three.
- Status codes: `400` invalid input; **`401` no token** (or an invalid/expired one); **`403` wrong role**; **`404` someone else's resource** (and real not-found), so the existence of another user's resource is never revealed; `409` conflict (duplicate, wrong state, not enough stock). Every protected task lists these cases explicitly in its acceptance criteria.
- Pagination convention is set in P2-T05 and used by every list endpoint.
- Customer order routes live under `/api/v1/users/me/orders` (including cancel and return requests).

### Permissions
- Admin only: coupons, shipping zones, sales reports, audit log, staff management.
- Admin and catalog manager: categories, products, variants, inventory adjustments, low-stock report.
- The catalog manager sets and changes variant prices; every price change writes an audit entry.
- Admin and order operator: order queue, status transitions, COD payment confirmation, staff cancellation, return requests.
- Customer only: delivery addresses (P2-T09), cart, checkout quote, placing orders, own orders, return requests, reviews, wishlist. Staff calling these get `403`.
- An admin cannot demote or deactivate themselves; at least one active admin always exists.

### Stock
- Stock changes only through inventory adjustments or orders (create and cancel). Variant endpoints reject `stock` in the body.
- New variants are created with stock `0`. The first stock comes from an inventory adjustment with reason `initial_stock`, which is a positive change allowed only when the variant has no previous adjustment. The seed script uses the same path.

### Design and task order
- Data design tasks come first: P1-T08 (ERD, closes variant modeling, address storage, role storage) and P1-T09 (order and payment state diagrams).
- P5-T01 places orders without stock deduction on purpose; P5-T02 adds the transaction. Overselling is possible only between those two tasks.
- Returns: a return window from config after `deliveredAt`; no automatic restock (staff use an inventory adjustment).
- Phase 8 (optional extras) starts only after Phase 6 is "Ready".
- Items marked "choose and document" in the task files are decided by the learner during `/plan-task` and recorded here.

### Configuration (P1-T03)
- Env loading: Node's built-in `--env-file-if-exists=.env` in the npm scripts, not `dotenv`. Reasons: no dependency, stable in Node 24, real env vars take precedence, a missing file is fine in production. Scripts outside npm scripts must pass the same flag.
- All config is read and validated in `src/config/index.js` (Zod) and exported as a frozen object. `process.env` is read nowhere else.

- `MONGODB_URI` is validated with `z.string().regex(...)` on the scheme (`mongodb://` or `mongodb+srv://`), not `z.url()`. Reason: `z.url()` uses the WHATWG URL parser, which rejects the multi-host "legacy" Atlas string. The driver validates the rest on connect.

### Database connection and process lifecycle (P1-T04)
- Startup order: `mongoose.connect()` first, then `app.listen()`. A failed connection logs only the error name and message (never the error object or the URI) and exits with code 1.
- Shutdown on `SIGINT`/`SIGTERM`: stop accepting requests (`server.close`), `mongoose.disconnect()`, exit 0. A 10 s timer forces exit 1 if something hangs. Repeated signals are ignored.
- `unhandledRejection` and `uncaughtException`: log, run the same graceful shutdown, exit 1 (process state is unknown, so do not continue). A process manager restarts it in production.
- `serverSelectionTimeoutMS` is left at the driver default (30 s): Atlas is a replica set, and the docs advise against lowering it for replica sets. A wrong password fails fast anyway (auth error).
- `/health` does not report the DB state for now (optional in the task).

### Response and error shape (P1-T05)
- **Success:** `{ "status": "success", "data": <payload or null> }`, sent only through `sendSuccess(res, statusCode, data, meta?)`. List endpoints add a sibling `meta` key for pagination (since P2-T05, see "Staff management and pagination"); every other response has no `meta` key at all.
- **Error:** `{ "status": "fail" | "error", "message": "..." }`. `fail` = client-side problem (4xx), `error` = server-side (5xx). The naming follows the JSend convention (community convention, not an Express rule).
- **Reserved extension:** an optional `details` array on the error shape for field-level validation errors (P1-T06). Since P4-T05 the checkout `409` also uses it, to list the cart lines that cannot be bought. It is absent for all other errors.
- **Development only:** a `stack` key is added when `NODE_ENV=development`. Never in production or test.
- **Operational vs unknown:** `AppError(message, statusCode)` marks an expected error (`isOperational = true`) and its message is client-safe. Any other error is a bug: logged with `console.error` (replaced by a real logger later) and answered with `500` and the generic message `Something went wrong`.
- **Translation** (in `globalErrorHandler`, in every environment): Mongoose `CastError` -> `400`; Mongoose `ValidationError` -> `400`; duplicate key (`code 11000`) -> `409`; malformed JSON from `express.json()` (`type: entity.parse.failed`) -> `400`. Unknown route -> `404` via `notFoundHandler`.
- **Middleware order in `app.js`:** `express.json()` -> routes -> `notFoundHandler` -> `globalErrorHandler` (last, 4 parameters, because Express recognises an error handler by its arity).
- **Deferred to their own tasks:** `413` body too large (P1-T07), Zod errors (P1-T06), JWT/auth errors (Phase 2).

### Request validation (P1-T06)
- **Tool:** `validation({ body, params, query })` in `src/common/middlewares/validation.js` takes an object of Zod schemas (each part optional) and returns a middleware. It runs `safeParse` on every part that has a schema and collects the issues of all parts before failing (it does not stop at the first one).
- **Failure:** `400` with message `Invalid request data.` and `details`: an array of `{ location, path, message }`. `location` is `body`, `params` or `query`; `path` is the Zod issue path joined with `.` (for example `address.city`), or the part name when the issue is on the whole part. `details` is carried by `AppError(message, statusCode, details)` and written by `sendError`. Zod issue messages are client-safe, so they are sent as they are.
- **Success:** parsed values (coerced, defaults applied) are stored on `req.validated.body`, `req.validated.params` and `req.validated.query`. The originals are never overwritten, because `req.query` is a read-only getter in Express 5. Handlers read from `req.validated`.
- **Missing body:** `req.body` is `undefined` in Express 5 when nothing was parsed, so it is treated as `{}`. The client gets "required" errors for the fields instead of a confusing type error.
- **Unknown keys:** **strip** (Zod's default for `z.object`), so extra keys are silently dropped. A schema that needs to reject them can use `.strict()`. Reason: tolerant of harmless extra fields, and the handler only ever sees what the schema allows. Source: Zod v4 docs (`z.object` strips unrecognized keys by default).
- **ObjectId:** `objectIdSchema` and `idParamsSchema` in `src/common/validators/objectIdSchema.js` check 24 hex characters with a regex. Mongoose `isValidObjectId` was not used because it also accepts any 12-character string. A bad `:id` is a `400` from validation, never a `CastError` `500`.
- **Not done here:** business rules (for example "email already registered") stay in services, not in schemas.

### Security and logging middleware (P1-T07)
- **Order in `app.js`:** `trust proxy` setting -> `morgan` (development only) -> `helmet()` -> `cors()` -> `express.json({ limit })` -> routes -> `notFoundHandler` -> `globalErrorHandler`. Reason: the logger sees every request, security headers are on every response (including errors and 404s), CORS answers preflight (`OPTIONS`) before any body parsing, and the body is parsed only after those checks.
- **Helmet:** `helmet()` with defaults (v8). It sets the security headers and removes `X-Powered-By`. Source: Helmet docs (Context7).
- **CORS:** allow-list in `CORS_ORIGINS` (comma-separated, validated: `http(s)://host[:port]`, no trailing slash). Empty means no cross-origin browser access. `*` is rejected when `NODE_ENV=production` (the app refuses to start); in development it is mapped in `app.js` to the real wildcard, because inside an array the `cors` package treats `"*"` as a plain string and would silently allow nothing. Methods `GET, POST, PUT, PATCH, DELETE`, headers `Content-Type, Authorization`, `maxAge` 600 s. `credentials` stays off until the auth token transport (header or cookie) is decided in Phase 2. CORS is enforced by browsers only; it is not an access control for the API.
- **Body limit:** `BODY_LIMIT` (default `100kb`) on `express.json()`. Over the limit -> `413` `Request body is too large.` in the standard error shape (`entity.too.large` is translated in `globalErrorHandler`). Reason: the whole body is buffered in memory, so an unbounded body is a cheap denial-of-service. Revisit only if a feature really needs bigger JSON.
- **Request logging:** `morgan('dev')` only when `NODE_ENV=development`. Off in production and test. Reason: `dev` is a colourful format for humans; a production format (`combined`) would only go to stdout without structure, so a real logger is better decided later together with the `console.error` replacement.
- **Trust proxy:** `TRUST_PROXY_HOPS` (default `0` = no proxy, the app is reached directly). Set it to the real number of proxies when deployed (for example `1` behind one platform proxy). Never `true`: any client could fake `X-Forwarded-For` and so fake its IP. Why it matters: with a proxy and the default, `req.ip` is the proxy's IP, so the rate limiter (P2-T08) would count all users as one; with a wrong high value, attackers can dodge the limiter.
- **Known and accepted:** `npm audit` reports 2 moderate issues, both in `nodemon` -> `minimatch` (a development tool, never in production). The suggested `npm audit fix --force` would install an older nodemon, so it is not applied. Re-check when nodemon releases a fixed version.

### Data design (P1-T08)
Full model: `docs/design/erd.md` (diagram) and `docs/design/data-model.md` (fields, indexes, snapshots, invariants). Sources: MongoDB Manual (Embedded Data, Reference Data, Unique and Partial Indexes, Atomicity and Transactions, Unbounded Arrays) and Mongoose docs (`unique`, `enum`, `immutable`, update validators), checked through Context7.

**Rules used for embed vs reference** (documented guidance plus our reading of it): embed when the child is bounded, always read with the parent, changes atomically with it, or is a snapshot; reference when the child is unbounded, queried alone, changes often, or needs database-level uniqueness of its own.

- **Variant modeling: separate `variants` collection** (one document per SKU, with `productId`).
  - Why: (1) a unique index on an array only prevents duplicates **between documents**, so embedded variants could not enforce "unique SKU" and "unique size+color inside one product" in the database; (2) stock deduction is one atomic conditional update on one document (`stock >= n`); (3) cart, order items, inventory adjustments and audit entries all point to one `variantId`; (4) the product document stays small.
  - Costs accepted: the product list needs price range and in-stock info, so it uses an aggregation (P3-T06 kept the aggregation, no denormalized fields); creating a product with its variants writes to two collections, so it uses a transaction; the product page needs a second query.
  - Embedded was the valid alternative if read simplicity mattered more; then the code would have to guard both invariants.
- **Address storage: embedded array in User**, with a maximum count (about 10) and per-address `_id`.
  - Why: bounded, always read with the user, never queried alone, ownership is implied by the parent (MongoDB manual uses exactly this "patron with addresses" pattern). The order keeps a **snapshot** copy, not a reference.
  - Trade-off: searching addresses across users (reports) would be harder; not needed in the MVP.
- **Role storage: single `role` enum field** on User (`admin`, `catalog_manager`, `order_operator`, `customer`).
  - Why: four fixed roles, no one needs two roles, the permission table is per role, and the "at least one active admin" check is one query. Moving to an array later is a small migration if ever needed.
  - Trade-off: no multi-role users.
- **Password reset token:** two fields on User, `resetTokenHash` and `resetTokenExpiresAt` (both `select: false`, cleared after use). One pending reset per user (a new request replaces the old one); bounded and read with the user. A separate collection with a TTL index is the alternative if multiple tokens or history are ever needed.
- **Cart:** one document per user (unique `userId`), embedded `items` with `variantId` and `quantity`, **no price stored** (the cart is an intention; the price is read from the variant). One line per variant is guaranteed by a conditional update in the service, not by an index.
- **Order:** items, address, coupon, `statusHistory`, `shipment` and `cancellation` embedded; money and descriptive fields are snapshots (full list in `data-model.md`); `userId`, `variantId` and `couponId` stay as references on purpose. Snapshot fields are `immutable`.
- **AuditLog, ReturnRequest, ShippingZone, Coupon, Category, Product:** own collections (see `data-model.md` for why each one).
- **Stock ledger = the audit log.** No separate `InventoryAdjustment` collection. Every stock change (manual adjustment or order create/cancel) writes one AuditLog entry with `before.stock`, `after.stock`, a `reason` from a fixed list (`initial_stock`, `restock`, `damaged`, `lost`, `correction`, `order_placed`, `order_cancelled`) and `meta` (`change`, `orderId`). The Variant holds the current stock; the log holds the history. Affects P2-T10 (schema), P3-T05 and P5-T02/T05.
- **Purchasable rule:** a line can be added, quoted or ordered only if the variant, its product and the product's category are all active. Deactivating a product or category never rewrites its variants; the check reads all three. Affects P3-T06/T08, P4-T02/T03, P5-T01.
- **Money invariants added:** variant price `> 0`; order `discount <= subtotal` (so the total never goes negative, EC-08).
- **Clearing optional indexed fields:** use `$unset`, not `null` (a sparse index still indexes `null`, MongoDB Manual, Sparse Indexes). Applies to the reset-token fields (P2-T07/T08).
- **To verify when the task comes up (not yet confirmed):** unique multikey + partial index for shipping zones (P4-T01: works on Atlas, see "Shipping zones (P4-T01)"); duplicate-key behavior inside a transaction for the random `orderNumber` (P5-T02: documented, it ends the transaction; not tried on Atlas); `initialStockSet` flag versus other options for `initial_stock` (P3-T05: flag chosen, see "Inventory adjustments (P3-T05)"); hash choice for the reset token (P2-T07).

### Order and payment state machines (P1-T09)
Full diagrams and transition tables: `docs/design/order-state-machine.md`.

- **Whitelist:** only the listed transitions exist; anything else (skip, go back, leave a final state, same state) is `409`. The server owns the state; clients call actions, they never pick a free target status.
- **Two machines on one Order:** `status` (fulfilment) and `paymentStatus` (money), linked by guards, not merged. Reason: a gateway later changes only the payment machine.
- **Order transitions:** `pending -> accepted -> packing -> shipped -> delivered` by admin or order operator. Cancel: customer (own order) from `pending`/`accepted`; admin or order operator from `pending`/`accepted`/`packing`. `delivered` and `cancelled` are final. The catalog manager has no order rights.
- **Payment values:** `pending`, `paid`, `voided`. A cancelled COD order becomes `voided` (nothing is owed), so "cash to collect" and sales reports do not count it. No `refunded`: `paid` only happens after `delivered`, and there is no cancel after `shipped`; return refunds live in `ReturnRequest.refundStatus`.
- **COD confirmation is a separate action** (`POST /api/v1/admin/orders/:id/mark-paid`), allowed only when `status = delivered` and `paymentStatus = pending`; sets `paidAt` and `paymentConfirmedBy`. Rejected alternative: setting `paid` automatically on `delivered` (mixes a logistics fact with a money fact and hides "delivered but cash not yet received"). Affects P6-T03.
- **Cancellation** is one transaction whose first step is the conditional status update; if it matches nothing, the transaction aborts, so stock and coupon usage are never restored twice. Reason required for staff, optional for customers.
- **Concurrency:** every transition is one conditional update with the expected current state in the filter (single-document writes are atomic, MongoDB Manual). The loser gets `409`. Inside a transaction, a filter that matches nothing does not abort by itself: the service must check the result and throw, and the throw is what aborts (Mongoose docs, Transactions). For a customer, ownership (`userId`) is part of the same filter.
- **Order of checks:** `401` -> `403` -> `400` -> `404` (not found or not own) -> `409` (wrong state).
- **Labels:** stored value is the code; a single server-side map gives the label (`statusLabel`, `paymentStatusLabel`), ready for an Arabic set later.
- **Accepted gap:** a refused COD parcel has no path after `shipped`; a `delivery_failed` state is post-MVP.

### User model (P2-T01)
Sources: Mongoose 9 docs (v9.0.1: `guide.md`, `schematypes.md`, `faq.md`, `migrating_to_9.md`), node.bcrypt.js README, bcrypt.js README, OWASP Password Storage Cheat Sheet.

- **Fields are added with the task that uses them** (YAGNI). P2-T01 has `name`, `email`, `phone`, `passwordHash`, `role`, `isActive`, `passwordChangedAt` and timestamps. The reset-token fields come in P2-T07 and `addresses` in P2-T09.
- **`__v` is kept** in the database. Mongoose's default versioning protects array updates done through `save()` (a stale copy that edits a shifted array index gets a `VersionError`), and `addresses` will be an embedded array. It is hidden from responses only (see `toJSON` below). It is not updated by `findOneAndUpdate`/`updateOne` (Mongoose docs).
- **Email:** `unique` index, `lowercase`, `trim`. The format check is done by Zod at the edge only (no `match` in the schema): an email regex is hard to get right, and two copies would drift apart.
- **Phone rule:** local Egyptian mobile format only: `01`, then one of `0` / `1` / `2` / `5` (Vodafone, e&, Orange, WE), then 8 digits = 11 digits, for example `01012345678`. `+20` and `0020` are rejected, and the number is stored exactly in this one form (canonical form), so search, comparison and the order snapshot stay simple. The regex is defined once (`EGYPT_PHONE_REGEX`) and used by both Zod (from P2-T02) and the schema `match` (last line of defence for writes that skip Zod, such as scripts and seeds).
- **Roles:** one frozen constant `ROLES`, shared by the schema `enum` (and its default) and the authorization middleware (P2-T04). No role string is typed by hand anywhere else.
- **Password hashing library: `bcrypt`** (native). It runs the hashing off the main thread; `bcryptjs` is pure JavaScript, about 30% slower and works on the main thread (bcrypt.js README). `bcryptjs` is the fallback if the native install ever fails. Known: OWASP ranks Argon2id first and bcrypt for legacy systems; bcrypt is kept because it is in the agreed stack and safe with a proper cost.
- **Cost factor:** `BCRYPT_SALT_ROUNDS` in config (default `12`, minimum `10`, the OWASP minimum). Each +1 doubles the time (`2^rounds` iterations, node.bcrypt.js README).
- **Where hashing happens: in the service, not in a pre-save hook.** One module (`hashPassword`, `verifyPassword`) is the only place that imports `bcrypt`. Reasons: business rules live in services (code conventions); save hooks do not run on `findOneAndUpdate`/`updateOne`, and P2-T06/T08 change the password, so a hook could silently store a plain password; the field name `passwordHash` makes a plain value look wrong in review. Rejected: pre-save hook with `isModified('password')` (common in tutorials, never forgotten as long as `save()` is used).
- **Password length:** bcrypt uses only the first **72 bytes** and silently ignores the rest. Zod rejects longer passwords in P2-T02 (bytes, not characters: an Arabic letter is 2 bytes).
- **`passwordChangedAt`:** no default; empty until the first password change (P2-T06/T08). JWT `iat` is in seconds and `Date` in milliseconds, so the value is set so that it is older than the new token's `iat` (handled in P2-T03/T06).
- **Reading the hash:** `passwordHash` has `select: false`. Only the login query asks for it (`+passwordHash`, P2-T03).
- **Hiding sensitive fields in responses:** a `toJSON` transform on the schema removes `passwordHash` and `__v` (and the reset-token fields from P2-T07). Reason: `select: false` only affects queries, so the document returned by `create()`/`save()` still holds the hash; `toJSON` runs on `res.json()`. `.lean()` results skip `toJSON`, but they come from queries, where `select: false` applies.
- **Indexes:** `autoIndex` stays on (Mongoose default) for now. Mongoose recommends turning it off in production and building indexes separately; revisit before deployment. The unique index only works once it is built, and it cannot be built while duplicates exist.

### Folder structure (agreed during P2-T01)
Based on the nodebestpractices guidance "structure your solution by business components" and common modular-monolith examples. The `<entity>.<layer>.js` file naming is a community convention, not an official rule. The refactor to this layout was applied right after P2-T01 in its own `refactor:` commit (with `git mv`, to keep history).

```
src/
  app.js
  server.js
  routes.js                  mounts every module router under /api/v1
  docs/                      the OpenAPI document and Swagger UI (see "API
                             documentation")
  config/
    index.js
  common/                    only what no single module owns
    errors/                  AppError.js, globalErrorHandler.js, notFoundHandler.js
    http/                    sendSuccess.js, sendError.js (the API response shape, in one place),
                             buildPaginationMeta.js
    middlewares/             validation.js, rateLimit.js
    validators/              objectIdSchema.js, phone.js, paginationSchema.js,
                             requiredString.js (moved from users in P3-T01),
                             optionalText.js, clearableText.js (P3-T04, shared by
                             catalog and addresses), positiveIntFromQuery.js
                             (P3-T06, pagination and price filters),
                             arrayOf.js, wholeNumber.js (P4-T01, moved from
                             catalog when shipping needed them),
                             isoDateTime.js (P4-T04, moved from audit when
                             coupons needed it),
                             dateRange.js (P7-T02, the from / to rule of the
                             audit log, the order queue and the reports)
    utils/                   buildMergePatchUpdate.js (PATCH body -> $set/$unset, P3-T03),
                             escapeRegex.js (moved from users in P6-T01)
    email/                   sendEmail.js (the only file that talks to Resend, P2-T07)
    constants/               roles.js, governorates.js (P2-T09)
  modules/
    users/                   user.model.js, user.constants.js, password.service.js,
                             user.service.js, user.controller.js, user.routes.js,
                             user.admin.routes.js, user.validation.js,
                             address.service.js, address.controller.js,
                             address.validation.js (P2-T09)
    auth/                    auth.routes.js, auth.controller.js, auth.service.js,
                             auth.validation.js, auth.middleware.js (authenticate / authorize)
    audit/                   auditLog.constants.js, auditLog.model.js, auditLog.service.js
                             (recordAudit, the only door for other modules),
                             auditLog.validation.js, auditLog.controller.js,
                             auditLog.admin.routes.js (P2-T10)
    catalog/                 categories, products and variants (P3). category.constants.js,
                             category.model.js, slug.service.js (the only file that
                             imports slugify), category.validation.js, category.service.js,
                             category.controller.js, category.routes.js (public),
                             category.admin.routes.js (P3-T01); slug.constants.js,
                             product.constants.js, product.model.js,
                             variant.constants.js, variant.model.js,
                             product.validation.js, product.service.js,
                             product.controller.js, product.admin.routes.js (P3-T02);
                             variant.validation.js, variant.service.js,
                             variant.controller.js (P3-T04; variant routes stay in
                             product.admin.routes.js, under /:id/variants);
                             stockAdjustment.validation.js, stockAdjustment.service.js,
                             stockAdjustment.controller.js,
                             stockAdjustment.admin.routes.js (P3-T05, mounted at
                             /admin/variants); product.routes.js (public,
                             /products), slug.validation.js (P3-T06)
    shipping/                shippingZone.constants.js, shippingZone.model.js,
                             shippingZone.validation.js, shippingZone.service.js,
                             shippingZone.controller.js,
                             shippingZone.admin.routes.js (P4-T01)
    coupons/                 coupon.constants.js, coupon.model.js, coupon.validation.js,
                             coupon.service.js, coupon.controller.js,
                             coupon.admin.routes.js (P4-T04)
    checkout/                pricing.service.js (priceCart, the only place that
                             computes an order amount), checkout.validation.js,
                             checkout.controller.js, checkout.routes.js (P4-T05)
    orders/                  order.constants.js, order.model.js,
                             orderNumber.service.js, order.validation.js,
                             order.service.js, order.controller.js,
                             order.routes.js (P5-T01), order.me.routes.js (a
                             customer's own orders, /users/me/orders, P5-T04),
                             order.admin.routes.js (P6-T01),
                             orderEmail.service.js (the text of the order
                             emails, P7-T01)
    reports/                 report.constants.js, report.validation.js,
                             report.service.js, report.controller.js,
                             report.admin.routes.js (P7-T02). Reads the models
                             of other modules; it has no model of its own
    returns/                 returnRequest.constants.js, returnRequest.model.js,
                             returnRequest.validation.js, returnRequest.service.js,
                             returnRequest.controller.js,
                             returnRequest.me.routes.js (a customer's own requests),
                             returnRequest.admin.routes.js (P7-T04). Reads orders
                             through their service; orders never imports it
    ...
scripts/                     outside src: seed-admin.js, check-race.js (P5-T03),
                             seed.js, the demo store (P7-T05)
  seed/                      its parts: data.js (only data), clock.js, admin.js
                             (shared with seed-admin.js), accounts.js, store.js,
                             orders.js, conflicts.js
  check-postman.js           looks for secrets in exported Postman files (P7-T06)
postman/                     the exported collections, README.md (how to use them)
README.md                    the way in for a new developer (P7-T06)
```

- **`routes.js` is one file, not a folder.** Each module owns its endpoints (`<entity>.routes.js`); the root file only decides the prefix of each module. A `routes/` folder would organise by type and contradict "by business module". It can become `routes/index.js` if it ever grows.
- **`sendError` lives next to `sendSuccess`** (`common/http/`): both define the response shape, so a shape change touches one folder. `globalErrorHandler` imports `sendError` from there.
- **Auth middleware lives in the auth module**, not in `common`: it depends on User and JWT.
- **Naming:** file inside a module `<entity>.<layer>.js` (entity singular); module folder plural; file in `common` camelCase named after its export; file holding a class PascalCase (`AppError.js`); Model PascalCase singular; function camelCase starting with a verb; constant UPPER_SNAKE.
- **Boundaries (community convention):** a module imports another module's **service or model only**, never its controller or routes. Dependencies go one way (`auth` depends on `users`, not the reverse); one accepted exception, `catalog -> orders`, is explained in P5-T05. No `index.js` per module for now (easy to create circular imports).
- **Docs layout:** core reading stays flat and numbered at the top of `docs/` (`00-project-brief.md`, `01-scope.md`, `02-decisions.md`); grouped material lives in folders: `tasks/`, `design/`, `source/` and `learning-log/` (one file per phase, named like the matching task file, for example `learning-log/phase-2-auth-and-users.md`).
- **Admin endpoints (decided in P2-T05):** a second routes file inside the owning module, `<entity>.admin.routes.js` (first one: `users/user.admin.routes.js`, mounted at `/admin/users`). No `admin` module: "admin" is who may call an endpoint (`authorize`), not a business area, and an admin module would grow into a god module touching every model. Only the routes are split; controller, service and validation files stay shared per entity. Later phases follow the same pattern (for example `catalog/product.admin.routes.js`).
- **User field schemas live in `users/user.validation.js`** (moved from `auth` in P2-T05): name, email, phone and password rules belong to the User entity. `auth.validation.js` and `scripts/seed-admin.js` import them, so the dependency stays `auth -> users`.

### Register and access tokens (P2-T02)
Chosen by the mentor at the learner's request; the learner may revisit any of them. Sources: jsonwebtoken README (Context7, `/auth0/node-jsonwebtoken`), Zod v4 docs (zod.dev), Express 5 migration guide, NIST SP 800-63B-4 and OWASP cheat sheets (through web search, partly secondary sources), RFC 7518 3.2 (quoted by secondary sources).

- **Token transport: `Authorization: Bearer <token>` header.** The token is returned in the response body of register/login; the client stores it and sends it in the header. Reasons: the API has no frontend yet and its clients are unknown (Postman, mobile, a SPA later); a header is not sent automatically by the browser, so there is no CSRF to defend against; CORS `credentials` stays off. Cost: a browser client can read the token, so XSS on that client could steal it; storing it safely (for example in memory, not `localStorage`) is the client's job. Rejected for now: httpOnly cookie (needs `cookie-parser`, `SameSite`/`Secure` settings, CSRF protection and CORS `credentials`). Revisit if a same-site web frontend is added.
- **Access token payload:** `{ sub: <userId> }` only, plus `iat` and `exp` from jsonwebtoken. No role (it can change before the token expires; the auth middleware reads the current user from the database), nothing private (a JWT is signed, not encrypted). No refresh tokens in the MVP.
- **JWT config:** `JWT_SECRET` at least 32 characters (HS256 key >= 256 bits, RFC 7518 3.2), generated randomly. `JWT_EXPIRES_IN` must be a number plus a unit (`s`, `m`, `h`, `d`), because jsonwebtoken reads a unit-less string as milliseconds. Algorithm `HS256` is fixed in `config.jwt.algorithm`, used by both sign and verify.
- **Role on register:** unknown keys are stripped by Zod (P1-T06 rule) **and** the service sets `role: customer` explicitly (defense in depth; it does not rely on the schema default).
- **Duplicate email:** no "find first" query; the unique index is the guard (a check-then-create would race), and `11000` becomes `409` in the global error handler. Register necessarily reveals whether an email is registered; accepted, and limited by rate limiting (P2-T08).
- **Password policy:** 8 to 64 characters and at most 72 UTF-8 bytes (bcrypt limit), no composition rules, not trimmed. NIST SP 800-63B-4 suggests 15 when the password is the only factor; 8 is accepted for this project.
- **Field rules:** name 2-50 characters (trimmed), limits in `users/user.constants.js` and enforced by both Zod and the User schema (`minlength`/`maxlength`, last line of defence like the phone `match`); email trimmed and lowercased, then checked with `z.email()` through `.pipe()`, at most 254 characters; phone trimmed, then `EGYPT_PHONE_REGEX`.
- **Later:** the field schemas (email, password, ...) move to `users/user.validation.js` when P2-T06 needs them, so `users` never imports from `auth`. The same question applies to `signAccessToken` in P2-T06. `scripts/seed-admin.js` imports them too (P2-T04), so its import path changes with that move.

### Login (P2-T03)
Chosen by the mentor at the learner's request; the learner may revisit any of them. Sources: node.bcrypt.js README (Context7, `/kelektiv/node.bcrypt.js`); RFC 9110 sections 15.5.2 (401) and 15.5.4 (403), from memory, not re-checked.

- **Same failure for unknown email and wrong password:** `401` with one shared message constant, and about the same response time. When the email is unknown, a dummy bcrypt compare still runs (`simulatePasswordCheck` in `users/password.service.js`). The dummy hash is made with `hashPassword` once, on first use, so its cost always equals `BCRYPT_SALT_ROUNDS`. A hand-written hash was rejected because its cost is fixed in the string (it was `10` while the config uses `12`, about 4x faster, so the leak stayed).
- **Deactivated account at login: `403`, message "Your account has been deactivated".** Checked **after** the password: only someone who knows the correct password learns that the account exists and is disabled, so this does not enable enumeration, and the real owner gets a clear reason. `403` because the credentials are valid and the server refuses this account (401 means "not authenticated"). This widens `403` in `docs/tasks/00-index.md` ("wrong role") to "authenticated but refused".
- **Deactivated account in the auth middleware: `401`** (as the task says), like a deleted user or a token issued before a password change: the token no longer stands for a valid session, so the client must drop it. If the user logs in again, login gives the `403` above.
- **Login validation:** shape only. Email: same normalization as register. Password: a non-empty string, no length policy (the policy applies to new passwords only, so a stricter policy later does not lock out existing users) and no maximum (bcrypt reads 72 bytes, `express.json()` limits the body).

### Authentication middleware (P2-T03)
Sources: jsonwebtoken 9.0.3 README and autodocs (Context7, `/auth0/node-jsonwebtoken`: `verify` options, default algorithm lists, error classes, verification order).

- **`authenticate` in `auth/auth.middleware.js`** (pairs with `authorize` in P2-T04). The current user is put on **`req.currentUser`**: it describes the request, so it lives on `req`, not `res`; `res.locals` is meant for data passed to views.
- **Header:** only `Authorization: Bearer <token>` (case-sensitive prefix). Anything else is `401`; an empty token is rejected by `jwt.verify` itself.
- **`jwt.verify` with `algorithms: [config.jwt.algorithm]`**: an allow-list. Without it, a string secret allows HS256, HS384 and HS512, chosen by the token header, which the client writes. Called synchronously (no callback, no `promisify`): HS256 is CPU-only work, and the callback form only helps when the key is fetched asynchronously.
- **JWT errors are translated in the global error handler**, next to the Mongo and body-parser errors: `TokenExpiredError` -> `401` "token has expired" (checked first), then `instanceof JsonWebTokenError` -> `401` "invalid token". The second check also covers `NotBeforeError` and any future subclass, because they all extend `JsonWebTokenError`.
- **User loaded on every request** (`findById(sub)`, hash not selected): deleted or deactivated -> `401`; token `iat` before `passwordChangedAt` -> `401`. Comparison in whole seconds (`Math.floor(getTime() / 1000)`) with `<`, so a token made in the same second as a password change is accepted (P2-T06 returns one); the sub-second window for an older token is accepted.
- **The password-change check is a private function of the middleware**, not in `password.service.js` (that file is only about bcrypt) and not a User method (it depends on JWT `iat` being in seconds, which the model should not know).
- **`GET /users/me` has no service**: the middleware already loaded and checked the user, and there is no rule left to apply. `user.service.js` is created when P2-T06 needs it. The response is `{ user }`, the same shape as register and login.

### Authorization and first-admin seed (P2-T04)
Written by the mentor at the learner's request; the learner may revisit any of them. Sources: Mongoose docs on Context7 (`/automattic/mongoose`, current docs, no 9.12.3 snapshot): `validation.md` ("The unique Option is Not a Validator"), `faq.md`, `production/indexes.md` (`Model.init()`, `autoIndex`).

- **`authorize(...allowedRoles)` in `auth/auth.middleware.js`**, a middleware factory used after `authenticate`: `router.get(path, authenticate, authorize(ROLES.ADMIN), handler)`. It reads the role from `req.currentUser` (loaded from the database), never from the token. Wrong role -> `403` (`AppError`).
- **Fail fast on wrong calls.** The outer function runs once, when routes are defined, and throws on `authorize()` with no roles or on a role that is not in `Object.values(ROLES)` (for example a typo such as `ROLES.ADMNI`, which is `undefined`). The app crashes at startup instead of a route that silently refuses everyone.
- **Programmer mistakes are plain `Error`, not `AppError`.** A missing `req.currentUser` (authorize used without authenticate) or a bad role list is a bug: `sendError` logs it and the client gets a generic `500`, never the internal message. `AppError` is only for answers meant for the client.
- **Seed: `scripts/seed-admin.js`, run with `npm run seed:admin`** (`node --env-file-if-exists=.env`, like `start`).
- **Seed credentials are not in the main config schema.** `SEED_ADMIN_NAME`, `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PHONE`, `SEED_ADMIN_PASSWORD` are read by `getSeedAdminConfig()` in `config/index.js` (so `process.env` is still read only there), on demand and raw. The running server never needs the admin password, so the keys are optional for it and can stay out of the server's env (least privilege).
- **Seed values use the register field rules.** The script validates them with the field schemas exported from `users/user.validation.js` (moved from `auth/auth.validation.js` in P2-T05) (`nameSchema`, `emailSchema`, `phoneSchema`, `passwordSchema`), so the admin cannot get a weaker password. Error output names the env key and the rule, never the value. Validation runs before connecting to the database.
- **Idempotency rule: "is there any admin?", not "does this email exist?".** If any admin exists, the script changes nothing and exits `0`. Later admins and staff come from the API (P2-T05). The P2-T05 rule "at least one active admin" is what prevents a lock-out where the only admin is deactivated.
- **An existing non-admin account is never promoted.** If the email belongs to a customer, the script fails (exit `1`): whoever registered that email owns its password.
- **Race between two runs:** the `exists` checks only give clear messages; the unique email index is the real guard. `await User.init()` waits for the index build first (on a new database Mongoose builds it in the background, and an insert before it finishes would not be rejected). A duplicate key (`11000`) at insert -> clear message, exit `1`; running again shows the real state.
- **Exit codes:** `0` = created or already there, `1` = any failure. `process.exitCode` instead of `process.exit()`, so the `finally` block disconnects from MongoDB and logs are flushed.
- **Accepted:** the script uses the User model directly (no service yet). When P2-T05 adds `user.service.js` for creating staff, the seed can call it.

### Staff management and pagination (P2-T05)
Agreed with the learner during the task; the mentor wrote the comments and this section at the learner's request. Sources: Zod 4.6 docs (zod.dev/api: Coercion, Objects `.extend()` and spread, Enums, `.refine()` `when`; zod.dev/v4: `.overwrite()`, `.default()` short-circuit), Mongoose 9 docs (`Query.prototype.sort()`, `Model.findByIdAndUpdate()`: `returnDocument`, `runValidators`), Express 5 docs (`router.use()`), all through Context7.

**Pagination convention (every list endpoint)**
- Query `page` (default `1`, minimum `1`, no maximum) and `limit` (default `20`, minimum `1`, maximum `100`). Shared schema `common/validators/paginationSchema.js`, spread into each list's query schema: `z.object({ ...paginationSchema.shape, ... })`.
- `limit` above `100` is **capped** to `100` (`.overwrite`, after the checks), not rejected. Not a number, not a whole number, below `1`, or empty (`?page=` is `Number("") = 0`) -> `400`.
- A page after the last one -> `200` with an empty list (not `404`).
- Response: `{ status, data: { <items>: [...] }, meta: { page, limit, total, totalPages } }`. The list is wrapped (`{ users }`), like every other payload (`{ user }`), so `data` is always an object. `meta` comes from `common/http/buildPaginationMeta.js` (named arguments) and is built in the controller; the service returns data only (`{ items, total }`). `total = 0` -> `totalPages = 0`.
- Default sort: newest first with a tie-breaker, `-createdAt -_id`, so the order is stable between pages.
- Offset pagination (`skip`/`limit`) with `find` and `countDocuments` on the **same filter**, run in parallel (`Promise.all`). Cursor pagination is not used: no "go to page N", and the lists are small for the MVP.

**Staff management endpoints (admin only, `users/user.admin.routes.js`)**
- `authenticate, authorize(ROLES.ADMIN)` is set once with `router.use()` for the whole admin router.
- **Create staff** `POST /admin/users`: the admin sets the first password and hands it over outside the system; the staff member logs in with the normal login and changes it later (P2-T06). Role: staff roles only (`STAFF_ROLES`, built from `ROLES`), checked in Zod and again in the service (`400`). An invite email with a set-password link (reusing the P2-T07/T08 reset token) is a possible later improvement. Register is not reused: it always creates a customer and returns a token for the new user.
- **List users** `GET /admin/users`: filter `role` (any role, customers included: it is a search, not a creation); `email` is a **partial** search text (trimmed, lowercased, 1 to 254 characters), matched with `$regex` after **escaping** every regex special character (prevents regex injection and ReDoS). Accepted: an unanchored regex does not use the email index well; fine for an admin list.
- **Change role** `PATCH /admin/users/:id/role` (any role) and **change status** `PATCH /admin/users/:id/status` (`isActive`, a real boolean only). Order of checks: self -> `409`; unknown user -> `404` (malformed id -> `400` from `idParamsSchema`); same value as now -> `409` (so no "change" that did not happen reaches the audit log in P2-T10); removing an active admin while no other active admin exists -> `409`. Response `200` with `{ user }` after the update (`returnDocument: 'after'`, `runValidators: true`).
- Customers may be moved to staff roles and back. To revisit when customers own carts and orders (Phases 4 and 5).
- A role change or deactivation applies on the target's next request: the auth middleware loads the user every time (deactivated -> `401`). No token change needed.

**"At least one active admin"**
- Written as an explicit check (`assertAnotherActiveAdminExists` in `user.service.js`). Through the API it cannot fail today: the actor is an active admin and cannot change themselves, so a second active admin always exists. It stays so the invariant does not depend on that coincidence.
- **Known limitation:** two admins changing each other at the same moment both count two admins and both pass (check-then-act). The count does not prevent it, and neither would a plain transaction (write skew: each one writes a different document). Accepted for the MVP; can be revisited after transactions are studied in Phase 5.

### Own profile and password change (P2-T06)
Chosen by the mentor at the learner's request; the learner may revisit any of them. Sources: Zod 4 docs (`api.mdx`: `.refine()` with `path`, `when`, `abort`; `v4/core/schemas.ts` `runChecks`), Mongoose docs (`documents.md` "Updating Using save()", `validation.md`), all through Context7. "Re-authentication for sensitive actions" is from the OWASP Authentication Cheat Sheet, from memory, not re-checked.

**Profile: `PATCH /users/me` (`users` module)**
- Any authenticated user; the id comes from `req.currentUser`, never from the request. Updatable fields: `name` and `phone` only (allow-list, written twice: the Zod schema and the service).
- Unknown keys (`role`, `email`, `isActive`, `passwordHash`, ...) are **ignored** (stripped by `z.object`), not rejected, following the P1-T06 rule for every body. A body with only unknown keys becomes `{}`.
- A body with neither `name` nor `phone` -> `400` from an object-level `.refine` (input mistake, so `400`, not `409`; checked at the edge, before any query).
- Same value as now -> `200`, no `409`. Unlike the admin role/status changes, a self-service profile edit is not written to the audit log (P2-T10), and a repeated PATCH that changes nothing is harmless (idempotent).
- One query: `findByIdAndUpdate` (through `updateUserById`, `returnDocument: 'after'`, `runValidators: true`); `null` -> `404` (account deleted after the middleware loaded it).

**Password change: `PATCH /auth/password` (`auth` module)**
- **Moved from `/users/me/password` (task file) to the auth module.** It must return a new token and `signAccessToken` lives in `auth`; `users` importing `auth` would reverse the dependency direction (and make a cycle, since `auth` imports `users`). Credentials work stays together: register, login, password change, and later forgot/reset (P2-T07, P2-T08). Moving `signAccessToken` to `users` was rejected: signing and verifying tokens would live in two modules.
- Body: `currentPassword` (shape only, like login: non-empty string, no policy, so an older weaker password can still be changed), `newPassword` (`passwordSchema`), `newPasswordConfirmation` (must match, `path` on the confirmation).
- **The current password is required** although the token is valid (re-authentication): a stolen token or an unlocked device must not be enough to change the password, which would make the takeover permanent and sign the owner out.
- **Wrong current password -> `400`** (with `details` on `currentPassword`), not `401`. The token is valid, and a `401` from this API means "drop your session" (auth middleware contract, P2-T03). The task allowed either, documented.
- **New password equal to the current one -> `400`** (Zod, plain-text comparison, before bcrypt): it would sign out every other device for nothing.
- **Flow:** load the user with `+passwordHash` -> `verifyPassword` -> `hashPassword` -> set `passwordHash` and `passwordChangedAt = new Date()` -> `user.save()` -> **then** sign the new token -> `200 { user, token }`. Signing after the save keeps the new token's `iat` not earlier than the change; the middleware compares with `<`, so a token from the same second passes. Every older token -> `401` "The password was changed recently".
- `save()` on the loaded document instead of `updateOne`: `updateOne` returns a write result, not the document. `save()` sends only the changed paths. Accepted: `save()` validates the whole document, so a user whose stored data breaks a newer schema rule would get an error here.
- No email notification yet ("your password was changed"); can be added after P2-T07 sets up Resend.
- **Rate limiting:** this route accepts password guesses (with a stolen token), so it is included in the auth rate limiting of P2-T08.

### Email setup and forgot password (P2-T07)
Agreed with the learner (the mentor's suggestions, accepted); the mentor wrote part of the code and this section at the learner's request. Sources: Resend docs through Context7 (`/websites/resend`: "Send email" API reference, `emails.send()`, "How do I create an email address or sender"), Node.js `crypto` docs (`randomBytes`, `createHash`) and Mongoose docs (`documents.md`: unsetting a path) through Context7.

**Email (`common/email/sendEmail.js`)**
- One wrapper, `sendEmail(to, subject, text)`, is the only code that imports Resend. Modules never see Resend, so the provider can change in one file. In `common`, not `modules/`: email is not a business area and several modules will use it (P7-T01 order emails).
- **Failure = a thrown plain `Error`** with Resend's error as `cause`. Resend's SDK does not throw when it refuses an email; it returns `{ data, error }`. Throwing means no caller can miss a failure. Plain `Error`, not `AppError`: it is our failure, so the client gets a generic `500` and Resend's message only reaches the server log.
- **Plain text only** for now; HTML can be added inside the wrapper later.
- **One Resend client per process**, created when the file loads.
- **Config:** `RESEND_API_KEY` (must start with `re_`) and `EMAIL_FROM` (a plain address, `z.email()`, not the `"Name <address>"` form), in `config.email`.
- **Development sender: `onboarding@resend.dev`.** No verified domain: Resend then delivers only to the Resend account's own email (or test addresses such as `delivered@resend.dev`); any other recipient is refused. Test users must use one of those addresses. A verified domain is needed before real users.

**Forgot password: `POST /api/v1/auth/forgot-password` (public, `auth` module)**
- In `auth`, with register, login and the password change: it is credentials work, and `users` must never import `auth` (P2-T06). The two token fields live on the User model.
- **Reset flow: a link with a long random token** (this closes the open "reset-password flow" question). The email links to `PASSWORD_RESET_URL?token=<plain token>`; P2-T08 receives the token in the request body. A short numeric code was rejected: a million possibilities can be guessed without extra attempt limits.
- **Token:** 32 random bytes (`crypto.randomBytes`) as hex. Stored only as its **SHA-256 hex hash** in `resetTokenHash`, with `resetTokenExpiresAt` (a point in time), both `select: false`. SHA-256, not bcrypt: the token has nothing to guess, and the same token always gives the same hash, so P2-T08 can find the user by it (bcrypt's random salt could not be searched).
- **Lifetime from config:** `PASSWORD_RESET_EXPIRES_MINUTES` (1 to 60, default 10), in `config.passwordReset` with `PASSWORD_RESET_URL`. In config so P2-T08 can shorten it to test expiry.
- **Same response for every valid email:** `200`, "If an account with this email exists, a password reset link has been sent to it." Unknown email -> nothing stored, nothing sent. Invalid email format -> `400` (Zod, same `emailSchema` as register).
- **Deactivated account = unknown account:** no token, no email (login would refuse it with `403` after the reset anyway).
- **A new request replaces the earlier token**, so only the latest link works.
- **Order:** save the token, then send. If sending fails, the token is removed with a **conditional atomic** `updateOne` (only if the stored hash is still this request's, so a newer token from a parallel request is not wiped), and the error is rethrown -> generic `500`.
- **Known limitation, accepted for the MVP:** a known email waits for Resend and an unknown one does not, and only a known email can get the `500` when Resend fails, so timing or a failure can hint which emails exist. The full fix is sending in the background (a queue), outside the MVP; rate limiting (P2-T08) makes probing slow.

### Reset password and auth rate limiting (P2-T08)
Agreed with the learner (the mentor's suggestions, accepted). The learner wrote the reset password part and fixed it after review; at the learner's request the mentor wrote the rate limiting part, the final review fixes, the comments and this section. Sources through Context7: express-rate-limit docs (`docs/reference/configuration.mdx`, `docs/reference/error-codes.mdx`, `source/rate-limit.ts`; package version 8.7.5), Mongoose docs (`tutorials/findoneandupdate.md`: "Undefined Values in Updates"; `migrating_to_6.md`: `omitUndefined` removed), MongoDB Manual (Sparse Indexes, Partial Indexes). POST for an action is an HTTP convention (RFC 9110, from memory, not re-checked).

**Reset password: `POST /api/v1/auth/reset-password` (public, `auth` module)**
- `POST`, not `PATCH`: the URL names no resource (the user is unknown until the token is looked up); it is an action that consumes a token, like login and forgot-password. `PATCH /auth/password` is different: the user is known from the JWT.
- Body: `resetToken`, `newPassword` (`passwordSchema`), `newPasswordConfirmation` (must match). The email link carries the token as `?token=`; the frontend sends it as `resetToken`.
- `resetToken` must be exactly 64 lowercase hex characters (32 random bytes, as made in `forgotPassword`), checked by Zod: a malformed value is a `400` without any database work.
- **Single use, atomically.** A cheap `findOne` with the filter (hash, `isActive: true`, `resetTokenExpiresAt >= now`) refuses a wrong token before the slow bcrypt work; then `findOneAndUpdate` with the **same filter object** sets `passwordHash` and `passwordChangedAt` and `$unset`s both token fields in one atomic write. If two requests with the same token both pass the `findOne`, only the first still matches; the second gets `null` and the same error. The `findOne` only saves work; the conditional update is the guard. Rejected: `findOne` + `save()` (two requests could both reset) and hashing before any check (bcrypt for every wrong token).
- **Clearing with `$unset`, never `undefined`:** Mongoose (6+) removes `undefined` keys from updates, so the token would stay and work again.
- **Wrong, expired or already used token -> `400`**, one message constant (`INVALID_RESET_TOKEN_MESSAGE`, "Invalid or expired reset token"), so the response does not say which. `400`, not `401`: there is no session to drop (the P2-T03 meaning of `401`), the token is part of the input.
- **Response: `200` with a message only**, no access token: the link may be opened on another device or by someone else, so the reset is not a login. The user logs in with the new password. `passwordChangedAt` makes every older JWT `401` (P2-T03 middleware).
- A deactivated account is treated like an unknown token (same as forgot-password).
- **Index on `resetTokenHash`: sparse** (`index: true, sparse: true`). Without it every attempt, even a wrong token, scans the users collection. Sparse: only users with a pending reset have the field, so the index stays tiny; this is also why the field is cleared with `$unset` (a sparse index still holds `null` values). The MongoDB Manual prefers partial indexes in general; sparse was kept because it does exactly this, and a partial index is used only by queries that include its filter expression. Closes the open "hash choice / index" points of P1-T08 and P2-T07.
- `toJSON` now also removes `resetTokenHash` and `resetTokenExpiresAt` (as P2-T01 already stated), so they can never reach a response.

**Rate limiting (`express-rate-limit`)**
- **One wrapper:** `createRateLimiter({ windowMs, limit })` in `common/middlewares/rateLimit.js` is the only file that imports the library (like `sendEmail` for Resend). In `common`: rate limiting is not a business area and other modules may need it; which routes are limited, and how, is decided by the module that owns the routes.
- **Applied to** register, login, `PATCH /auth/password`, forgot-password and reset-password (`auth.routes.js`), as the **first** middleware: before `authenticate` and `validation`, so rejected and malformed requests are counted too, and a blocked request costs no database or bcrypt work.
- **One limiter per route** (`limitAuthRoute()` is called once per route, when the routes are defined), so each route has its own counter: guessing passwords on login must not lock the real user out of forgot-password. Not `authRouter.use(...)`: that is one shared counter and also runs for unknown `/auth/*` paths. A limiter must never be created inside a request (`ERR_ERL_CREATED_IN_REQUEST_HANDLER`), and one store must not be shared by two limiters (`ERR_ERL_STORE_REUSE`).
- **Every request counts** (no `skipSuccessfulRequests`): forgot-password always answers `200`, so counting only failures would never limit email spam. One behaviour for every route.
- **`429` in the API error shape:** the `handler` option passes `new AppError('Too many requests. Please try again later.', 429)` to `next`, so the global error handler sends `{ status: "fail", message }` like every other error. The library forwards errors from the handler to the Express error middleware (documented). The default handler would send plain text.
- **Headers:** `standardHeaders: 'draft-8'` (`RateLimit` and `RateLimit-Policy`, plus `Retry-After` on a `429`) and `legacyHeaders: false` (the old `X-RateLimit-*` headers stay on only for backward compatibility; the docs recommend turning them off).
- **Config:** `AUTH_RATE_LIMIT_WINDOW_MINUTES` (1 to 60, default 15) and `AUTH_RATE_LIMIT_MAX` (1 to 100, default 10), in `config.rateLimit.auth` as `{ windowMs, limit }` (minutes converted to milliseconds there). The bounds only reject a broken setting: a window over an hour locks a real user out too long, more than 100 tries leaves almost no protection.
- **Keyed by `req.ip`**, so it depends on `TRUST_PROXY_HOPS` (P1-T07). `0` is right locally; set the real number of proxies when deployed, or every user shares the proxy's counter. The library logs `ERR_ERL_UNEXPECTED_X_FORWARDED_FOR` when it sees that header with trust proxy off.
- **Known limitations, accepted for the MVP:** counters live in process memory (reset on restart, one set per process; a shared store such as Redis fixes it); limiting by IP punishes users behind one shared IP and does not stop an attacker with many IPs. Account lockout after N failures is out of the MVP (task file).

### Delivery addresses (P2-T09)
Agreed with the learner (the mentor's suggestions, accepted). The learner wrote the first version of the routes, controllers, services and the create schema and fixed them after review; at the learner's request the mentor wrote the governorate constant, the address constants and sub-schema, finished the create schema, wrote part 3 (update and delete) and the final review fixes. Sources through Context7: Mongoose docs (`subdocs.md`: finding and removing subdocuments, saving through the parent; `validation.md`: "Update Validators Only Run For Some Operations"; `guide.md`: versioning and `optimisticConcurrency`), Zod 4 docs (`api.mdx`: `z.enum`, unknown keys stripped by `z.object`, `.partial()`, `.nullable()`, `z.literal`). Governorate list: ISO 3166-2:EG (27 governorates; Helwan and 6th of October merged back in 2011). JSON Merge Patch is RFC 7396.

**Data**
- **Governorates: one frozen array of 27 stable English codes** in `common/constants/governorates.js` (`cairo`, `kafr_el_sheikh`, `red_sea`, ...). The code is stored, never a display name (same idea as roles and order statuses), because shipping zones (P4-T01) match addresses by this exact string. An array, not an object like `ROLES`: no code ever names one governorate, it is only "is the value in the list?", and both `enum` (Mongoose) and `z.enum` (Zod) take an array. A label map (for example Arabic names) can be added later without touching stored data. In `common` because `users` and the future shipping module both read it.
- **Address fields:** `label`, `recipientName`, `phone`, `governorate`, `city`, `street`, `building` (required), `apartment` (optional, floor and apartment as free text), `notes` (optional), `isDefault`. `building` + `apartment` replace the single `details` field of P1-T08, so the building number can never be missing (`data-model.md` and the order snapshot updated).
- **Limits in `users/user.constants.js`:** `ADDRESSES_MAX = 10` and a maximum length per text field (`label` 30, `city` 50, `street` 100, `building` 20, `apartment` 50, `notes` 200; mentor's practical choice, not a documented rule). `recipientName` reuses `NAME_MIN`/`NAME_MAX`. Shared by the sub-schema and Zod.
- **Sub-schema `addressSchema` in `user.model.js`**, above `userSchema` (part of the User document, not its own model). Two array validators as the last line of defence: at most `ADDRESSES_MAX` items, at most one `isDefault`. A unique index cannot enforce "one default": it compares different documents, never the items of one document's array.

**Endpoints (`users` module, customer only)**
- `GET`/`POST /api/v1/users/me/addresses`, `PATCH`/`DELETE /api/v1/users/me/addresses/:addressId`, all with `authenticate` + `authorize(ROLES.CUSTOMER)`: an address is only used for buying, and buying is customer only. Staff get `403`.
- **Files:** `address.validation.js`, `address.service.js`, `address.controller.js` inside `users/` (an address is its own entity, naming `<entity>.<layer>.js`); the routes stay in `user.routes.js` because the paths are under `/users/me`. The module stays flat (no `addresses/` subfolder, no `admin/` folder): the file prefix already gives every file one obvious home.
- **Ownership:** the address is looked up with `user.addresses.id(addressId)` inside the current user's own array (`findAddressOrThrow`). Not found and "belongs to someone else" give the same `404`, so an id's existence is never revealed. `:addressId` is checked as an ObjectId first (`400`). Order of checks: `401` -> `403` -> `400` -> `404`.
- **In memory + `save()`**, not update operators: the service changes `req.currentUser.addresses` (already loaded by `authenticate`, no extra query) and saves the user. `save()` runs every validator on the whole array; `$push`/`$pull` update validators check only the pushed or pulled items, never the array (Mongoose docs). Changing the default touches several items, which is a plain loop in memory (the positional `$` updates only the first match). `save()` sends only the changed paths, so the unselected `passwordHash` is never touched.
- **GET:** no service (the user is already loaded, same reasoning as `getMe`), `{ addresses }`. **No pagination**: an exception to "pagination on every list endpoint", because the list is capped at 10 by the schema.
- **POST:** `isDefault` is not accepted (stripped); the first address becomes the default, later ones are not. Above the maximum -> `409`. Returns `201` with `{ address }`, read back from the array after `save()` (`push` stores a new subdocument with its own `_id`, not the object passed in). Optional text sent as `""` (or only spaces) is not stored at all.
- **PATCH:** every field optional (`createAddressSchema.partial()`), at least one required (`400`). `isDefault` accepts only `true` (`z.literal(true)`); `false` -> `400`. The default moves only by choosing another address, so a user with addresses always has exactly one default. Making one address the default sets every other to `false` in the same `save()`. Optional fields are removed with **`null`** (JSON Merge Patch, RFC 7396: a missing key = keep, a value = change, `null` = remove); `""` -> `400`, so there is one way to remove. In the service, `null` becomes `undefined`, which `save()` turns into `$unset`. Returns `200` with `{ address }`.
- **DELETE:** deleting the default promotes the **oldest remaining** address (first in the array, insertion order), so the rule "exactly one default while addresses exist" always holds and checkout (P4) can rely on it. Returns `200` with `{ addresses }` (the remaining ones), not `204`: the default may have moved, and the client sees it without a second `GET`.
- **Admin user list** (`GET /admin/users`) leaves `addresses` out (`.select('-addresses')`): staff management does not need them. `GET /users/me` still includes them.

**Concurrency**
- **Known limitation, accepted:** the maximum count and "first address is default" are check-then-act on a copy loaded by `authenticate`. Two requests from the same user at the same moment (double click) both see 9 addresses and both save (11), or both see none and both become default. One user racing themselves, small harm, fixable by the user. Rejected: atomic conditional updates (filter `addresses.9: { $exists: false }`, `$size: 0`), which need two tries for the default rule and bypass the array validators; that technique is practiced where it is required (stock and order status, Phase 5). Studied, not used: `optimisticConcurrency: true` on the User schema would turn the race into a `VersionError`, but it applies to every `save()` of a user (for example forgot-password), where a conflict would behave differently for known emails.
- **`VersionError` -> `409`** in the global error handler. Mongoose's default array versioning (`__v`) still rejects a save that edits an array item by position after another request removed items (a delete in one tab, an edit in another). It is a conflict, not a server bug, so the client gets `409` "changed by another request, reload" instead of a generic `500`.

### Audit log (P2-T10)
Agreed with the learner (the mentor's suggestions, accepted). At the learner's request the mentor wrote the whole task, the review fixes, the comments and this section. Sources through Context7: Mongoose docs (`timestamps.md`: `timestamps` as an object, immutable `createdAt`, `overwriteImmutable`; `transactions.md`: `session` option), Zod 4 docs (`api.mdx`: `z.iso.datetime()` and its `offset` option), MongoDB Manual ("Use Indexes to Sort Query Results", "The ESR Guideline").

**Module and boundaries**
- **Own module `modules/audit/`** (`auditLog.constants.js`, `auditLog.model.js`, `auditLog.service.js`, `auditLog.validation.js`, `auditLog.controller.js`, `auditLog.admin.routes.js`), not `common`: it has a model and an endpoint, so it is a business area.
- **Other modules call `recordAudit` only**, never the `AuditLog` model. Dependencies go one way: `users` (and later `catalog`, `orders`, ...) import `audit`; `audit` imports no business module (only `auth.middleware.js` for its route guard, like every module).
- `recordAudit(entry, { session })`: `entry` = `actor` (the loaded `req.currentUser`, so the role saved is the real current one), `action`, `entityType`, `entityId`, `before`, `after`, optional `reason`. Written with `new AuditLog(...).save({ session })`, so the same call works inside a transaction (P5).

**Decisions**
1. **A failed audit write fails the request** (the error is not caught): the client gets `500` instead of a success that left no trace. The brief asks for financial and inventory changes to be logged, so the log is part of the operation. **Known gap, accepted until P5-T02:** without a transaction, the main change is already saved when the audit write fails (a change without an entry and a `500`). Rare (the database fails between two writes). From P5-T02 the main change and its entry are written in one transaction (`{ session }`), all or nothing. Rejected: swallow and only log (changes to money and stock could pass unrecorded, silently); a transaction now (not studied yet, belongs to P5).
2. **Action names: `<entity>.<what happened>`** (`user.role_changed`, `user.status_changed`, later `variant.price_changed`, `order.status_changed`, ...). The name says what it is about before what happened, so `user.status_changed` and `order.status_changed` never mix, and names follow one rule. `data-model.md` and `order-state-machine.md` were updated to this form. Rejected: bare names (`role_changed`, `order_status_changed`), each invented separately.
3. **Only the actions and entity types used today** are in `auditLog.constants.js` (frozen objects, read by the schema `enum`, by `z.enum` and by callers). Each later task adds its own (one line), like the User fields (P2-T01). The stock `reason` enum comes with P3-T05; until then `reason` is optional free text.
4. **Append-only, enforced by the design:** no update or delete endpoint; the service exports no update or delete function; every field `immutable: true` (Mongoose ignores changes to them in `save()` and update queries); `timestamps: { createdAt: true, updatedAt: false }`; `versionKey: false` (nothing is ever updated, so `__v` has no job). Known: `immutable` can be bypassed on purpose (`overwriteImmutable`, `strict: false`, `replaceOne`) and does not stop deletes, so it guards against mistakes, not against someone with database access. The real guard in production is a database user that can only insert and read (outside the MVP). Rejected: query middleware that throws on every update/delete query (many hooks, easy to miss one).

**Data**
- `actorRole` is a snapshot of the actor's role at that moment (the role can change later). `entityType` + `entityId` is a polymorphic reference: `entityId` has no `ref` and is never populated.
- `before` and `after` hold **only the changed fields** (`{ role: 'customer' }` -> `{ role: 'order_operator' }`). **Never a password hash, a token or any secret**: admins read this log and it is never deleted.
- **Indexes end with the list's sort** (`createdAt: -1, _id: -1`): `{ entityType, entityId, createdAt: -1, _id: -1 }`, `{ actorId, createdAt: -1, _id: -1 }`, `{ createdAt: -1, _id: -1 }`. MongoDB uses an index for a sort only when the sort keys appear in it in the same order (or all reversed), after equality filters on the keys before them. Without `_id` at the end, every page would be sorted in memory, and this collection only grows. Filtering by `action` alone has no index of its own (accepted: it walks the `createdAt` index; the admin usually adds an entity or a date range).

**Endpoint: `GET /api/v1/admin/audit-logs` (admin only, `auditLog.admin.routes.js`)**
- Read only. `authenticate, authorize(ROLES.ADMIN)` set once with `router.use()`, like `/admin/users`.
- Filters (all optional, combined with AND): `entityType`, `entityId`, `actorId` (ObjectId format, `400` if malformed), `action` (from the constants), `from`, `to`. Pagination convention of P2-T05; newest first (`-createdAt -_id`); response `{ auditLogs }` + `meta`.
- **`from` / `to`: a full ISO 8601 date and time with `Z` or an offset** (`z.iso.datetime({ offset: true })`, for example `2026-12-02T00:00:00+02:00` for Cairo midnight), turned into a `Date`; both ends inclusive (`$gte`, `$lte`). A plain date (`2026-12-02`) is refused: as `to` it would mean midnight and silently drop that whole day. `from` after `to` -> `400`. Stored dates stay UTC (code conventions).
- The actor is returned as `actorId` only (no populate): the admin client can look the user up. Revisit if an admin screen needs names in the list.
- Known: `countDocuments` on a large unfiltered log reads the whole `createdAt` index. Fine for the MVP; revisit (for example a date range by default) if the log gets big.

**Retrofit of P2-T05 (role and status changes)**
- `changeUserRole(actor, targetId, role)` and `changeUserStatus(actor, targetId, isActive)` now receive the whole actor (`req.currentUser`) instead of its id, and write one entry after the change: `user.role_changed` with `before.role`/`after.role`, `user.status_changed` with `before.isActive`/`after.isActive`.
- **The update is conditional on the value that was read** (`updateUserIfUnchanged`: filter `{ _id, <field>: <value read> }`). So the `before` in the log is exactly what was replaced. If another request changed (or deleted) the user in between, nothing matches -> `409` "changed by another request", nothing is written and nothing is logged. This also fixed an old gap: a user deleted between the read and the update used to give `200` with `user: null`.
- The same-value `409` (P2-T05) keeps "changes" that did not happen out of the log. Self-service profile edits are not audited (P2-T06).

### Categories (P3-T01)
Agreed with the learner (the mentor's suggestions, accepted). The learner wrote the validation, services, controllers and routes and fixed them after review; at the learner's request the mentor wrote the constants and the model, `updateCategory`'s `$set`/`$unset` split, the update schema fixes, the final review fixes, the comments and this section. Sources through Context7: MongoDB Manual ("Case-Insensitive Indexes", "Collation", `createIndex` "Collation and Index Use", `$unset`, `$set` "Behavior"), Mongoose docs (`production/indexes.md`, `guide.md` collation option, `tutorials/findoneandupdate.md`, `timestamps.md`, `lib/helpers/query/handleImmutable.js`, `lib/query.js`), slugify README and autodocs (v1.6.9), Zod 4 docs (`.safeExtend()`, `util.ts` extend/pick/omit), Express 5 `lib/response.js` (`res.status` validation).

**Module and files**
- **`catalog` module**, not `categories`: products need the category at almost every step (does it exist, is it active, does it have products), so categories, products and variants live together and never import each other across modules.
- Public and admin routes are two files (`category.routes.js`, `category.admin.routes.js`), mounted at `/categories` and `/admin/categories`. The admin router sets `authenticate, authorize(ADMIN, CATALOG_MANAGER)` once with `router.use()`. The public router has no guard.
- **`requiredString` moved to `common/validators/`** (its own commit): a generic helper, and `catalog` must not import `users/user.validation.js` to reuse it.

**Name: unique ignoring case**
- **Unique index on `name` with a collation** (`CATEGORY_NAME_COLLATION = { locale: 'en', strength: 2 }`, in `category.constants.js`). `strength: 2` ignores case only; `strength: 1` would also treat `é` and `e` as equal. MongoDB itself refuses `men shoes` after `Men Shoes` (no find-then-create race), and the `409` message names the real field. The name is stored as written.
- Rejected: a second normalized field (`nameKey`, lowercase) with a plain unique index. Simple to query, but two fields must stay in sync on every create and rename, and the `409` would name an internal field.
- Known: a query uses this index only if it passes the same collation (MongoDB Manual). Nothing queries by name today.
- Mongoose builds an index once: if its options change, drop the old index (Atlas) or run `syncIndexes`.
- Zod: name trimmed, 2 to 50 characters, and at least one letter or digit in any language (`/[\p{L}\p{N}]/u`), on create and on rename.

**Slug**
- **Made by the service** (`createSlug` in `slug.service.js`), never sent by the client (stripped by Zod). Not a model hook: save hooks do not run on update queries (same reasoning as password hashing in P2-T01), and when a slug is made is a business rule.
- **`slugify(text, { lower: true, strict: true })`.** Without `strict`, characters such as `'`, `(` and `.` stay in the slug (`men's-shoes`). Letters from other alphabets are transliterated (Arabic `ض` -> `dh`); characters slugify does not know are dropped, so the slug can be `""` (for example `鞋子`): the service answers `400` with a message about the name.
- **Two different names with the same slug** (`Men Shoes` and `Men Shoes!`) -> `409` from the unique slug index. Rejected: a numeric suffix (`men-shoes-2`), which needs a retry loop on `11000`. Revisit for products (P3-T02), whose titles repeat more often.
- **The slug never changes after creation** (stable URLs: shared links, bookmarks and search results keep working). `immutable: true` in the model: Mongoose silently drops it from any update. Rejected: following the name (every rename breaks old links) and keeping `oldSlugs` with redirects (too much for the MVP). Cost accepted: after a rename the slug may not match the name, and a new category cannot take the old slug (`409`).
- **Shape:** `SLUG_REGEX` (`^[a-z0-9]+(?:-[a-z0-9]+)*$`), used by the schema `match` (last line of defence) and by the public `:slug` param. The param also has `SLUG_MAX = 100` (higher than the name limit because slugify can turn one character into several; a practical limit, not a documented rule). Both moved to `slug.constants.js` and `SLUG_MAX` raised to `200` in P3-T02.

**Update: `PATCH /admin/categories/:id`**
- Body: `name`, `description`, `isActive`, all optional, at least one (`400`, checked after unknown keys are stripped, so `{ "slug": "x" }` is empty too). Schema built from `createCategorySchema.partial().shape` plus the overrides, with `.refine` last (Zod 4 throws if `.extend`/`.pick`/`.omit` change keys of a schema that has refinements).
- **`description: null` removes it** (JSON Merge Patch, same as P2-T09); `""` -> `400`, so there is one way to remove. On create, an empty description is simply not stored.
- **`isActive`**: a real boolean only (`"false"` -> `400`); this is how a category is hidden and shown again.
- **One query:** the service splits the changes into `$set` (values) and `$unset` (nulls) and calls `findByIdAndUpdate` with `returnDocument: 'after'` and `runValidators: true`. A field never appears in both operators (MongoDB refuses that update); `null` is never sent to `$set` (it would be stored); `undefined` is never used (Mongoose drops it, so the field would stay). Empty `$set` / `$unset` are no-ops since MongoDB 5.0. A new object is built instead of deleting keys from `req.validated.body`.
- Duplicate name -> `409` (index); unknown id -> `404`; malformed id -> `400`. Same value as now -> `200` (no `409`: category edits are not audited, so a repeated PATCH is harmless).

**Delete: `DELETE /admin/categories/:id`**
- **Hard delete**, for a category made by mistake. Hiding is `PATCH { isActive: false }`, so each endpoint does one thing. P3-T02 adds the guard: a category with products -> `409` (only products reference a category; carts and orders reference variants).
- Rejected: DELETE as a soft delete (the P3-T02 rule would mean nothing, and DELETE would not do what it says) and "delete if empty, hide otherwise" (one endpoint with two outcomes).
- **Response: `200` with `data: null`**, the one response shape of the API (JSend uses `data: null` for a delete). A `204` cannot carry a body.

**Public reads (no token)**
- `GET /categories`: active categories only, paginated (P2-T05 convention), response `{ categories }` + `meta`. **Sorted by name A -> Z with `CATEGORY_NAME_COLLATION`**: without it MongoDB compares bytes and every capital letter comes before every small one (`Zebra` before `apple`). Names are unique under the same collation, so there are no ties and no tie-breaker is needed. Exception to the P2-T05 "newest first" default: that default is for staff lists. Rejected for now: an admin-set `sortOrder` field.
- `GET /categories/:slug`: filter `{ isActive: true, slug }` in one query; hidden and unknown give the same `404` and message. Malformed slug or longer than `SLUG_MAX` -> `400` before any database work (like a malformed `:id`).
- **Public fields only** (`.select('name slug description')`, plus `_id`): an allow-list, so a new internal field never reaches shoppers by accident. The same filter and field list are shared constants in the service. Staff responses show the whole document; `__v` is hidden from every response by a `toJSON` transform (as on User).
- **Known and accepted:** no index serves the active filter plus the name sort, so MongoDB sorts in memory. Fine for a few dozen categories; an index `{ isActive: 1, name: 1 }` with the same collation would serve it if the list ever grows.

**Not done here**
- Category changes are not audited (the audit log is for money, stock, roles, coupons and order status).

### Products and variants, create product (P3-T02)
Agreed with the learner (the mentor's suggestions, accepted). The learner wrote the first version of the service, controller and routes and fixed them after review; at the learner's request the mentor wrote the models, the constants, the validation schema, the transaction and audit step, the category delete guard, the final review fixes, the comments and this section. Sources through Context7: Mongoose docs (`schematypes.md` "Number validators"; `populate.md`; `guide.md` `_id: false`; `transactions.md` "Getting Started" and "Note About Parallelism in Transactions"; `lib/model.js` `Model.create()` (array form for options, `ordered: true` with a session and several documents, Mongoose 9); `types/connection.d.ts` `Connection#transaction()`), MongoDB Manual ("Unique Indexes", "Missing Document Field in a Unique Single-Field Index"; "Unique indexes and schema validation" tutorial for compound indexes), Zod 4 docs (zod.dev/api: `z.httpUrl()`, `z.int()`, `.toUpperCase()`; zod.dev/packages/zod: `.superRefine()` deprecated in favour of `.check()`). Package versions: mongoose 9.12, zod 4.6.

**Models (`product.model.js`, `variant.model.js`)**
- Variants in their own collection (P1-T08). `initialStockSet` is not added yet: it is decided in P3-T05 (fields come with the task that uses them, P2-T01).
- **Product:** `title` (2-100), `slug` (unique, `immutable`, `SLUG_REGEX`, at most `SLUG_MAX`), `description` (optional, max 2000), `categoryId` (`ref: 'Category'`, indexed), `images` (URL strings, at most 10, the URL format checked by Zod), `attributes`, `isActive`, timestamps. Limits in `product.constants.js`, shared with Zod.
- **Attributes: an array of `{ name, value }`** (both strings, no `_id`, at most 20): facts shared by every variant ("Material": "Leather"), shown on the product page. Size and color are not attributes: they belong to each variant. Rejected: a free object/Map (the staff would invent the keys, harder to validate) and postponing (the task lists attributes in the body, and P3-T03 edits them).
- **Variant:** `productId` (`ref: 'Product'`, `immutable`: a variant never moves), `sku`, `size`, `color`, `price`, `stock`, `isActive`, timestamps.
- **SKU shape: `SKU_REGEX` (`^[A-Z0-9]+(?:-[A-Z0-9]+)*$`), at most 40**, trimmed and uppercased before validation (schema setter and Zod), unique index. One shape, so `SNK 42`, `SNK_42` and `SNK-42` cannot be three SKUs for one item; uppercase storage makes the plain unique index case-insensitive (no collation needed). Rejected: any text after trim and uppercase.
- `size` and `color`: optional, trimmed, lowercase (so `Black` = `black`). `""` is never stored: the unique index treats a missing field as `null` but `""` as a value, so the two would count as different sizes.
- **Integers:** Mongoose `Number` has only `min`/`max`, no integer check, so `price` and `stock` have a `Number.isInteger` validator. `price >= 1`; `stock >= 0`, default `0`.
- **Indexes:** product `slug` unique, `categoryId`; variant `sku` unique, `{ productId, size, color }` unique (also serves "all variants of a product"; a product can have only one variant without a size, since a missing field is indexed as `null`).
- **Slug rules shared:** `SLUG_REGEX` and `SLUG_MAX` moved from `category.constants.js` to `slug.constants.js`, next to `slug.service.js`, so products do not import category files. `SLUG_MAX` raised from `100` to `200` (twice the longest title) so a stored product slug can always be fetched by `GET /products/:slug` (P3-T08).

**Endpoint: `POST /api/v1/admin/products` (admin, catalog manager, `product.admin.routes.js`)**
- Guard set once with `router.use()`, as for categories. Response `201` with `{ product, variants }`.
- **Validation (`createProductSchema`):** `title` (trimmed, a letter or digit required, like category names), `description` (optional; empty -> not stored), `categoryId` (ObjectId), `images` (`z.httpUrl()`: `http`/`https` with a real domain only; `z.url()` also accepts `mailto:` and `javascript:`), `attributes`, `variants` (1 to `PRODUCT_VARIANTS_MAX` = 50). Per variant: `sku` (trim, uppercase, then regex), `size`/`color` (empty -> not sent), `price` (`z.int()`, `>= 1`: `99.5` and `"100"` -> `400`).
- **`stock` in a variant -> `400`** with "Stock cannot be set here; use an inventory adjustment" (`z.never().optional()`): `z.object` would silently strip it and the staff would think the stock was set. Rejected: `.strict()` on the variant (generic "Unrecognized key" message, and it departs from the strip rule of P1-T06).
- **The same SKU or the same size+color twice in one body -> `400`** (`.check()` on the array, the issue path points at the repeated variant, for example `variants.1.sku`), before any database work. The unique indexes stay the guard against existing SKUs (`409`). Rejected: leaving it to the index (a generic message for an input mistake).
- **Category:** unknown -> `404` "Category not found"; inactive -> `409` (exists, wrong state; staff are trusted to know it is hidden). Checked by the service: MongoDB does not check a `ref`.
- **Duplicate product slug -> `409`**, same rule as categories (no numeric suffix: inside a transaction a `11000` aborts everything, so a retry would have to rerun the whole transaction). The service turns this one into "A product with a similar title already exists; change the title", because the staff never send a slug. A duplicate SKU keeps the global message ("A record with this sku already exists.").
- **One transaction** (`mongoose.connection.transaction()`) for the product, the variants and the audit entry: all saved or none. Without it a duplicate SKU on the second variant left a product without (some of) its variants. The category check and the slug stay outside (reads only). Rules: every write gets `{ session }`; one write after another (no `Promise.all`: parallel operations on one session are not supported); no `catch` inside the callback (the thrown error aborts the transaction; catching it would commit half the work); the callback may run again on a retryable error, so it has no side effects. `Product.create([doc], { session })` (array form for options); `Variant.create(docs, { session, ordered: true })` (required by Mongoose 9). Rejected: compensating deletes (a crash in between leaves garbage) and checking SKUs first (check-then-act race). Atlas is a replica set, so transactions are available.
- **Audit: one entry `product.created` on `Product`**, `after` = `title`, `categoryId`, `variants: [{ variantId, sku, price }]`, no `before` (the product did not exist), written in the same transaction. A variant's price history stays complete: its first `variant.price_changed` (P3-T04) holds the initial price as `before`. Rejected: one `variant.created` entry per variant. This closes the P2-T10 gap (change saved, audit failed) for this operation.

**Category delete guard (`deleteCategory`)**
- A category with at least one product -> `409` "Category still has products; hide it instead (isActive: false)". `Product.exists({ categoryId })` (stops at the first match, served by the `categoryId` index), before the delete.
- **Known and accepted:** check-then-act between staff actions: a category deleted between `createProduct`'s category check and its transaction, or a product created while the category is being deleted, can leave a product pointing to a missing category. Staff only, rare; revisit if it ever happens.

### Update and delete products (P3-T03)
Agreed with the learner (the mentor's suggestions, accepted). The learner wrote the routes, controllers and the first `updateProduct`/`deleteProduct`; at the learner's request the mentor wrote `updateProductSchema`, rewrote `deleteProduct`, added `ensureActiveCategory` and `buildMergePatchUpdate`, wrote the comments and this section. Sources through Context7: Mongoose docs (`validation.html` "Update Validators" and "Update Validators Only Run For Some Operations"; `guide.html` "option: strictQuery" (default `false` since Mongoose 7); `api/mongoose.html` `omitUndefined()` (a filter value `undefined` is treated as `null`); `api/model.html` `findOneAndDelete`; `transactions.html` and `api/connection.html` `Connection#transaction()` (retries on retriable errors)), Zod 4 docs (zod.dev/api: `.partial()`, `.omit()`, `.refine()` and `when`, `.safeExtend()`), MongoDB Manual ("Production Considerations": "In-progress Transactions and Write Conflicts").

**Endpoint: `PATCH /api/v1/admin/products/:id` (admin, catalog manager)**
- **Body (`updateProductSchema`):** `title`, `description`, `categoryId`, `images`, `attributes`, `isActive`, all optional, at least one (`400`). Built from `createProductSchema.partial().shape` plus overrides, `.refine` last (same pattern as `updateCategorySchema`).
- **`description: null` removes it; `""` -> `400`** (one way to remove, as for categories).
- **`images` and `attributes` replace the stored array as a whole** (JSON Merge Patch replaces arrays). `[]` empties it; `null` -> `400`. One meaning only, and the count limits still apply in the model, because a whole array is written with `$set` (update validators do not check the array itself for `$push`). Rejected: add/remove fields (`addImages`, `removeImages`): more fields and rules, and `$push` skips the count validator.
- **`variants` in the body -> `400`** "Variants cannot be changed here; use the variant endpoints" (`z.never().optional()`), same reason as `stock` on create: a stripped key would give `200` and the staff member would think a price changed. Price changes go through P3-T04, where they are audited. Rejected: strip silently (P1-T06 default).
- `slug` is stripped (immutable, P3-T01): **renaming keeps the slug**. `isActive: false` hides the product; its variants are not touched (purchasable rule, P1-T08).
- **Category:** checked only when `categoryId` is sent (`ensureActiveCategory`, shared with `createProduct`): unknown `404`, hidden `409`. A product whose current category was hidden later can still be edited.
- One `findByIdAndUpdate` with `buildMergePatchUpdate(changes)`, `returnDocument: 'after'`, `runValidators: true`. Unknown id -> `404`. Same value as now -> `200`. **Not audited**, like category edits (prices live on variants).

**Endpoint: `DELETE /api/v1/admin/products/:id` (admin, catalog manager)**
- **Hard delete of the product and all its variants, in one transaction, with a `product.deleted` audit entry.** For a product made by mistake (its slug is otherwise taken forever). Hiding is `PATCH { isActive: false }`, so each endpoint does one thing (same rule as categories).
- **Refused (`409`) while any variant has stock `> 0`:** units must never disappear without an audit entry. Bring the stock to `0` with an inventory adjustment (P3-T05) first, or hide the product.
- **Orders are safe:** order items keep snapshots of title, SKU and price (P1-T08).
- **Everything inside the transaction, reads included:** product (`404`), its variants, the stock check, `Variant.deleteMany`, `Product.deleteOne`, `recordAudit`, each with the session, one after the other. If a stock adjustment changes a variant after our read, our delete gets a write conflict and `transaction()` reruns the callback with fresh data; if it comes after our delete, it waits until we commit and then finds no variant. So the check cannot act on an old value.
- **Audit:** `before` = `title`, `slug`, `categoryId`, `variants: [{ variantId, sku, price }]` (same shape as `product.created`), no `after`. After the delete it is the only trace of the product.
- Rejected: DELETE as a soft delete (the same as PATCH, and DELETE would not do what it says); no DELETE at all (a mistaken product stays forever and keeps its slug).
- **Known and accepted:** a variant added to this product (P3-T04) at the same moment as the delete is not covered by the transaction's read and can be left behind. Staff only, rare.

**Code**
- `buildMergePatchUpdate(changes)` in `common/utils/` (new folder: generic helpers that belong to no module): returns `{ $set, $unset }` (value -> `$set`, `null` -> `$unset`, `undefined` skipped). Used by `updateCategory` and `updateProduct`; P3-T04 (variant `size`/`color` removal) will use it too.
- Service functions that write an audit entry take the actor first: `createProduct(actor, data)`, `deleteProduct(actor, id)`.

**Revisit in later tasks**
- **P4 (cart):** a cart line may point to a deleted variant; the cart treats it as unavailable.
- **P5 (orders):** cancelling an order puts stock back on its variants, so the delete guard must also refuse while an order that can still be cancelled (`pending`, `accepted`, `packing`) holds one of these variants. Done in P5-T05.

### Variant management (P3-T04)
Agreed with the learner (the mentor's suggestions, all seven accepted). The learner wrote the first `createVariant`, the create controller and route, and moved the variant schema; at the learner's request the mentor finished `createVariant`, wrote part 2 (`updateVariant`, its schema, controller and route), the shared validators, the `address` refactor, the comments and this section. Sources through Context7: Mongoose docs (`api/model.html` `Model.create()` (array form for options), `Model.findOneAndUpdate()` (`returnDocument` default `'before'`, `session` option); `tutorials/findoneandupdate.html` (`new`/`returnOriginal` deprecated in favour of `returnDocument`); `validation.html` "Update Validators"), MongoDB Manual ("Production Considerations": "In-progress Transactions and Write Conflicts", "In-progress Transactions and Stale Reads"; "Unique Indexes and Schema Validation": the duplicate key lists every key of a compound index, missing ones as `null`), Express docs (`Router()` `mergeParams`, default `false`), Node.js docs ("ECMAScript modules", "Mandatory file extensions").

**Code layout**
- **`variant.validation.js`, `variant.service.js`, `variant.controller.js`**; the routes stay in `product.admin.routes.js` (`/:id/variants`, `/:id/variants/:variantId`): the URL is under a product, so `:id` reaches them without `mergeParams`, and the router's guard covers them. Rejected: everything in the `product.*` files (`product.service.js` keeps growing, and P3-T05 adds more variant code); a separate `variant.admin.routes.js` mounted at `/admin/products/:id/variants` (needs `Router({ mergeParams: true })`, a second guard, two route files for one URL tree).
- `createVariantSchema` (one variant) lives in `variant.validation.js`; `product.validation.js` imports it for its `variants` array. The import goes one way only (product -> variant).
- **`optionalText` and `clearableText` moved to `common/validators/`**: product, variant and address schemas use them, and keeping `optionalText` in `product.validation.js` would have made a circular import with `variant.validation.js`. `optionalText` turns `""` into "not sent" (create); `clearableText` accepts `null` to remove and refuses `""` (PATCH). Both take `{ lowercase }`. The address copies were replaced in their own `refactor:` commit.
- The `catalog` folder stays flat (prefix per entity). Revisit subfolders at the end of Phase 3 if it grows past ~25-30 files.

**Endpoint: `POST /api/v1/admin/products/:id/variants` (admin, catalog manager)**
- Body = `createVariantSchema` (`sku`, `size`, `color`, `price`; `stock` -> `400`). `productId` comes from the path only. Stock starts at `0` (schema default); a new variant is active. `201` with `{ variant }`.
- **A hidden product accepts new variants:** staff can prepare a product hidden and show it when ready; the purchasable rule keeps it unsold. Rejected: `409` (forces showing an unfinished product).
- Product check outside the transaction with `Product.exists()` (unknown -> `404`). Inside would not help: a read in a transaction can return old data, and only writes to the same document conflict. The P3-T03 "known and accepted" gap (a variant added while its product is deleted) still applies.
- **Audit: `variant.created` on `Variant`**, `after` = `productId`, `sku`, `price`, in one transaction with the create. So every price in the system has a trace (who set it and when), like `product.created`. Rejected: no entry (the first price of a later variant, and who set it, would be missing from the log).
- Duplicate SKU -> `409` with the global message. **Duplicate size+color -> `409` "This product already has a variant with the same size and color"**: the compound index's `keyValue` starts with `productId`, so the global handler would name `productId`. `translateDuplicateSizeColor` (in `variant.service.js`, used by create and update, outside the transaction) recognises it by `keyValue.productId`, which only this index has.

**Endpoint: `PATCH /api/v1/admin/products/:id/variants/:variantId` (admin, catalog manager)**
- **Body (`updateVariantSchema`):** `price`, `size`, `color`, `isActive`, all optional, at least one (`400`). Built from `createVariantSchema.partial().shape` plus overrides, `.refine` last. `stock` -> `400` (kept by `.partial()`).
- **SKU is immutable:** `sku` in the body -> `400` "SKU cannot be changed; create a new variant and hide this one instead" (`z.never()`), and `immutable: true` in the model (last line of defence, like `slug`). Why: the SKU names the item in audit entries, order snapshots, warehouse labels and reports; a new SKU would split one item's history in two. Rejected: strip silently (`200`, and the staff member thinks it changed); editable SKU.
- **`size` / `color`: `null` removes (`$unset`), `""` -> `400`** (`clearableText`, same rule as `description`). Removing can collide with another variant of the product -> `409` with the size+color message. Rejected: no removal (a wrong size could only be fixed with a new variant).
- **Scoped by the parent:** `findOne({ _id: variantId, productId })`. A variant of another product, an unknown variant and an unknown product all give the same `404` "Variant not found". A hidden product can be edited.
- **Read, update and audit in one transaction.** The update targets the document just read, so if another request changes it in between, our update gets a write conflict and `transaction()` reruns the callback with fresh data: the `before` in the log is always the price really replaced (same protection as `deleteProduct`). `findOneAndUpdate` with `buildMergePatchUpdate(changes)`, `returnDocument: 'after'`, `runValidators: true`, `session`. Rejected: `returnDocument: 'before'` (the response needs the new document); a conditional update on the read price with `409` (the staff member retries for nothing); read then update without protection (two editors at once write a wrong `before`).
- **Audit: `variant.price_changed` on `Variant`**, `before: { price }`, `after: { price }`, only when `price` is sent **and** differs. The same price, or changes to other fields only, write nothing and answer `200`. Rejected: `409` like role changes (the PATCH may carry other real changes); an entry anyway (noise). Size, color and `isActive` changes are not audited (not money).
- `200` with `{ variant }` (the document after the update).

**Revisit in later tasks**
- **P3-T05:** stock adjustments are variant code: they go in `variant.*` (or their own files) under the decision taken there.
- **P3-T06:** closed. The list computes prices at read time (no denormalized min/max price), so `createVariant` and `updateVariant` need no change.

### Inventory adjustments (P3-T05)
Agreed with the learner (the mentor's suggestions; the four part-1 decisions accepted explicitly, the two part-2 decisions taken by the mentor when the learner asked them to finish the task). At the learner's request the mentor wrote the whole task, the comments and this section, and explained `$inc`, the read-modify-write race and the guards in `docs/current-task.md` and in the chat. Sources through Context7: MongoDB Manual ("Atomicity and Transactions": single-document atomicity, "include the expected current value in the update filter"; `$ne`: "This includes documents that do not contain the field"), Mongoose docs (`validation.html` "Update Validators Only Run For Some Operations": not `$inc`), Zod 4 docs (zod.dev/api: `z.enum()` with an enum-like object, `z.int()` safe-integer range). RFC 8259 section 6 (a JSON number has no leading `+`).

**Code layout**
- **Own files: `stockAdjustment.validation.js`, `stockAdjustment.service.js`, `stockAdjustment.controller.js`, `stockAdjustment.admin.routes.js`** in `catalog`. The router is mounted at `/admin/variants` in `routes.js` and sets `authenticate, authorize(ADMIN, CATALOG_MANAGER)` once with `router.use()`. Why: the URL is under the variant, not the product, so it cannot live in `product.admin.routes.js`; the resource is called `stock-adjustments`; its rules have nothing in common with editing a variant. Rejected: `variant.*` files with a `variant.admin.routes.js` (confusing next to the variant routes in `product.admin.routes.js`, and `variant.service.js` keeps growing); moving the URL under `/admin/products/:id/variants/:variantId` (changes the task's contract, and the staff member would need a product id to change stock). `catalog` now has 23 files: revisit subfolders at the end of Phase 3.
- **`STOCK_REASONS` and `AUDIT_NOTE_MAX` in `auditLog.constants.js`**: the AuditLog schema needs the reasons for its enum, and `audit` imports no business module (P2-T10). `catalog` imports them (the allowed direction).

**Endpoint: `POST /api/v1/admin/variants/:variantId/stock-adjustments` (admin, catalog manager)**
- **Body:** `change` (`z.int()`, not `0`: `0`, `1.5`, `"20"` -> `400`), `reason` (`z.enum(STOCK_REASONS)`: missing or unknown -> `400`), `note` (optional, at most `AUDIT_NOTE_MAX` = 500, `""` not stored). `initial_stock` with a change `<= 0` -> `400` (`.refine` on the object, path `change`; Zod skips it while any field has a type error, so it can appear on the client's next try: accepted). A body with `+20` is not JSON and is refused by `express.json()` (`400`).
- **One atomic conditional update** (`findOneAndUpdate` with `$inc`): every rule that depends on the variant's current state is a condition in the filter, checked by MongoDB at the moment of the write. Never read the stock in JavaScript and decide there (read-modify-write race: two requests both see 3 and both take 2). Stock going out: `stock: { $gte: -change }` (stock + change >= 0); coming in needs no stock condition.
- **No `runValidators`**: update validators never run on `$inc`, so the schema's `min: 0` cannot help. The filter is the only guard against negative stock.
- **`null` result -> a follow-up read picks the answer** (`explainRefusedAdjustment`): unknown variant `404`; otherwise `409` with the reason (initial stock already set / set the initial stock first / not enough stock). The write already failed, so the read decides nothing; the success path has no extra read. Each check looks at the field its filter condition is about (not at the reason alone), so the message stays right for a caller that skips Zod (the seed). **Known and accepted:** in a rare race the variant can change between the refused write and this read (a transaction with read concern `"local"` may, but need not, read from its snapshot: MongoDB Manual, "Transactions and Read Concern"); the data stays right, only the message could be the less precise one. Rejected: read first then the conditional update (an extra read on every success, and it looks like the read is the guard); `409` for every case (the task wants `404` for an unknown id).
- **One transaction for the update and its audit entry**: the audit log is the stock ledger (P1-T08), so a stock change without its entry would leave the ledger wrong. Concurrent adjustments of one variant get a write conflict and `transaction()` retries with fresh data. Rejected: update then audit without a transaction (the P2-T10 gap, closed now that transactions are known).
- **`before` = `after - change`** (`returnDocument: 'after'`): exact, because the update is one atomic step; no read first. Rejected: `returnDocument: 'before'` (the response needs the new document); reading first (read-then-write).
- **Audit entry:** `variant.stock_adjusted` on `Variant`, `before: { stock }`, `after: { stock }`, `reason`, `note`, `meta: { change }`, the actor. A refused adjustment writes nothing (the transaction is aborted).
- A hidden variant, or one of a hidden product, can be adjusted (stock is prepared before showing, same rule as adding a variant).
- **Response `200` with `{ variant }`**, including the new `stock` and `initialStockSet`. `200`, not `201`: no adjustment document is created; the entry lives in the audit log.

**Initial stock**
- **A flag `initialStockSet` on the Variant** (Boolean, default `false`), checked **and** set in the same conditional update: filter `initialStockSet: { $ne: true }`, update `$set: { initialStockSet: true }` next to the `$inc`. Of two `initial_stock` requests at the same moment only one matches; the other gets `409`. `{ $ne: true }`, not `false`: variants saved before P3-T05 have no such field in the database (a Mongoose default is not written into old documents), and `$ne` also matches a missing field. Rejected: looking for an earlier entry in the audit log (a check in another collection, safe only through a write conflict inside the transaction, invisible in the code, and `catalog` would depend on reading the log); a unique partial index on the audit log (a catalog rule inside a general collection).
- **Every other reason requires the initial stock first** (filter `initialStockSet: true`) -> `409` "Set the initial stock first". So every variant's stock history starts with its `initial_stock` entry, the flag means exactly what its name says, and the task's rule ("no previous adjustment") holds by construction. Rejected: any adjustment sets the flag (closer to the task's wording, but the flag would need another name and a history could start with any reason).
- The flag is never sent by a client: the variant create and update schemas strip unknown keys.

**Revisit in later tasks**
- **P5-T02/T05:** order lines use the same conditional `$inc` (`stock: { $gte: quantity }`) inside the order's transaction, and write `variant.stock_adjusted` entries with `order_placed` / `order_cancelled` and `meta: { change, orderId }`. Those two reasons are added to `STOCK_REASONS` then, and the request body must accept the manual reasons only.
- **P7-T03 (low-stock report)** reads `stock`; **P7-T05 (seed)** calls `adjustStock` with `initial_stock`.

### Public product listing (P3-T06)
Agreed with the learner (all the mentor's suggestions accepted: five for part 1, seven rules for part 2). Aggregation was new to the learner: the mentor taught each stage in `docs/current-task.md` on a restaurants/meals example; the learner wrote the validation, controller, routes, the `distinct` step and the first `$match`/`$lookup`; at the learner's request the mentor wrote the rest of `listActiveProducts`, all of part 2, the review fixes, the comments and this section. Sources through Context7: Mongoose docs (`api/model.html` `Model.aggregate()` and `queries.html` "Versus Aggregation": pipelines are not cast, results are plain objects; `Model.distinct()`), MongoDB Manual (`$lookup` concise correlated subquery (5.0+) and "Performance Considerations"; `$facet` "Behavior" and "Index Use"; `$count` "Behavior": no document for an empty input; `$min`/`$max` expression with one array operand; `$first` array expression (`null` for an empty or missing array); `$addFields`; projection inclusion/exclusion; "Query an Array of Embedded Documents" and `$elemMatch`), Express 5 API (`query parser` setting, default `"simple"`), Node.js `querystring.parse` (repeated keys become an array), Zod 4 docs (`z.coerce.boolean()` uses `Boolean(input)`, so `"false"` is `true`; `z.stringbool()`; `z.enum`, `z.literal`, `.refine` with `path`).

**Endpoint: `GET /api/v1/products` (public, `catalog/product.routes.js`)**
- Own public router file, mounted at `/products` next to `/categories`; no guard. Same split as categories (`product.routes.js` public, `product.admin.routes.js` staff); P3-T08 adds `/:slug` here.
- Response `{ products }` + `meta` (P2-T05 convention). A card: `_id`, `title`, `slug`, `image` (first image or `null`), `minPrice`, `maxPrice` (always both, equal for one price), `inStock`. No stock numbers (same rule on the product page, P3-T08).

**Price and stock: computed at read time (aggregation), not denormalized**
- One aggregation on Product: `$match` (active product in a listable category) -> `$lookup` (the product's active variants, `price` and `stock` only) -> `$match` (at least one variant, or one meeting the filters) -> `$addFields` (`minPrice`, `maxPrice` from `'$variants.price'`; `inStock` = the highest stock `> 0`) -> `$sort` -> `$facet` (page with `$skip`/`$limit`/`$project`, and `$count`).
- Why: one source of truth (the variant), so the list can never show an old price; no sync code. A copy on the product would have to be updated by `createProduct`, `createVariant`, `updateVariant` (price and `isActive`), `adjustStock` and, later, order placement and cancellation (P5); one forgotten path and the list lies silently. The catalog is small in the MVP. Denormalization is practised in P8-T03 (rating average).
- Cost accepted: sorting (and the price sort above all) cannot use an index, because the fields are built inside the pipeline; every request reads the variants of every product that passes the first `$match`. Revisit (denormalized `minPrice`/`maxPrice`/`inStock` or a materialized view) if the catalog grows.
- Rejected: denormalized `minPrice`/`maxPrice`/`inStock` on Product (simple indexed reads, five or more write paths to keep in sync, `inStock` changing with every order).

**Rules**
- **A product without an active variant is not listed:** nothing to buy and no price to show (the task: "considering only active variants"). Rejected: listing it with `minPrice: null` (an extra case for the client and for the price filter and sort).
- **Inactive categories: their ids are read first** (`Category.distinct('_id', { isActive: true })`), then `$match` on `categoryId: { $in }` as the first stage, so it can use the `categoryId` index and drop products before the costly `$lookup`. Rejected: a second `$lookup` on categories (one more join per product, filtering later). Accepted: two round trips, and a category hidden between them can show for that one read.
- **The total comes from `$facet`**, not `countDocuments`: part of the filter (active variants, price, stock) is computed inside the pipeline, and both `$facet` branches receive exactly the same documents. `$count` returns nothing for no input, so the service turns `[]` into `0`. Rejected: a second aggregation in `Promise.all` (the `$lookup` runs twice).
- **The output is a `$project` allow-list**: aggregation results are plain objects, so the model's `toJSON` (which hides `__v`) does not run.
- **Values in the pipeline must already have the right type**: Mongoose does not cast an aggregation (a string id would match nothing). The ids come from the database and the prices from Zod as numbers.

**Filters and sort (part 2, all optional)**
- **Express 5 "simple" query parser kept; flat names** (`minPrice`, `maxPrice`, not `price[gte]`). Every value is a string; a repeated key becomes an array and is refused by Zod (a string is expected). Rejected: the "extended" (`qs`) parser, which lets clients send nested objects nobody needs here.
- **`category` (slug):** shape checked by `slugSchema` (malformed -> `400`). Unknown or hidden -> `200` with an empty list (a filter narrows the list; an empty result is not an error, and a hidden category cannot be told apart from an unknown one). The service skips the aggregation when no category can be listed. Rejected: `404`.
- **`minPrice` / `maxPrice`:** integer piasters, at least `1` (`positiveIntFromQuery`), so `""` and `0` are `400` instead of slipping through as `0` (`Number("")` is `0`); `minPrice > maxPrice` -> `400` (`.refine`, path `minPrice`). To filter nothing, the client leaves the param out.
- **Meaning of the price filter: at least one active variant priced inside the range**, checked with `$elemMatch` so the **same** variant meets both bounds. Without it, a product with variants at 1200 and 1500 would pass 1300-1400 (one element per bound). The filter runs **after** the `$lookup`, never inside it, so the card still shows `minPrice`/`maxPrice` of all active variants. Rejected: the product's min and max inside the range (hides a product that has a matching variant); filtering inside the `$lookup` (wrong card prices).
- **`inStock` with a price range: the same variant** must be in the range and have stock (`stock: { $gt: 0 }` in the same `$elemMatch`): the shopper wants something they can buy at that price.
- **`inStock` accepts `"true"` only** (`z.literal('true')`, turned into `true`). `z.coerce.boolean()` was rejected because `Boolean("false")` is `true`; `false` would only be a second way to say "no filter" (same idea as `isDefault: true` on addresses). Rejected: `z.stringbool()` with `false` meaning "no filter".
- **`sort`: `newest` (default), `price`, `-price`**, from the `PRODUCT_SORTS` allow-list in `product.constants.js`: one object is both the Zod `z.enum` (anything else, for example `sort=password`, is `400`) and the `$sort` stage. **Both price sorts use `minPrice`**, the "from" price on the card. `_id` is the last key of each sort, as a tie-breaker, so pages stay stable.

**Code**
- `common/validators/positiveIntFromQuery.js`: moved out of `paginationSchema.js` (now used by pagination and the price filters).
- `catalog/slug.validation.js`: `slugSchema(label)`, the client-side slug rule (`SLUG_MAX` + `SLUG_REGEX`), used by `?category=` and by `slugParamsSchema` (moved here in P3-T08, for `GET /categories/:slug` and `GET /products/:slug`). Products never import category files for it.
- `product.service.js`: `findListedCategoryIds(categorySlug)` and `buildVariantConditions({ minPrice, maxPrice, inStock })` (private), `listActiveProducts(query)`.

**Revisit in later tasks**
- **P3-T07 (search), done:** `$search` is the first stage of this pipeline when `q` is sent, and `sort` has a fourth value, `relevance`, which is the default with `q`. See "Product search (P3-T07)".
- **P3-T08, done:** the product page follows the same purchasable rule as this list. See "Product page and staff product reads (P3-T08)".

### Product search (P3-T07)
Agreed with the learner in chat: they accepted the search rules (title only, 1 to 100 characters), delegated the choice of the search tool to the mentor ("see which is better and do it"), and asked the mentor to implement the relevance sort with both proposed rules. At the learner's request the mentor wrote all the code, comments and this section. Sources through Context7 and mongodb.com/docs: MongoDB Manual ("Text Search": `$search` is recommended over `$text`; `$meta` `searchScore`; `$sort`; `$match` "Filter Data on Atlas"; `$facet` "Behavior"), MongoDB Search docs (`$search`, `compound`, `text`, `autocomplete`, "Query Performance", "What is a search score?"), Mongoose docs (`guide.html` `autoSearchIndex`; `atlas-search.html`) and the installed Mongoose 9.12.3 source (`Model.init`), Zod 4 docs (`.refine` with `path`, `.transform`).

**Tool: MongoDB Search (`$search`), not `$text` and not a regex**

| The shopper types | Title | `$search` (our index) | `$text` index | regex on the title |
|---|---|---|---|---|
| `shoes` | Leather Shoe | found (word root) | found (word root) | not found |
| `snea` | Leather Sneakers | found (word beginning) | not found (whole words only) | found |
| `runner air` | Air Runner | found | found | not found (other order) |

- Why: it is the only one of the three that covers every row; it gives each product a score (needed for the relevance sort); and the MongoDB docs recommend it over `$text`. The project already runs on Atlas, so nothing new is installed.
- The text of the shopper is read as **words**, never as a pattern, so there is no regex injection or ReDoS and nothing to escape (unlike the email search of P2-T05). `.*` and `(` are not words.
- Cost accepted: the search needs a server with MongoDB Search. Atlas has it; a plain local MongoDB needs it installed separately. A new or renamed product is searchable only after the index catches up (a short delay). Free (M0) clusters allow at most 3 search indexes; this uses one.

**Index: `product_title_search` (in `product.model.js`)**
- **The title only** (`dynamic: false`). The shopper sees the word they typed on every card, so they understand why it is there. Rejected: title and description (a sock described as "perfect with your running shoes" would come up for `shoes`). The category name is not stored in the product, so "Air Runner" in Men Shoes is not found by `q=shoes`; the category filter covers that.
- **The title is indexed in two ways:** `string` with `lucene.english` (whole words reduced to their root: singular and plural) and `autocomplete` with `edgeGram`, `minGrams: 3` (the beginnings of each word). Neither replaces the other: beginnings do not know that "shoes" is "shoe", and roots do not know that "snea" starts "sneakers". From 3 letters, because 1 or 2 letters would match too much and make the index bigger. Rejected: `nGram` (pieces from the middle of a word too): a much bigger index for little gain.
- **`autoSearchIndex: true`:** Mongoose creates the index when the app connects. The Mongoose docs advise managing search indexes by hand in production; fine for this project, revisit before a real deployment.
- **Two silent failures to know:** a `$search` on a missing or misspelled index returns **no results, not an error**, and Mongoose swallows a failed automatic creation. So the name is one constant used by the model and the service, and the first thing to check when every search is empty is Atlas > Search indexes. Mongoose never updates an existing search index: after changing the definition, edit or delete it in Atlas.

**Query rules**
- **`q` is optional, trimmed, 1 to 100 characters** (`PRODUCT_SEARCH_MAX` = the longest title). Empty or spaces only -> `400`, same rule as an empty `minPrice`: to search for nothing, leave the param out. Rejected: treating an empty `q` as "no search" (a different rule from the other filters).
- **Several words: any of them is enough**, and the relevance sort puts products with more of them first. Rejected: requiring every word (one extra or misspelled word would give an empty page).
- **`q` works with every P3-T06 filter, sort and page.** `$search` must be the first stage, so it goes before the first `$match`; the other stages do not change, and `$facet` counts only what reached it, so `total` is right by itself. Without `q` the pipeline is exactly the P3-T06 one.
- **Hidden products, categories and variants are still filtered by the `$match` stages after the search.** MongoDB Manual: a `filter` inside `$search` is faster than a `$match` after it. Not done: `isActive` and `categoryId` would have to be in the search index too, and the "what may be listed" rule would live in two places. Revisit if the catalog grows.

**Relevance sort (the optional part)**
- **`sort=relevance`** = highest search score first, `_id` as the tie-breaker. The score is copied into a normal field (`$addFields: { searchScore: { $meta: 'searchScore' } }`) right after `$search`, then sorted like any other field. The `$sort` docs list only `textScore` for sorting on `$meta` directly, so the documented form was used. `searchScore` never reaches the client (`$project` allow-list).
- **Default sort depends on `q`:** with `q` -> `relevance`, without -> `newest`; a `sort` sent by the client always wins. Someone who searches wants the closest match first: with `newest`, "Air Max" added yesterday would come before "Air Runner" for `q=air runner`. The default is therefore set in a `.transform()` at the end of the schema, not with `.default()` on the field, because a field cannot see another field.
- **`sort=relevance` without `q` -> `400`** (`.refine`, path `sort`): there is no score to sort by. Rejected: silently using `newest` (the client would not learn about the mistake).

**Known limits (accepted)**
- No typo tolerance (`snaekers` finds nothing); `$search` has a `fuzzy` option for it.
- Arabic titles are searchable by whole words and word beginnings, but the English rules do not reduce Arabic words to a root.
- Semantic search is out of scope (task).

**Impact on later tasks**
- P3-T08 (staff list) has no search in its scope. If one is added, `buildSearchStages` can be reused.

### Product page and staff product reads (P3-T08)
Agreed with the learner (the mentor's suggestions, all six accepted). The learner moved `slugParamsSchema`, wrote the public controller and route and the first versions of the three service functions; at the learner's request the mentor finished the functions, wrote the staff query schema, the staff controllers and routes, the review fixes, the comments and this section. Sources through Context7: Mongoose docs (`populate.html`: "Population" (the id is replaced by the document from a separate query), "Query conditions and other options" (`match` does not filter the parent; the path becomes `null`); virtuals are not in `toJSON()` by default), MongoDB Manual (`cursor.sort()` "Sort Consistency"; `cursor.skip()` "Using `skip()` with `sort()`"), Zod 4 docs (`z.stringbool()` and its `truthy`, `falsy` and `case` options).

**Two views of one product**

| | Shopper: `GET /products/:slug` | Staff: `GET /admin/products`, `GET /admin/products/:id` |
|---|---|---|
| Found by | slug (a readable link) | id (like PATCH and DELETE) |
| Hidden product or hidden category | `404` | shown with `isActive: false` |
| Hidden variants | left out | shown with `isActive: false` |
| Stock | `inStock` per variant | the exact number |
| Fields | an allow-list, written one by one | the whole document (no `__v`) |

- **Two functions, not one with an `isStaff` flag:** with a flag, one wrong `if` would send staff data to shoppers. Staff responses show the whole document, as for categories (P3-T01).
- In both views the category comes back as `category` (not `categoryId`), and the variants are inside the product.

**Public page (`getActiveProductBySlug`)**
- **Stock: `inStock` per variant, no number.** It answers the shopper's question ("can I buy it?") with the same word as the list, and hides how much we sell (a number read every day shows the sales). A field can be added later without breaking a client; removing one breaks it. A variant with stock `0` stays visible with `inStock: false`. Rejected for now: "only N left" under a threshold (needs a rule for the threshold; can be added after the MVP); the exact number.
- **An active product without any active variant -> `404`:** one rule for the whole store: what is not in the list does not open by its link. Rejected: `200` with `variants: []` (a page without a price or a size, and two rules for one product).
- **One `404` and one message** ("Product not found") for an unknown slug, a hidden product, a hidden category and no active variant, so a shopper cannot find out that something is hidden. A malformed slug is `400`.
- **`populate` for the category and one query for the variants, not an aggregation:** it is one product, so there is nothing to sort or filter by price (the reason the list needs a pipeline). Three small reads, each served by an existing index. Accepted: the reads are not one snapshot, so a change made between them can show for that one request.
- **`populate` with `match: { isActive: true }`:** a hidden category does not remove the product; the path becomes `null`. So the service must check it (`!product?.categoryId`).
- The variant `_id` is in the response, because the cart needs it (P4-T02). The SKU is not (not in the task; the cart shows it).

**Staff reads (`getStaffProduct`, `listStaffProducts`)**
- **The list returns all the variants of each product**, with SKU and exact stock: staff see that size 42 is sold out without opening every product, and the task asks for it. Rejected: a summary (number of variants, total stock): a total of 50 can hide four empty sizes.
- **Variants of a page: one query with `$in`, then grouped in JavaScript.** A query per product would be the **N+1 problem** (20 products = 20 queries, 100 = 100). Rejected: an aggregation with `$lookup` (Mongoose does not cast its values, so the `categoryId` text from the URL would need converting by hand); a virtual populate (virtuals are not in `toJSON()` unless enabled on the schema, which would change every response that holds a product).
- **No `match` on the category**, and its `isActive` is returned: a hidden category explains why an active product is missing from the store.
- **Filters:** `isActive` (`true` or `false`; left out = both) and `categoryId`. `isActive` is about the product only. An unknown `categoryId` gives `200` with an empty list (P3-T06 rule), a malformed one `400`. `categoryId`, not the slug as in the public list: it is the name staff already send on create and edit, and it needs no extra query.
- **`isActive` uses `z.stringbool()`** limited to exactly `"true"` and `"false"` (by default it also accepts `yes`, `1`, `on`, ...). `z.coerce.boolean()` was rejected again: `"false"` would become `true`. The public `inStock` accepts `"true"` only, because there `false` has no meaning of its own.
- Pagination and order: the P2-T05 convention (`-createdAt -_id`, `meta`).
- **Known and accepted:** no index serves the `createdAt` sort, so MongoDB sorts the products in memory. Fine for a small catalog read by a few staff; add `{ createdAt: -1, _id: -1 }` if it grows.

**Code**
- `slugParamsSchema` moved from `category.validation.js` to `slug.validation.js`: products and categories both use it, and products never import category files for a slug rule.
- `toStaffProduct(product, variants)` and `STAFF_CATEGORY_FIELDS` (private, `product.service.js`): one shape for the staff list and the single product.

**Impact on later tasks**
- P4-T02 (cart) receives the variant `_id` shown here and checks the same three flags (variant, product, category).
- P7-T03 (low-stock report) stays its own endpoint: the staff list shows stock but does not filter or sort by it.
- P8-T01/T02 (brands, subcategories) add fields to both views; the public one only when written into its allow-list.

### Shipping zones (P4-T01)
Agreed with the learner (the mentor's three part 1 suggestions, accepted explicitly; the decisions of parts 2 and 3 were taken by the mentor when the learner asked them to finish the task). The learner added the audit constants and a first `createShippingZone`; at the learner's request the mentor wrote the rest of the code, the comments and this section. Sources through Context7: MongoDB Manual ("Unique Indexes", "Unique Constraint Across Separate Documents"; "Multikey Indexes", "Unique Multikey Indexes"; "Partial Indexes": "Partial Index with Unique Constraint", "Query Coverage"), Mongoose docs (`documents.html` "Required Properties": an empty array passes `required`; `api/schemaarray.html` `enum()`; `api/model.html` `findOneAndDelete()`: returns the deleted document, `session` option), Zod 4 docs (zod.dev/api: arrays, custom checks).

**Module and files**
- **Own module `modules/shipping/`** (`shippingZone.*` files), not `catalog`: zones know governorates and delivery fees, nothing about products. Checkout (P4-T05) will use it. Mounted at `/admin/shipping-zones`, with `authenticate, authorize(ROLES.ADMIN)` set once on the router.

**One governorate, one active zone**
- **Guarantee: a unique partial index on `governorates`** (`partialFilterExpression: { isActive: true }`). An index on an array holds one entry per item; `unique` refuses a second zone with the same entry; `partial` leaves inactive zones out of the index, so they do not hold their governorates. The docs describe unique + multikey and unique + partial, not the three together; the learner confirmed the mix on Atlas (closes the open point of P1-T08).
- It guards create **and** update: taking a governorate of another active zone, or turning a zone on again after one of its governorates was taken, is `409`, with no extra code.
- P4-T05 must query with `isActive: true` next to the governorate: a partial index is used only by a query that includes its filter.
- Rejected: "is it taken?" then save (two requests at once both see it free); one document per governorate (a simple unique index, but one zone spread over many documents).
- **The `409` names the governorate** ("giza is already in another active shipping zone"), read from the error's `keyValue` (`translateDuplicateGovernorate`, same idea as `translateDuplicateSizeColor`). A duplicate name keeps the global message.
- **The same governorate twice in one body -> `400`** (Zod `.check()`): a unique index compares different documents, never the items of one array.

**Fields**
- **Name: 2 to 50 characters, unique ignoring case** (collation `strength: 2`, as for categories, with its own constant so shipping does not import catalog). This index is not partial: an inactive zone keeps its name.
- **Fee: integer piasters, `>= 0`** (`0` = free delivery). A new zone is active; `isActive` on create is stripped.

**Endpoints (admin only)**
- **List:** inactive zones included, newest first (the staff list convention), P2-T05 pagination. **No `isActive` filter:** at most 27 zones can be active, and each one shows its flag. Rejected for now: sorting by name.
- **PATCH:** `name`, `governorates`, `fee`, `isActive`, at least one. `governorates` replaces the whole list; `[]` -> `400` (to stop delivery, send `isActive: false`). `null` -> `400`: a zone has no optional field to remove, so the update is a plain `$set`. Read, update and audit in one transaction, so `before` is the fee really replaced (same protection as `updateVariant`).
- **DELETE: hard delete**, for a zone made by mistake; stopping delivery is `PATCH { isActive: false }` (same rule as categories and products). No "is it used?" guard: nothing points to a zone (addresses match by governorate code, orders keep a copy of the fee). Rejected: DELETE as deactivate (it would not do what it says).

**Audit**
- `shipping_zone.created` (`after`: name, governorates, fee), `shipping_zone.fee_changed` (`before`/`after`: fee, only when it really differs), `shipping_zone.deleted` (`before`: name, governorates, fee; not asked by the task, added because nothing else would be left of the fee). Each is written in the same transaction as the change.
- **Known and accepted:** renaming, changing the governorates and `isActive` are not audited (the task asks for creation and fee changes). Moving a governorate to another zone does change what its customers pay; add an entry if that history is ever needed.
- **Known and accepted:** moving a governorate takes two requests (remove it from one zone, then add it to the other); between them there is no delivery there.

**Impact on later tasks**
- P4-T05: finds the zone by `{ governorates: <code>, isActive: true }`; no match = "we do not deliver there".
- P5-T01: the order stores `shippingFee` as a number (a snapshot), never a zone id.
- P7-T05 (seed): can call `createShippingZone`.

### Cart: add item and view cart (P4-T02)
Agreed with the learner (the mentor's five part 1 suggestions, accepted explicitly). The learner wrote the first `findPurchasableVariant`, the start of `addCartItem`, and `getCart` in small steps; at the learner's request the mentor wrote the model, validation, controllers and routes, finished `addCartItem`, and applied the review fixes, the comments and this section. Sources through Context7: Mongoose docs (`populate.html` "Populating across multiple levels" and `match` / missing documents giving `null`; `validation.html` "Update Validators Only Run For Some Operations"; `tutorials/findoneandupdate.html` and `migrating_to_9.md`: `returnDocument: 'after'`), MongoDB Manual ("Upsert with Unique Index"; "$ (update)": not with upsert; `$ne` on an array).

**Endpoints (customer only)**
- `GET /api/v1/cart` and `POST /api/v1/cart/items`, in their own module `modules/cart/`. The guard is set once on the router. The cart is found from the token; no cart id or user id is ever read from the request, so there is no ownership check to forget.
- **Both answer with the same shape:** `{ cart: { items: [{ variantId, title, sku, size, color, unitPrice, quantity, lineTotal }], subtotal } }`, money in piasters. `addCartItem` ends with `getCart(userId)`, so the shape is defined once. Accepted cost: the POST reads the cart and the catalog again after saving. Rejected: returning the stored cart (ids and quantities only, so the client needs a GET after every add).
- **POST answers `200`, not `201`:** it may only increase a line that already exists.
- **No cart yet -> `200` with an empty cart**, not `404`, and the GET does not create one.

**What the cart stores**
- `variantId` and `quantity` only. Price, title and SKU are read from the catalog on every view (P1-T08), so a price change shows at once and there is no copy to keep in sync.
- Lines have no `_id`: a cart has one line per variant, so `variantId` identifies it (P4-T03 uses it in the path).

**Rules of adding**
- **The same variant again increases its line** (2 + 1 = 3). Rejected: replacing the quantity; that is the job of the PATCH in P4-T03.
- **At most 10 units per line and 50 lines per cart** (`cart.constants.js`), practical limits for a store that sells to individuals. 11 in one body is `400` (the request itself is wrong); passing 10 by adding to what is there is `409` (a valid request that conflicts with the current cart).
- **Not purchasable -> one `404` "Variant not found"** for an unknown id and for a hidden variant, product or category, so a customer cannot tell that something hidden exists. The rule lives in `catalog` (`findPurchasableVariant` in `variant.service.js`, returns the variant or `null`), because catalog owns the three flags.
- **More than the stock -> `409` "Only 3 left in stock"**, counted on the line's **new total**, not on the amount sent. The maximum is checked first, so the message only shows a stock number below 10. Public product pages still show no numbers.

**How it is saved**
- Two conditional updates: `$inc` on the line if the variant is in the cart, otherwise `$push` guarded by `$ne`. The condition and the write are one step in MongoDB. Rejected: `cart.save()` on a copy read earlier, which can overwrite another request.
- A first add creates the empty cart with an upsert whose filter is `userId` alone. The unique index on `userId` keeps it to one cart per customer.
- The limits are checked in the service, because `$inc` skips update validators and `$push` does not validate the array itself.
- **Known and accepted:** the checks read before the save, so two requests of one customer at the same moment can pass together and end above a limit. Nothing is reserved by a cart; the stock guarantee is the atomic deduction in P5-T02.

**How it is shown**
- One query on the cart with a nested `populate` (variant, then its product): three queries, whatever the number of lines (four since P4-T03, with the category).
- **A line whose variant was deleted is left out**, so one deleted product cannot break the whole cart with a `500`. Replaced in P4-T03: the line is shown and marked `unavailable`.
- **Known gap, closed in P4-T03:** a hidden variant, product or category still shows as a normal line and counts in the subtotal, and so does a line above the current stock.

**Impact on other tasks**
- P4-T03: the PATCH must check the new quantity against the same limits, stock and purchasable rule. Marking stale lines means `getCart` also reads `isActive` (variant, product, category) and `stock`, and the `filter` on deleted lines goes away. A deleted line still counts towards the 50, so the customer must be able to remove it.
- P4-T05 and P5-T01 check the purchasable rule and the stock again: being in a cart proves nothing.
- P2-T05 left open what happens when a customer with a cart becomes staff: the cart stays in the database, staff get `403`, and it is there again if they are moved back. Nothing to do.

### Cart: update, remove, clear, stale lines (P4-T03)
Agreed with the learner (all nine mentor suggestions of the three parts, accepted explicitly). At the learner's request the mentor wrote the validation, controllers and routes, finished `removeCartItem`, `clearCart` and `updateCartItem` after the learner's attempts, and applied the review fixes and this section. The learner wrote the `getCart` changes in small steps. Sources through Context7: Mongoose docs (`populate.md` "Transform populated documents" and "What If There's No Foreign Document?"; `validation.md` "Update Validators Only Run For Some Operations"; `migrating_to_6.md`: `exists()` gives `{ _id }` or `null`; the pages shown were for 9.13.4, installed 9.12.3), MongoDB Manual (`$pull` "Remove Items from an Array of Documents"; "$ (update)": the array must be in the query).

**Endpoints (customer only, own cart)**
- `PATCH /api/v1/cart/items/:variantId` (body: `quantity`), `DELETE /api/v1/cart/items/:variantId`, `DELETE /api/v1/cart`.
- **All answer `200` with the whole cart**, like the GET and the POST, so the client gets the new subtotal without a second request. Rejected: `data: null`.
- A variant that is not in this customer's cart -> `404`, also when it is only in somebody else's cart. The filter always holds `userId`.

**Remove and clear**
- Removing never asks whether the item can be bought: an item that was hidden or deleted must not be stuck in the cart.
- **Clear empties `items` and keeps the document** (one cart per customer). Rejected: deleting it, only to create it again on the next add.
- **Clearing an empty or missing cart -> `200`**: the customer wanted an empty cart and has one. Removing one named item that is not there is a `404` (the task asks for it).

**Changing a quantity**
- **`quantity` is the final number**, where the POST adds to it. Sending the same PATCH twice changes nothing more, and the maximum of 10 is fully checked by Zod (`400`).
- **`0` -> `400`**, not "remove": removing has its own endpoint, and a client bug must not make a line vanish.
- **In the cart but no longer purchasable -> `409` "This item is no longer available"** (the POST answers `404`). The line does exist in the cart; the message does not say what happened to the item.
- **"Is it in the cart?" is checked first**, so a hidden id and an unknown id give the same `404`.
- Lowering a quantity is refused too while it is still above the stock (3 to 2 when 1 is left).

**Stale lines (the catalog changed after the item was added)**
- **The cart reports and never corrects itself.** The customer decides, an item can come back, and a GET must not change data. Rejected: lowering quantities or dropping lines silently.
- Each line has two more fields: **`issue`** (`null`, `unavailable`, `insufficient_stock`; `CART_LINE_ISSUES`) and **`availableQuantity`** (a number only with `insufficient_stock`, otherwise `null`, so the stock is not shown without a reason). Codes, not messages: the client chooses the text. Rejected: two booleans (they can contradict each other).
- `unavailable` covers a hidden variant, product or category and a deleted one, and wins over short stock.
- **`subtotal` = the lines without an issue.** Short-stock lines are out as well (the task leaves that open): checkout refuses them anyway, and counting only what is left would guess what the customer wants.
- **Every line has the same fields**; what no longer exists is `null`. The populate `transform` keeps the id of a deleted variant, so the line can still be removed.
- **Less than the task asks: a changed price is not marked.** The cart stores no price (P1-T08), so there is nothing to compare with. The current price is always shown. The cost: the customer is not told that it moved. Marking it would need a stored price and a rule for refreshing it.
- One nested `populate` (variant, product, category): four queries, whatever the number of lines. `findPurchasableVariant` is not called per line (it would query for each of up to 50 lines), so the purchasable rule is written twice: there and in `getLineIssue`. Change both together.

**Impact on other tasks**
- P4-T05: refuse the quote when any line has an `issue`, and name those lines. The check runs again on fresh data: a cart seen an hour ago proves nothing.
- P5-T01/T02: clearing the cart belongs inside the order transaction, so it needs the session; `clearCart` takes none today.

### Coupons, admin side (P4-T04)
Agreed with the learner (the mentor's suggestions for the three parts, accepted; two small rules marked below were added by the mentor in the review). The learner wrote `getCoupon`, the first `updateCoupon` and its two type rules; at their request the mentor wrote the rest of the code, the review fixes and this section. Sources through Context7: Zod 4 docs (zod.dev/api: discriminated unions, objects strip unknown keys, `.refine()` with `path`, `abort`, ISO datetimes, `.partial()`), Mongoose docs (`validation.html` "Update Validators and `this`"; `api/schematype.html` `immutable()`; `documents.html`; `api/connection.html` `transaction()`; `api/model.html` `create()` and `findById()`), MongoDB Manual ("In-progress Transactions and Write Conflicts").

**Module and endpoints (admin only)**
- **Own module `modules/coupons/`** (`coupon.*` files): a coupon knows nothing about products or carts; checkout will use it, like shipping. Mounted at `/admin/coupons`, with the guard set once on the router.
- `POST /`, `GET /` (P2-T05 pagination, newest first), `GET /:id`, `PATCH /:id`. **No DELETE:** stopping is `PATCH { isActive: false }`, as on products and zones, and an order points to its coupon to give the use back when it is cancelled (P5-T05). Rejected: a DELETE that only deactivates (it would not do what it says).

**Fields**
- **Code: English letters and digits, 3 to 20, stored uppercase**, plain unique index (duplicate -> `409` from the global handler). Customers type it from an ad. Rejected: hyphens (`SAVE10` and `SAVE-10` would both exist), any text.
- **`percent`: value 1 to 100, optional `maxDiscount`. `fixed`: value in piasters, `maxDiscount` refused** (`400`, not ignored: the admin would think there is a cap). Two Zod schemas in a `z.discriminatedUnion` on `type`.
- **`startsAt` and `expiresAt` are required**, full ISO date and time (the rule of the audit filter, now shared in `common/validators/isoDateTime.js`). The end is after the start.
- **`expiresAt` in the past -> `400`** on create: a typing mistake (the wrong year). `startsAt` in the past is fine. *Added in the review:* the same rule when a PATCH really changes `expiresAt`.
- **"No limit" = the field is not stored** (`usageLimit`, `maxDiscount`), like every optional field here. `data-model.md` said `null` for `usageLimit`; `wholeNumber` refuses `null`. In a PATCH, `null` removes the limit.
- **`usedCount` in a body -> `400`**, on create and on edit (same rule as `stock` on a variant).

**List filter: `?status=active` or `?status=expired`**
- Calculated on each request from the dates, never stored: a stored flag would need somebody to change it when the time comes.
- **`active` = works right now:** `isActive`, started, not over. `isActive: true` alone only means "the admin did not stop it".
- **`expired` = `expiresAt <= now`**, stopped or not. At the exact moment of `expiresAt` a coupon is expired, so it is never in both lists.
- A coupon that reached its usage limit **stays in `active`**: both numbers are visible, a cancelled order can free a use, and the real check is at checkout.
- Not started and stopped coupons are visible in the full list only. Rejected for now: `scheduled` and `inactive` (can be added without breaking anything).

**Editing**
- **After the first use (`usedCount > 0`) the terms are locked:** `value`, `maxDiscount`, `minSubtotal`, `startsAt` -> `409`. `usageLimit`, `expiresAt` and `isActive` stay open. Old orders are safe either way (they keep a copy), but one code must not mean two offers: "what did SAVE10 cost us?" would have no clear answer. Rejected: everything open; everything closed.
- **`code` and `type` never change** (`400`, and `immutable` in the model), like the SKU. A client that sends its whole form back leaves these two and `usedCount` out.
- **`usageLimit` below `usedCount` -> `409`** with the number of uses. Equal is accepted ("no more uses").
- **Only real changes count.** A field sent with its current value is ignored: it is not refused on a used coupon and writes no audit entry. Nothing changed at all -> `200` with the coupon as it is.
- **Rules that need a second field are checked in the service** (`ensureChangesAllowed`), because Zod sees only what was sent: `value: 500` is fine for a fixed coupon and wrong for a percent one. *Added in the review:* the dates are checked only when a date changes, so nothing can block `{ isActive: false }`.
- Read, check, update and audit in one transaction: if an order uses the coupon after our read, the update gets a write conflict and the callback runs again with the new `usedCount`.

**Audit**
- `coupon.created` (`after`: the terms, limits and dates) and one action for every edit, `coupon.changed` (`before`/`after`: the changed fields only; `null` = no limit). Wider than the task asks (value, limits, deactivation): dates and starting again are recorded too.

**Known and accepted**
- "Percent is at most 100" and the other two-field rules are not in the Mongoose schema, so `Coupon.create()` alone would accept a 500% coupon. Every writer goes through the Zod schema first, the seed included.

**Impact on other tasks**
- P4-T06: use the same date rule as `buildStatusFilter` (`startsAt <= now < expiresAt`). `maxDiscount` may be absent.
- P5-T02: the conditional update must accept a coupon **without** `usageLimit`: the plain condition `usedCount < usageLimit` does not cover a missing field.
- P5-T05: takes the use back through `couponId`, which always exists (no DELETE).
- P7-T05 (seed): parse with `createCouponSchema`, then `createCoupon`.

### Checkout quote, no coupon (P4-T05)
Agreed with the learner (the mentor's four suggestions, accepted explicitly). The learner wrote the zone query and the first `priceCart` (address, zone, cart, total); at their request the mentor wrote the validation, controller, routes, the shape of the answer, the two cart checks, the comments and this section. Sources through Context7: MongoDB Manual ("Query an Array": `{ field: value }` matches an array that contains the value; "Partial Indexes", "Query Coverage"), Mongoose docs (`subdocs.md`: `id()`, current docs, not a 9.12.3 snapshot), Zod docs (zod.dev/api: `z.object` strips unknown keys).

**Module**
- **Own module `modules/checkout/`**: `checkout.*` files plus `pricing.service.js`. It calls cart, users and shipping (and coupons from P4-T06); none of them calls it. Rejected: inside `cart` (it would have to know addresses, delivery and coupons); inside `orders` (a quote is not an order).
- **`priceCart(user, { addressId })` is the only place that computes an order amount.** The order will call the same function, which is what makes "quote total = stored total" true. It takes the user, not `req`, so any service can call it; the second argument is an object, so the coupon code can join it.

**Endpoint: `POST /api/v1/checkout/quote` (customer only)**
- Body: `addressId` only. Amounts or a user id in the body are stripped.
- `200`, not `201`: nothing is stored. Answer: `{ quote: { items, subtotal, discount, shippingFee, total, currency } }`. `items` are the lines of `GET /cart` as they are; `discount` is `0` until P4-T06, there from now so the shape does not change.

**Refusals**
- Unknown address or somebody else's -> the same `404` (`findAddressOrThrow`, now exported by users).
- **No active zone for the governorate -> `409`** "We do not deliver to aswan yet". The request is correct; the state of the store refuses it, and the same request works once the admin adds a zone. The message holds the governorate code; the client shows the name. `findShippingZoneOrThrow` lives in shipping and throws by itself, because the quote and the order refuse the same way.
- **Empty cart (or no cart yet) -> `409`** "Your cart is empty", for the same reason. Rejected for both: `400` (it means the request itself is wrong).
- **Any line with an `issue` -> `409` with every such line in `details`**: `{ variantId, issue, availableQuantity }`, the same codes as `GET /cart`. All of them at once, so the customer fixes them in one go. Rejected: naming them in the message text (the client cannot mark a line from a sentence); sending the whole lines (the client already has them).
- So `details` has two shapes: fields on a `400`, cart lines on this `409`. The status tells them apart.
- `getCart` still only reports and never refuses, or the customer could not open the cart to fix it.

**Impact on other tasks**
- P4-T06: only `discount` changes in `priceCart`.
- P5-T01: an order item needs `productId`, which the lines of `getCart` do not hold. The order must refuse an empty cart, a bad line and a missing zone exactly like the quote; calling `priceCart` gives that.
- P5-T02: `getCart` and `findShippingZoneOrThrow` take no session today. If `priceCart` runs inside the order transaction, they need one.

### Coupon in the quote (P4-T06)
Agreed with the learner (the mentor's six suggestions for the two parts, accepted explicitly). At the learner's request the mentor wrote the code, the comments and this section. Sources through Context7: Mongoose docs (SchemaString `uppercase()` and `trim()`, SchemaType `set()`: setters run on query filters too), Zod docs (zod.dev/api: string transforms), MongoDB Manual ("Atomicity and Transactions"). These are the current docs, not confirmed to be snapshots of the installed versions.

**Where things live**
- `coupons` answers questions about a coupon: `findCouponByCodeOrThrow(code)` and `ensureCouponUsable(coupon, subtotal)`. `pricing.service.js` holds the arithmetic: `calculateDiscount(coupon, subtotal)`, private to the file, no data access.
- `priceCart(user, { addressId, couponCode })`: address, zone, cart, coupon, then the sum. So a wrong address or a bad cart line is reported before a bad coupon.

**The code**
- `couponCode` is optional. `""` or only spaces means "no coupon" (an empty box in the form), not an error. Any letter case works, because the model uppercases the value in queries too.

**The discount**
- `percent`: `subtotal * value / 100`, then `maxDiscount` if there is one. `fixed`: `value`. Both: never more than the subtotal, so the lowest possible total is the shipping fee.
- **Rounding: `Math.round`, to the nearest piaster, a half goes up** (10% of 33333 -> 3333, of 33335 -> 3334). The difference is never more than half a piaster. Rejected: always down (the customer always loses the fraction), always up (the store always does).
- Multiply first, then divide: `100 * 0.29` is `28.999999999999996` in JavaScript.

**A coupon that cannot be used fails the whole quote**, and the order will do the same. Rejected: a quote without the discount plus a warning (an order could be placed at a price the customer did not expect, if the caller ignores the warning).
- Unknown code -> `404`, like an unknown address.
- The coupon exists but cannot be used now -> `409`, checked in this order: stopped, not started, expired, usage limit reached, subtotal below the minimum. The request is correct and may work later. Rejected: `400`.
- One distinct message per reason, no machine-readable code. If the frontend needs to tell the reasons apart, a code can be added without breaking anything.
- The minimum subtotal is written in EGP in the message (`600.00 EGP`), because a person reads it. It is the only place that is not in piasters.
- Dates as in the staff list: `startsAt <= now < expiresAt`. The minimum is compared with the subtotal before the discount, without shipping; equal is enough.

**Answer:** `coupon: { code, type, value }`, or `null` without a coupon, next to `discount`. Never the whole coupon: `usageLimit` and `usedCount` are for the admin.

**Known and accepted**
- The usage limit check here is only an early answer. Two customers can both see the last use free, and a quote reserves nothing.
- Different answers for "unknown" and "stopped" tell a logged-in customer that a code exists. The task asks for clear reasons.

**Impact on other tasks**
- P5-T01: the order also stores `couponId` (`data-model.md`), which the answer of `priceCart` does not hold. The order must get it without showing it in the quote by accident.
- P5-T02: the last use is settled by one conditional atomic update of `usedCount`, inside the order transaction. `findCouponByCodeOrThrow` takes no session today, like `getCart` and `findShippingZoneOrThrow`.

### Order model and place order (P5-T01)
Agreed with the learner (accepted explicitly: the order number, the address schema, `expectedTotal` and its answer). The learner added `productId` and `couponId`, cleared the cart, and wrote the start of `placeOrder`; at their request the mentor wrote the model, validation, controller, routes, `createOrderNumber`, the save, the `expectedTotal` answer, the comments and this section. Sources through Context7: Mongoose docs (`subdocs.md` "Subdocuments versus Nested Paths"; `schematypes.md` `immutable`; `documents.md` "Required Properties": an empty array passes `required`; `guide.md` "option: strict"; the pages shown were for 9.13.6, installed 9.12.3), Zod docs (`z.int()`, `error` function), Node.js docs, MongoDB Manual ("In-progress Transactions and Write Conflicts").

**Endpoint: `POST /api/v1/orders` (customer only, `modules/orders/`)**
- Body: `addressId`, `paymentMethod` (`cod` only), `expectedTotal`, optional `couponCode`. Everything else (`total`, `status`, `userId`, `items`, ...) is stripped. Answer: `201 { order }`.
- **`placeOrder` calls `priceCart`**, like the quote, so "quote total = stored total" holds and every refusal is the same (empty cart, bad line, no delivery, bad coupon). The order checks nothing a second time.
- **Save first, then clear the cart.** If the save fails, the customer still has the cart. The other order could leave no cart and no order.

**`expectedTotal`: required** (refines "Quote and order", where the client *may* send it; the task file says optional)
- It is the total the customer saw. Different from ours -> `409` "The total of your order has changed", nothing saved, cart kept. It is only compared, never stored, so a false value can only refuse the order.
- Why required: with an optional field, a client that forgets it places orders at a price the customer never saw, and nobody notices. Cost: every caller needs the total first.
- **The new total is in `details`: `[{ "total": 59000 }]`**, a third shape of `details` (fields on a `400`, cart lines or the total on a `409`). Rejected: in the message text only (the client would have to read a number out of a sentence).
- **The `409` does not say which price changed.** The server never knew what the customer saw. The client has the old quote on the screen: it asks for a new one and compares the lines by `variantId`. Rejected: sending the price of every line in the body (the server would return what the client just sent); a stored quote (already rejected).

**Order number: `ORD-20261227-9F3A61C2`**
- The day in Cairo (a person reads it; in UTC an order at 1 am would show yesterday) plus 4 random bytes in hex. Hex has no `O` or `I`, so nothing looks like `0` or `1`.
- Rejected: a counter document (every order would update the same document, so orders placed together would conflict inside the P5-T02 transaction, and a customer could read how many orders we have); counting the orders and adding 1 (two requests get the same number); a library (Node has what is needed).
- **The unique index is the guarantee**, not the randomness. A repeat (about once in 20 years at 1000 orders a day) gives the global `409`, and the customer sends the request again with the cart still full. Rejected: a retry loop.
- Known: the date relies on `en-CA` being written as `2026-12-27` (checked on Node 24.15).

**Model**
- **Copied fields are `immutable`, on the parent and on the fields inside.** On an array or a sub-object alone it only refuses replacing the whole value; `items[0].unitPrice` could still change (checked on 9.12.3). `push` on `items` is not stopped by it: no code does that.
- **Its own address schema**, not the `addressSchema` of users: no `label`, no `isDefault`, and a later change of the address rules does not reach old orders. No length limits: the address was checked when it was saved.
- **`coupon`, `shipment` and `cancellation` are sub-schemas**, not plain nested objects: Mongoose treats a nested object as always present, so its `required` fields would refuse every order without a coupon.
- `coupon` is `null` without one, as in the quote. `shipment` and `cancellation` are absent until they happen. `paidAt` and `paymentConfirmedBy` come with P6-T03.
- Only the `orderNumber` index exists now; the lists add theirs (P5-T04, P6-T01).

**The ids the order needs**
- `getCart` lines now hold `productId` (`null` for a deleted product), and the `coupon` of `priceCart` holds `couponId`. Both were already loaded there. They also show in the cart and the quote; an id is not a secret. Rejected: asking the database again from the order.

**Known until P5-T02**
- The stock and the coupon's `usedCount` do not change, and two requests at the same moment can make two orders from one cart.

**Impact on other tasks**
- **P5-T02:** everything goes in one transaction, the reading of the cart included; `clearCart`, `getCart`, `findShippingZoneOrThrow` and `findCouponByCodeOrThrow` take no session today, and `Order.create` needs its array form for options. A repeated `orderNumber` inside a transaction aborts it (still to verify).
- **P5-T02 / P5-T05:** delete the test orders made before P5-T02. They took no stock and counted no coupon use, so cancelling one would add units that never left.
- **P5-T03:** the script must send `expectedTotal`.
- **P5-T05:** uses `items.variantId` and `coupon.couponId`.

### Transactional order creation (P5-T02)
The learner asked the mentor to write the whole task, so these are the mentor's picks; the learner read them with the explanation, asked about `$or` and `session`, and then asked for the task to be closed. Sources through Context7 (current docs, not confirmed to match the installed versions): Mongoose docs ("Transactions", "Note About Parallelism in Transactions", `Model.create()`, `Connection.prototype.transaction()`), MongoDB Manual ("Transactions"; "In-progress Transactions and Write Conflicts"; "In-progress Transactions and Stale Reads"; `$expr`; "Query for Null or Missing Fields").

**A transaction, not compensating steps** (closes the open decision)
- An order is several writes: the order, each variant, the audit entries, the coupon, the cart. With compensating steps our own code would undo the first ones when a later one fails, and if the server stops in the middle, that code stops too. A transaction that never committed leaves nothing.
- Everything is in one database (Atlas, a replica set), so a transaction is possible. Compensating steps fit work across separate systems (a payment provider, for example).
- Cost: `{ session }` on every operation (one that is forgotten silently runs outside the transaction), and orders for the same variant at the same moment may have to run again.

**The whole of `placeOrder` is inside, reads included**
- Another order that changes the same cart, variant or coupon after our read gives our write a write conflict, and `transaction()` runs the callback again with fresh data. So a double click finds an empty cart the second time and gets `409`. With the cart read outside, both clicks would make an order.
- `getCart`, `clearCart`, `priceCart`, `findShippingZoneOrThrow` and `findCouponByCodeOrThrow` take an optional `{ session }`; the cart and the quote call them without one. `populate` takes the session from its query (checked on 9.12.3).
- The callback may run more than once: nothing that cannot be undone (an email) belongs inside.
- A repeated `orderNumber` ends the transaction (MongoDB Manual, "Transactions": `DuplicateKeyError`), and the global handler answers `409`, as in P5-T01.

**Stock: `takeOrderedStock` in `stockAdjustment.service.js`**
- One conditional `$inc` per line (`stock: { $gte: quantity }`), one after the other. It answers `{ isTaken, availableQuantity }`, and `placeOrder` throws when `isTaken` is false; that throw undoes the lines already taken.
- **The order is created first**, because the stock entries need its id. The order of the writes does not change the result.
- One `variant.stock_adjusted` entry per line, inside the transaction: reason `order_placed`, `meta: { change, orderId }`, the customer as actor. The log is the stock ledger, so a change without its entry must not exist.
- **`MANUAL_STOCK_REASONS`** (what a request body may send) is now separate from `STOCK_REASONS` (everything the log may hold). Staff sending `order_placed` get `400`; `order_cancelled` (P5-T05) too.

**Coupon: `countCouponUse` in `coupon.service.js`**
- One conditional `$inc`: `usedCount < usageLimit` (`$expr`, two fields of one document), or no limit at all (`usageLimit: null` also matches a missing field).
- Only the limit is in the filter, not the dates and `isActive` that `data-model.md` listed: `ensureCouponUsable` has just checked them in the same transaction, and an admin's change after that read is a write conflict.

**What the customer gets**
- Short stock or a used-up coupon is normally refused by `priceCart`, with the same `409` as the quote. The two conditional updates are the guarantee behind it, and do not depend on that read.
- If the stock filter itself refuses: `409` naming the product, the same `details` shape as `priceCart`, with the real `availableQuantity` (one more read, only after a refusal). The first version sent `null`, which the web frontend shows as "Out of stock" even when one is left (fixed in the review).

**Known and accepted**
- A **product or category** hidden at the same moment as the order does not conflict with it (the order writes neither), so that one order can still go through.
- If the connection drops after the commit, the customer never sees the `201`; trying again answers `409` "Your cart is empty" while the order exists. No double order, but the page should send them to their orders (P5-T04).

**Verification:** 23 cases over HTTP through the real app, on in-memory data with a simulated rollback and a simulated conflict. **Not run against Atlas:** real write conflicts are proved in P5-T03.

**Impact on other tasks**
- **P5-T05:** add `order_cancelled` to `STOCK_REASONS`; `recordStockChange` already takes an `orderId`.

### Concurrency verification script (P5-T03)
The learner asked the mentor to write the whole task, so these are the mentor's picks; the learner went through the flow in chat and then ran it. Sources through Context7: Node.js v24 docs (Globals, `fetch`; Process, `process.exitCode`), MDN ("Window: fetch() method"), Mongoose docs ("Transactions"; pages for 9.13.6, installed 9.12.3).

**`scripts/check-race.js`, run with `npm run check:race`**
- A client only: it uses the API over HTTP, setup included, and never opens the database. Development database only: every run leaves three test orders and one used coupon.
- Scenario A: stock 1, 5 customers. Scenario B: a coupon with one use, stock 10, 5 customers. Scenario C (added in P6-T02): one packed order, 5 "ship" requests at once. Exit code `0` when every check matches, `1` otherwise.
- **The reason of every refusal is checked, not only the `409`.** A changed total or an empty cart is a `409` too, and "1 created, 4 refused" would then look like a working guard. The coupon refusal has no code, so its message is compared: changing that text in `coupon.service.js` means changing it in the script.
- `Promise.all`, not `allSettled`: `fetch` does not reject on a `409`. It rejects when there is no answer at all, and then the result means nothing.

**Settings**
- `RACE_*` env keys, read by `getRaceCheckConfig()` and outside the main schema, like the seed: the server never needs them.
- **The login limit is raised in the local `.env` only** (`AUTH_RATE_LIMIT_MAX=100`). A run logs in 6 times, so with the default of 10 the second run gets `429`. Rejected: saving tokens in a file (secrets on disk that expire), signing tokens in the script (it would hold the server's key and no longer be a client).

**Test data**
- The script logs in `race1..race5@example.com` and registers them when they do not exist.
- One fixed product (`RACE_PRODUCT_ID`). The script sells its **first variant**, and prints the SKU. A product id and not a variant id, because the stock is read through `GET /admin/products/:id`; no endpoint gives one variant.
- The stock is set with a `correction` of the difference, and **not put back** at the end: a passing run always leaves 9 (10 minus one sale). Putting it back would hide the number the run is checked by. Rejected: a new product for every run (they would pile up in the shop).
- A new coupon for every run, because a used one stays used. The cart is cleared first, because the customers who lost still have the unit in it.

**What removing the guard should show** (a prediction from the code and the docs, **not run yet**)
- Removing only `stock: { $gte: quantity }` from `takeOrderedStock`: still one order. The second write to the same variant is a write conflict, the transaction runs again, and `priceCart` then reads 0.
- Removing `session` from that update as well: several orders and a negative stock. The write is then outside the transaction, so there is no conflict and no condition.
- So there are two guards, and either one is enough on its own for the last unit.

**Verification**
- Learner, on the real API and Atlas (2026-12-29): every check `PASS`, and the first variant ended at 9. So the last unit and the last coupon use were each sold once. The number of runs was not recorded.
- Mentor: against a fake API (the real Zod schemas, data in memory), to test the script itself: it passes when the guard works, and fails when the API oversells, refuses for another reason, or answers `500`.
- Not done: the experiment above.

**Impact on other tasks**
- **P5-T05:** the test orders took real stock, so cancelling one is correct. Once the delete guard is extended, the test product cannot be deleted while those orders are `pending`.
- **P7-T05 (seed):** the script needs an active product with its initial stock, and a shipping zone with `cairo`.

### Customer order history (P5-T04)
All proposals were accepted by the learner. The learner wrote `listMyOrders`; at their request the mentor wrote the rest. Sources through Context7: MongoDB Manual ("Use Indexes to Sort Query Results"), Express docs (Router: a router with no matching route passes the request on), Zod docs (`z.enum` with an object), Mongoose docs (`Schema.prototype.index()`, "The `autoIndex` Option"); the installed versions were not compared with the pages.

**Endpoints (customer only)**
- `GET /api/v1/users/me/orders`: `page`, `limit`, optional `status` (one value; unknown -> `400`). Newest first. No orders -> `200` with `[]`.
- `GET /api/v1/users/me/orders/:id`: one whole order.
- Both live in `orders/order.me.routes.js`: the path starts with `/users`, but the work belongs to orders. Rejected: `user.routes.js` (`users` would import a controller of `orders`); a second router inside `order.routes.js` (one file, two prefixes).

**Ownership is in the query, not checked after loading**
- `{ _id, userId }` in one filter. With "load, then compare", forgetting one `if` shows somebody else's order; here there is nothing to forget.
- "Not found" and "not yours" give the same `404`.

**The list returns a summary** (`toOrderSummary`): `_id`, `orderNumber`, `createdAt`, `status`, `statusLabel`, `firstItemTitle`, `itemCount`, `total`
- `firstItemTitle` is more than the task asks: people know an order by what is in it, not by its number.
- `itemCount` counts different products, not units, like "item" everywhere else, so "Shoe and 1 more" is right. Rejected: whole orders (up to 100 with all their items and addresses, to show one row each).

**The whole order has one shape for its customer** (`toCustomerOrder`)
- Used by the detail and by `POST /orders`; P5-T05 should use it too.
- **Staff ids are not sent** (`statusHistory.by`, `cancellation.cancelledBy`), nor `userId`. The roles stay: they are enough to say who did it.
- The fields are listed one by one, so a new internal field stays hidden by default. Cost: a new public field must be added there. `statusHistory.note` is left out until something writes it.
- Labels come from `ORDER_STATUS_LABELS` and `PAYMENT_STATUS_LABELS`, one map each; the code is still sent and is what clients compare.

**Index:** `{ userId: 1, createdAt: -1, _id: -1 }`, exactly the filter and the sort of the list. `status` is not in it: one customer has few orders.

**Verification:** both endpoints and the new `POST` shape on in-memory data. The learner confirmed the list in Postman; the detail is still to be confirmed there. **Not run against Atlas by the mentor.** `placeOrder` changed only in what it returns; run `npm run check:race` once more to be sure.

**Impact on other tasks**
- **P5-T05:** return the order through `toCustomerOrder`.
- **P6-T01:** staff need the ids, so the admin queue has its own shape; reuse the label maps.
- **P6-T02:** if staff write a `note` on a status, decide whether the customer sees it.
- **P6-T03:** add `paidAt` to `toCustomerOrder`, and leave `paymentConfirmedBy` out.
- **Web frontend:** its orders list expects whole orders (`items`); it must read `firstItemTitle` and `itemCount` before P5-T05 switches that page to the real API.

### Customer cancellation (P5-T05)
All seven proposals were accepted by the learner. The learner wrote `CANCELLABLE_STATUSES`, `hasCancellableOrder` and its call in `deleteProduct`; at their request the mentor wrote the rest. Design: `docs/design/order-state-machine.md`, "Cancellation side effects". Sources through Context7: MongoDB Manual ("In-progress Transactions and Write Conflicts"; "In-progress Transactions and Stale Reads"; `$inc`; "Query an Array of Embedded Documents"), Mongoose docs ("Transactions"; "Note About Parallelism in Transactions"; "How to Use `findOneAndUpdate()`"; "Update Validators Only Run For Some Operations"; "Migrating to 6", `Model.exists()`). The pages are the current docs; 9.12.3 is installed.

**Endpoint: `POST /api/v1/users/me/orders/:id/cancel` (customer only)**
- Body: optional `reason`; no body at all is fine. Answer: `200 { order }`, the shape of `toCustomerOrder`.
- An action, not `PATCH { status }`: the client asks to cancel, and the server decides what changes.
- Not found or not theirs -> `404`. Any other status, `cancelled` included -> `409` with the current label in the message.

**One update decides, inside one transaction** (`cancelOrder`)
- The filter holds the order, its owner and the allowed statuses; the same update sets `cancelled`, `voided` and `cancellation`, and adds the history entry. Everything after it runs only if it matched, so the stock comes back once.
- **`returnDocument: 'before'`.** The audit log needs the old status, and two are allowed. The order is read again at the end, only for the answer. Rejected: reading first and updating after (the `if` in JavaScript starts to look like the guard); `'after'` plus the last but one history entry (wrong for an order whose status was edited by hand).
- Two audit entries, one for each state machine. The reason is only on the order: the `reason` of the audit log is for stock.

**One shared service, a small function for each kind of actor**
- `cancelOrder(actor, orderFilter, { allowedStatuses, reason })` knows nothing about roles. `cancelMyOrder` gives it the customer's rules.
- Rejected: an `if` on the role inside the shared code (every new role touches the riskiest function); one copy for each actor (they would drift apart).

**The reason is free text, at most 500 characters.** Nothing counts reasons, so a fixed list would only add an "other".

**What comes back**
- **Stock:** `returnOrderedStock`, one `$inc` and one ledger entry (`order_cancelled`, `meta: { change, orderId }`) for each line. Hidden products get their units back too: they are still on the shelf.
- **A variant that no longer exists is skipped**, and the cancellation goes on: the customer did nothing wrong, and there is no stock to add to. Rejected: refusing (the order could never be cancelled).
- **Coupon:** `releaseCouponUse`, `$inc: -1` only while `usedCount > 0`, because `min: 0` in the schema does not check `$inc`. No match is not an error. Stopped and expired coupons get the use back too.

**A product in a cancellable order cannot be deleted**
- Stock 0 may mean "the last unit is in an order", not "sold for good". `deleteProduct` asks `hasCancellableOrder(variantIds)` after the stock check, in its own transaction -> `409`.
- Three statuses, not the customer's two: staff will also cancel from `packing` (P6-T04).
- A cancellation at the same moment is safe: both write the same variant, so one gets a write conflict and runs again.
- **`catalog` now imports from `orders`, against the one-way rule.** Accepted for this one question: only `orders` knows what "can still be cancelled" means, and `catalog` gets a yes or no. No two files import each other, as long as nothing in the chain of `order.service.js` imports `product.service.js`. Rejected: `catalog` reading the `Order` model (it would know its statuses and shape); a `reserved` number on the variant (one more number to keep right on every order, cancellation and shipment).
- **No index on `items.variantId`:** a delete is rare, and the index would cost a write for every line of every order.

**Verification**
- Learner, in Postman: parts 1 (cancel) and 2 (stock and coupon), no cases listed. Part 3 (the delete guard) is still to be confirmed.
- Mentor: 39 cases over HTTP through the real app, on in-memory data with a simulated rollback and a simulated conflict. **Not run against Atlas.**

**Impact on other tasks**
- **P6-T04:** add a small function next to `cancelMyOrder`, with `{ _id }` and `CANCELLABLE_STATUSES`; the reason is required there. Return the staff shape (P6-T01), not `toCustomerOrder`.
- **P6-T02:** use the same pattern and `ORDER_STATUS_CHANGED`. Moving an order to `packing` and a customer's cancel can meet: whoever writes first wins.
- **P6-T01:** its `status` index will help the delete guard as well.
- **P7-T01 (emails):** send after `cancelOrder` returns, never inside: the transaction may run twice.
- **P7-T02 (report):** leave out `cancelled` orders; `voided` is not money owed.

### Admin order queue (P6-T01)
The learner accepted the four proposals of part 1 (marked below), then asked the mentor to write the whole task. The choices of parts 2 and 3 are the mentor's, explained to the learner afterwards; they may revisit any of them. Sources through Context7: MongoDB Manual ("The ESR (Equality, Sort, Range) Guideline"; "Use Indexes to Sort Query Results"; "Explain Results"; "$regex"), Mongoose docs ("Populate", "What If There's No Foreign Document?"), Zod docs (`z.string().pipe()`), Express docs ("Migrating to Express 5", the query parser). The pages are the current docs; Mongoose 9.12.3, Zod 4.6.7 and Express 5.3.0 are installed.

**Endpoints (admin and order operator, `orders/order.admin.routes.js`)**
- `GET /api/v1/admin/orders`: the queue and the search. Every filter is optional, and they combine (AND).
- `GET /api/v1/admin/orders/:id`: one whole order, any customer's.
- There is no ownership check: the role is the only protection, so the guard is set once for the whole router.

**Filters**
- **`status`: one or several with commas** (`status=accepted,packing`). *Accepted by the learner.* The value is always one text; it is split, then every piece is checked. Rejected: repeating the key (text for one value, array for two; it now answers `400`). The customer's list still takes one status.
- `paymentStatus` (one value), `from` / `to` (as in the audit log: full date and time, both ends inclusive, `from` after `to` -> `400`). A `+` in a URL means a space, so an offset is sent as `%2B02:00`, or the time with `Z`.
- **`orderNumber`: a part is enough**, any case, regex characters escaped. On the phone people read only the end. Cost: an unanchored regex cannot use an index well; accepted, staff search one order at a time.
- **`email`: the whole address** (`emailSchema`; a part -> `400`). It is turned into a user id first (`findUserIdByEmail` in `user.service.js`), and the existing `userId` index does the rest. No such account -> `200` with `[]`. Rejected: a partial match, as in `/admin/users`: "gmail" would put thousands of ids into the filter.
- `customerId`, but not together with `email` -> `400`: both say which customer, and one would silently win.

**Oldest first by default** (`sort=createdAt`; `-createdAt` is newest first). *Accepted by the learner.* It is a work queue: who waits longest is served first. Cost: without a status, page 1 holds the oldest finished orders, so an "all orders" screen sends `-createdAt`. `_id` always turns with `createdAt`, or the index could not give the order.

**The row is a summary** (`toStaffOrderSummary`). *Accepted by the learner.* The customer's row plus `paymentStatus`, `paymentStatusLabel`, `customer { _id, name }` and `governorate`.
- The name comes from `populate`: one more query for the whole page. Rejected: `recipientName` (who receives the parcel, maybe not the customer); whole orders.
- Phone and email show only when one order is opened.

**The whole order for staff** (`toStaffOrder`) = `toCustomerOrder` + `customer` with email and phone, the staff ids (`statusHistory.by`, `cancellation.cancelledBy`) and `allowedActions`. A field added for the customer shows for staff too. The ids come without names, as in the audit log.

**`allowedActions`: what staff can do now**, as the state it leads to: the next status, `paid`, `cancelled`
- Calculated on the server, so the client needs no copy of the rules. The forward moves are `NEXT_ORDER_STATUS` in `order.constants.js`; P6-T02 must use the same map.
- **Advice for the screen, never the guard.** The order can change after it was read, so each action still checks inside its own update.

**Two indexes.** *Accepted by the learner.* `{ status, createdAt, _id }` for the queue (a few statuses with `$in` are merged in order, without a sort in memory) and `{ createdAt, _id }` for the list without a status. Rejected: one for each filter (`paymentStatus` nearly always comes with a status); only the first (the full list would be sorted in memory).

**`escapeRegex` moved from `user.service.js` to `common/utils/`:** two modules use it now, and a protection must not exist in two copies.

**Verification**
- Mentor: ESLint and Prettier clean; 56 checks over HTTP through the real app, on in-memory data. **Not run against Atlas**, and `explain()` was not run, so the use of the two indexes is what the docs say, not something measured here.
- Learner: nothing confirmed in Postman yet.

**Impact on other tasks**
- **P6-T02, P6-T03, P6-T04:** answer with `toStaffOrder`. `order.userId` must be populated for it.
- **P6-T02:** if staff write a `note` on a status, add it in `toHistoryEntry` (everyone sees it) or in `toStaffOrder` (staff only).
- **P6-T03:** `paidAt` goes into `toCustomerOrder`, `paymentConfirmedBy` only into `toStaffOrder`.
- **P7-T02 (report):** it needs the same `from` / `to` rules; that will be their third use, so move them to `common` then.
- **Web frontend:** its queue expects whole orders; it must read `firstItemTitle`, `itemCount` and `governorate`, and expect `400` for a part of an email.

### Order status transitions (P6-T02)
All five proposals below were accepted by the learner. At their request the mentor wrote the code. Design: `docs/design/order-state-machine.md`, T1 to T4. Sources through Context7: Mongoose docs ("How to Use `findOneAndUpdate()`": Atomic Updates, Undefined Values in Updates; "Transactions"; "Validation": Update Validators), MongoDB Manual (`$set`; "In-progress Transactions and Write Conflicts"), `postman-runtime` docs. The pages are the current docs; Mongoose 9.12.3 is installed.

**One endpoint for each step (admin and order operator)**
- `POST /api/v1/admin/orders/:id/accept`, `/pack`, `/ship`, `/deliver`. Answer: `200 { order }`, the shape of `GET /admin/orders/:id`.
- The client asks for a step and never sends a status, as with cancelling (P5-T05) and as decided in P1-T09. Only `/ship` has a body.
- Rejected: one `PATCH /:id/status` with `{ status }`. Less code, but its schema must refuse `pending` and `cancelled`, and accept shipment data with `shipped` only.
- Unknown order -> `404`. Any other status (a skipped step, a step back, the same button twice, a final status) -> `409` with the current label.

**One shared function: `moveOrder(actor, orderId, fromStatus, { extraFields, now })`**
- The caller says where the order must be **now**; where it goes comes from `NEXT_ORDER_STATUS`. A skip or a step back cannot even be written.
- The expected status is in the filter of the update, so of two staff members pressing together one wins and the other gets `409`.
- No `returnDocument: 'before'`, unlike `cancelOrder`: only one status is allowed, so the old one is already known.
- `extraFields` go into the same `$set` as the status, so no order is `shipped` without `shippedAt`. `status` is written last, so they cannot replace it.
- `now` is sent by a step that saves its own time, so `shippedAt` and the history entry hold the same moment.
- The answer is read by `getOrder` **after** the transaction: it reads without the session, so inside it would still see the old status.

**The move and its audit entry are one transaction**, like stock, prices and cancelling. Rejected: two separate writes. `statusHistory` also says who and when, but the audit log could miss an entry and nobody would know.

**Shipment data**
- `/ship`: optional `carrier` (at most 100) and `trackingNote` (at most 500), practical limits. An empty text is not stored.
- **The customer sees both.** It is the first thing they ask after "shipped". Cost: staff must not write internal remarks there. Rejected: showing only the carrier (a tracking number would have no place).
- `'shipment.deliveredAt'` is set by its path. `$set` with a whole `shipment` object would erase the carrier and `shippedAt`.
- **Known gap, accepted:** a wrong tracking note cannot be corrected, because a second `/ship` is a `409`. Rejected for now: `PATCH /:id/shipment` (a whole endpoint, with its audit, for a rare case).
- No `note` on a step: the field exists in the history, the task does not ask for it, and nothing writes it.

**`explainRefusedCancel` is now `explainRefusedChange`**, with a neutral message ("This step is not allowed now; ..."), shared by `cancelOrder` and `moveOrder`. The text of a refused customer cancellation changed with it; the `409` did not.

**The race is proved by Scenario C in `scripts/check-race.js`.** Postman's default run sends one request after the other, which shows the `409` but not two requests at the same moment. Each request carries another carrier, so the script also sees whose data was saved.

**Verification**
- Learner, in Postman: accept and pack, no cases listed. Ship, deliver and `npm run check:race` are still to be confirmed.
- Mentor: ESLint and Prettier clean; 55 checks over HTTP through the real app, on in-memory data; the script against a fake API (passes when the guard works, fails when it does not). **Not run against Atlas.**

**Impact on other tasks**
- **P6-T03:** same pattern, with three conditions in the filter; not through `moveOrder`, because the order status does not change. `explainRefusedChange` tells only the order status, so "already paid" needs its own words.
- **P6-T04:** reuse `cancelOrder` (P5-T05) and answer with `getOrder`.
- **P6-T05:** four new endpoints for the permissions table.
- **P7-T01 (emails):** send after `moveOrder` returns, never inside the transaction, which may run twice.
- **P7-T04 (returns):** the return window starts at `shipment.deliveredAt`. Orders moved to `delivered` by hand in Atlas do not have it.
- **Web frontend:** `sendAction` sends `PATCH /:id/status`; it must call one endpoint for each action (`accepted` -> `/accept`, `packing` -> `/pack`, `shipped` -> `/ship`, `delivered` -> `/deliver`).

### COD payment confirmation (P6-T03)
The learner accepted both proposals (marked below). At their request the mentor wrote the code. Design: `docs/design/order-state-machine.md`, section 2, P1. Sources through Context7: Mongoose docs ("How to Use `findOneAndUpdate()`"; "Transactions"). The pages are the current docs; Mongoose 9.12.3 is installed.

**`POST /api/v1/admin/orders/:id/mark-paid` (admin and order operator)**
- A separate action, not a part of `/deliver`: decided in P1-T09. Answer: `200 { order }`, the shape of `GET /admin/orders/:id`.
- No body: who confirmed comes from the token, and the time from the server. It means the whole `total` was received; part of the amount cannot be recorded.

**`markOrderPaid(actor, orderId)`**
- One update with three conditions in its filter: `delivered`, `cod`, payment `pending`. A second click matches nothing, so the first `paidAt` is never replaced. `getAllowedActions` checks the same three, but only as advice for the screen.
- Not `moveOrder`: the order itself does not move, so `status` and `statusHistory` stay as they are.
- The update and its audit entry (`order.payment_status_changed`) are one transaction, as in P6-T02.
- No new scenario in `scripts/check-race.js`: the guard is the same idea that Scenario C proves.

**A refused payment has its own message (`explainRefusedPayment`).** *Accepted by the learner.* An order that is already paid says so; any other one gets its status label. Both are `409`. Rejected: adding the payment to `explainRefusedChange` (cancelling and `moveOrder` share it, so packing a paid order could answer "already paid", which is not the reason); leaving it as it was ("Delivered" does not explain a refusal).

**No way back from `paid`.** *Accepted by the learner.* **Known gap:** a payment confirmed on the wrong order stays `paid`, and the sales report will count it. The audit log says who did it and when. Rejected for now: an endpoint that returns it to `pending` (it could also erase a real payment, so it would need a required reason, probably admin only, and its own audit).

**Who sees what:** `paidAt` is in `toCustomerOrder` (so staff see it too); `paymentConfirmedBy` is a staff id, so it is only in `toStaffOrder`.

**Verification**
- Mentor: ESLint and Prettier clean; 19 checks over HTTP through the real app, on in-memory data. **Not run against Atlas.**
- Learner: nothing confirmed in Postman yet.

**Impact on other tasks**
- **P6-T05:** one more endpoint for the permissions table.
- **P7-T02 (report):** choose which date an order counts on: `createdAt`, `shipment.deliveredAt` or `paidAt`. No index covers `paidAt`.
- **P7-T04 (returns):** a refund never changes `paymentStatus`; it lives on the ReturnRequest.

### Staff cancellation (P6-T04)
The learner accepted both proposals (marked below). At their request the mentor wrote the code. Design: `docs/design/order-state-machine.md`, T5 to T7. Sources through Context7: Zod (`trim()` and `min()` run in the order they are written), MongoDB Manual ("Transactions in Applications": the callback API runs the transaction again after a `TransientTransactionError`). Zod 4.6.7 and Mongoose 9.12.3 are installed.

**`POST /api/v1/admin/orders/:id/cancel` (admin and order operator)**
- From `pending`, `accepted` and `packing`. From `shipped` on, or already cancelled -> `409`. Answer: `200 { order }`, the shape of `GET /admin/orders/:id`.
- Its own endpoint, not the customer's with an `if` on the role: the two differ in whose order, from which statuses, whether a reason is required, and the shape of the answer.

**`cancelOrderAsStaff(actor, orderId, reason)`** gives `cancelOrder` (P5-T05) the staff's rules: `{ _id }` and `CANCELLABLE_STATUSES`. The code of `cancelOrder` did not change.
- It answers with `getOrder`: the order from `cancelOrder` holds the customer's id only, not the name and contact.

**The reason is required, and only must not be empty (accepted proposal).** Spaces only counts as empty; at most 500 characters. Rejected: a minimum length. It would refuse a clear short reason and still accept "..........".
- The customer reads it word for word (P1-T09), so staff must not write internal remarks in it.

**Every unit goes back to the stock, a damaged one included (accepted proposal).** The damaged unit is taken out afterwards with a stock adjustment (`damaged`), so the ledger tells what happened: an order was cancelled, then a unit was damaged. Rejected: choosing at cancel time what goes back (it changes `cancelOrder` itself).
- Known gap, accepted: an order operator may not adjust stock. Until an admin or a catalog manager does, the damaged unit is for sale.

**Verification**
- Mentor: 23 checks over HTTP through the real app, on in-memory data with a simulated rollback. **Not run against Atlas.**
- Learner: Postman still to be confirmed.

**Impact on other tasks**
- **P6-T05:** one more endpoint for the permissions table.
- **P7-T01 (emails):** staff and customer both cancel through `cancelOrder`; send after it returns. `cancelledByRole` says who did it, and the reason can go in the email.

### Permissions matrix and role check (P6-T05)
The learner accepted the first three proposals (marked below). At their request the mentor did the whole task. Sources through Context7: Postman Learning Center ("Intro to scripts": run order; "Test collections and folders"; `pm.sendRequest`; `pm.test` with `done`; "Variable scopes"). No application code changed.

**`docs/design/permissions-matrix.md`: every endpoint, all five callers, and the ownership rule.** 59 endpoints today.
- **Filled from the decisions, then compared with the code (accepted proposal).** Rejected: copying it from the routes files. It would always agree with the code, even where the code is wrong.
- **A task that adds an endpoint adds its row, and its request in the collection, in the same task (accepted proposal).** Rejected: one update at the end (P7-T06); the table would be wrong during all of Phase 7, and people would trust it.
- The learner accepted that the mentor writes the rows and the learner fills them, then asked the mentor to do all of it.

**The check is a Postman collection in `postman/`, made to be imported.** Automated tests are still deferred; this runs in the tool the project already uses.
- **One request for each endpoint, and a script on the folder that repeats it with the token of every role.** Rejected: one request for each caller (295 requests to keep right by hand); a data file with one row for each role (the setup would run again for every row).
- **Every endpoint, not one for each group** as the task asks: with the script, the extra cost is one request each.
- **A request that would change data uses an unknown id or an empty body.** `404` or `400` then means "the guard let the caller in", and nothing is written. An unknown route is a `404` too, so its message is refused. The real `200` / `201` answers are in the other folders.
- **Another customer's id must get the same answer as an unknown id,** message included, or the difference would say that the id exists.
- **Every ownership refusal is also sent as the owner, who must get `200`** (folder 3d, added in the review). Without it, an endpoint that answers `404` to everybody passes the ownership check.
- Tokens are kept in the environment, never in the collection, so the collection can be exported safely.

**Result: no mismatch between the decisions and the code.**

**Verification**
- Mentor: the matrix against the live Express routers (59 = 59, none missing or extra). The collection with newman against the real app and a temporary local MongoDB 8 replica set, so with real transactions: every test passes, also on a second run and when a zone for Cairo already exists. Nine faults put into copies of the code (an open guard, a missing guard, a closed guard, a renamed route, no owner in the query, a role taken from the body) were all caught. **Not run against Atlas, nor in the Postman app.**
- Mentor, in the review: run again from the start with the same kind of database, 502 checks pass. Six faults were caught, two of them (an address or cart update that always answers `404`) only because of folder 3d.
- Learner: the run in Postman is still to be confirmed.

**Impact on other tasks**
- **Phase 7 and 8:** every new endpoint adds its row and its request.
- **P7-T05 (seed):** the collection creates its own four accounts and does not need the seed.
- **P7-T06:** `postman/` exists; the main collection goes next to it.

### Order emails (P7-T01)
At the learner's request the mentor wrote the whole task. The learner read it, asked about four points, and then an independent review found the problems marked "(review)". Sources: the installed `resend` 6.41.0 (it returns `{ data, error }`), Resend docs ("Errors", "Account Quotas and Limits", "Rate Limit"), Mongoose 9.12.3 (`populate` uses the session of its query), Node.js docs ("Events").

**Four emails, one for each of these steps:** placed, shipped, delivered, cancelled (by the customer or by staff). Nothing for accepted, packing or paid, and nothing for a refused step. The text is in `orders/orderEmail.service.js`; `order.service.js` only says that a step happened.

**Sent after the transaction, never inside it.** The callback of a transaction may run more than once, and an email cannot be undone. With the send moved inside on purpose, 60 orders gave 448 emails instead of 60.

**A direct call from the service, not an `EventEmitter`.** Reading `placeOrder` shows that it sends an email. Rejected: an emitter. It keeps orders and emails apart, which pays off with several listeners; here there is one, and it would hide the flow without making the email any safer.

**Not awaited, so `sendOrderEmail` must never reject.** The customer does not wait for Resend, and a failed email cannot fail an order that is already saved. Nobody would catch its error, and an unhandled rejection stops the server (`server.js`), so everything is inside its `try`.
- Known limit, accepted for the MVP: one try only. An email is lost when Resend is down, when many are sent at once (`429`), or when the server stops at that moment. The full fix is a queue or an outbox.

**No text written by the customer goes into an email (review).** Not the name, and not their own cancel reason; the reason is shown only when staff wrote it. Register does not prove that an address belongs to the person, so anyone could register someone else's address and make the store send them a phishing link. This replaces the note in P6-T04 that the reason can go in the email: only the staff's reason can.
- **`POST /orders` has a rate limit (review):** 10 requests in 15 minutes for each customer account (`ORDER_RATE_LIMIT_MAX`, `ORDER_RATE_LIMIT_WINDOW_MINUTES`), then `429`. Refused orders count too. By account and not by IP: many customers can share an IP, and this route always knows the account. Without it, one customer used up a quota of 100 emails in two seconds, and then the password reset of everybody else failed.
- Known gap: several accounts can still do it slowly. The full fix is verifying the email at register, outside the MVP.

**The order is read again inside the transaction, not after it (review).** `findOrderWithCustomer` is now the last step of every staff change. This replaces "answer with `getOrder` after the transaction" (P6-T01, P6-T02, P6-T04). When that read failed, the order was already shipped, the client got `500`, and the second try got `409`: the email could never be sent. Now everything is undone and the second try works.

**The log says why an email failed (review):** Resend's name, status and message, with every email address replaced by `<email>`. The name alone is not enough: `validation_error (403)` is both "test sender" and "domain not verified".
- With `onboarding@resend.dev`, every customer except the owner of the Resend account gives such a line. That is expected.

**Text:** plain, as in P2-T07. Money through `Intl.NumberFormat`, time through `Intl.DateTimeFormat` with `Africa/Cairo`. For display only. The line about paying in cash is left out when the total is 0.

**Verification**
- Mentor: 40 checks over HTTP on a temporary local MongoDB with real transactions and a fake Resend, with failures put in on purpose. **Not** on Atlas, not with a real email, and not in the Postman app.
- Learner still to confirm: an order from an account with the Resend owner's address, and its email in the inbox.

**Impact on other tasks**
- **P7-T04 (returns):** the reason of a return is written by the customer, so it never goes into an email.
- **P7-T05 (seed):** orders made through the services send real emails. Use `delivered@resend.dev` addresses, or an invalid key while seeding.
- **P7-T06 (README):** list the known limits above.
- `npm run check:race` sends emails to `@example.com`, which Resend's test sender refuses. Do not run it with a verified domain.

### Sales summary report (P7-T02)
At the learner's request the mentor wrote the whole task; points marked "(review)" come from an independent review. Sources: MongoDB Manual ("Aggregation Pipeline Optimization", "Expressions", `$facet`), Mongoose docs ("Aggregate": a pipeline is not cast), Zod docs (refinements). Mongoose 9.12.3 and Zod 4.6.7 are installed.

**`GET /api/v1/admin/reports/sales?from=&to=` (admin only)** answers `{ report: { from, to, revenue, paidOrders, averageOrderValue, ordersByStatus, couponOrders, totalDiscount } }`, amounts in piasters. It lives in a new module, `reports`: it reads the models of other modules and nothing reads it.

**What each number means**
- `revenue`: the `total` of orders that are `delivered` **and** `paid`: cash that staff confirmed, after the discount and with the delivery fee. Both statuses are checked (review), although only a delivered order can become paid today: an order repaired by hand in the database must not turn a cancelled one into revenue.
- `averageOrderValue`: `revenue / paidOrders`, rounded to a whole piaster, `0` without paid orders.
- `ordersByStatus`: all six statuses, cancelled included, with `0` where there are none.
- `couponOrders`, `totalDiscount`: every order that is not cancelled, also those still on their way. So they are about more orders than `revenue`; do not divide one by the other.

**An order counts on the day it was placed (`createdAt`).** Rejected: `paidAt`. It follows the cash, but unpaid orders have none and no index covers it. Cost: the report of a past month can still grow when one of its orders is paid later.

**The day boundary is Cairo, and the client sets it.** The API takes two exact moments, both included; the dashboard sends the first and the last millisecond of its Cairo days. Rejected: plain days in the API, which would bring time zones and summer time into the server for one screen.

**At most 366 days, plus one hour (review).** 366 Cairo days that start in summer time and end in winter time are one hour longer than 366 x 24 hours, and a range that is allowed was refused. The limit itself is a practical choice: one request must not read every order ever placed.

**One `$group` by status and payment status, then small sums in JavaScript.** MongoDB returns a handful of rows, not the orders. Rejected: `$facet` with one pipeline for each number, which goes through the same orders several times. No new index: `$match` uses `{ createdAt: 1, _id: 1 }`.

**The router's guard is the widest one, admin and catalog manager; `/sales` adds `authorize(ADMIN)` (review).** With only `authenticate` on the router, a report added later without its own `authorize` would be open to customers.

**The `from` / `to` rule moved to `common/validators/dateRange.js`:** this is its third use, as promised in P6-T01. Same behaviour and message in the audit log and the order queue.

**Verification**
- Mentor: 32 checks over HTTP on a temporary local MongoDB, and the permissions collection. The review compared the report with its own sum over 33 orders made through the API and 3000 random ones: all equal. **Not** on Atlas nor in the Postman app.
- Learner still to confirm in Postman: a range with orders you can count by hand; no `to`, and a reversed range -> `400`; a catalog manager -> `403`.

**Impact on other tasks**
- **P7-T04 (returns):** a refund lives on the return request, so a refunded order stays in `revenue`.
- **P7-T05 (seed):** `createdAt` is set by Mongoose, so all seeded orders fall on the day of the seed.

### Low-stock report (P7-T03)
At the learner's request the mentor wrote the whole task; points marked "(review)" come from an independent review. Sources: MongoDB Manual (`$sort`, "Sort Consistency"; "Compound Indexes"), Zod 4.6.7 (`default()` is used as it is). Mongoose 9.12.3 is installed.

**`GET /api/v1/admin/reports/low-stock?threshold=&page=&limit=` (admin and catalog manager)** answers `{ variants: [{ variantId, productId, title, sku, size, color, stock }] }` and `meta`. At or below the threshold, lowest first.

**The threshold:** the request's, else `LOW_STOCK_THRESHOLD`, else 5. One number for the whole store, not one for each product.
- `0` is allowed ("what is sold out?"). An empty `?threshold=` is `400`: `Number('')` is 0, so it would quietly mean "sold out only". The same trap was open in the config, where an empty line in `.env` became 0; now the server stops and names the key (review).
- The dashboard always sends its own number, so the setting is for other clients.

**Only active variants of active products. A hidden category does not matter,** unlike in the store's "can be bought" rule: a category is often hidden for a season, and its stock is still managed. Cost: the list can show something that shoppers do not see now.

**Hidden product ids first, then `find` and `countDocuments` on variants (review).** The same idea as `findListedCategoryIds` (P3-T06). It replaced a `$lookup` that joined every low variant to its product before cutting out one page of 20: right rows, wasted work. With 20,000 variants, 6 ms instead of 170 ms. The dashboard's home page asks for this list too.
- Known and accepted: these are three reads, not one moment. While stock is changing, the total can be off by a few rows.

**New index `{ isActive: 1, stock: 1, sku: 1 }` on variants:** the field with one value, then the one with a range that is also the sort, then the tie-breaker. Without it the same page read about 4,700 variants instead of 24 (5,000 in the test). Cost: one more index to update on every stock change.

**The SKU breaks ties.** Many variants have the same stock, and MongoDB may return equal rows in any order, so a row could be on two pages or on none. The SKU is unique and people can read it.

**Verification**
- Mentor: 35 checks over HTTP on a temporary local MongoDB, the query plan included, and the permissions collection. **Not** on Atlas nor in the Postman app.
- Learner still to confirm in Postman: `threshold=5`; hide a variant and ask again; `403` as an order operator. Atlas builds the index when the server starts.

**Impact on other tasks**
- **P7-T05 (seed):** include low stock, one hidden variant and one hidden product, so this report has something to show.
- **P7-T06 (README):** `LOW_STOCK_THRESHOLD`, `ORDER_RATE_LIMIT_MAX` and `ORDER_RATE_LIMIT_WINDOW_MINUTES` are new settings. All have defaults.

### Return requests (P7-T04)
At the learner's request the mentor wrote the whole task; points marked "(review)" come from an independent review. Sources: MongoDB Manual ("Partial Indexes", "Unique Indexes"), Mongoose docs (indexes, `findOneAndUpdate`), Zod docs (`refine`). Mongoose 9.12.3 and Zod 4.6.7 are installed.

**Endpoints**
- `POST /users/me/orders/:id/return-requests` with `{ items: [{ variantId, quantity }], reason }` -> `201`.
- `GET /users/me/return-requests`: `page`, `limit`, optional `orderId`.
- `GET /admin/return-requests` (admin, order operator): `page`, `limit`, optional `status`.
- `PATCH /admin/return-requests/:id` (admin, order operator) with `{ status, rejectionReason? }` **or** `{ refundStatus: "refunded_manually" }`.

**Three states that never mix.** The goods (`status`), the money (`refundStatus`) and the order. The order, its payment and the stock are never changed: the order is a receipt, and a person decides whether a returned item can be sold again. Tables: `docs/design/order-state-machine.md`, section 3.

**One open request for each order, kept by the database:** a partial unique index on `orderId` for `requested` and `approved`. Rejected: only an `if`. In a test two requests sent together both passed it.

**Never more units back than were bought, over all the requests.** Every request that is not rejected counts.
- The first index is not enough: a request can be created **and closed** between our read and our insert. So each request has a `numberInOrder` (1, 2, 3...) with its own unique index. Two requests that read the same past want the same number, and one is refused. Without it, a test got 4 units back of 3 bought.
- Rejected: a transaction (it does not notice a new document), or a lock on the order (it would change the order).
- The number is the highest one plus one, not the count (review). After a delete by hand in Atlas, the count gave a number that was taken, and the order could never be returned again.
- Cost: a hidden field and one more index.

**Too many units -> `400` when it is more than was bought, `409` when earlier returns are the reason.** The first request could never be right; the second would have been right before.

**The window:** `RETURN_WINDOW_DAYS` (14 by default) x 24 hours after `shipment.deliveredAt`. The order carries the result as `returnableUntil`, calculated on every read, and the same value is checked. Rejected: saving it on the order, so a change of the setting would not touch old orders. An order without `deliveredAt` (moved by hand) -> `409`, contact the store.

**A rejection needs a reason, and the customer reads it.** The same rule as a cancellation by staff.

**A refund is confirmed only when the order is marked as paid (review).** Else `409`. Before, staff could give back money that the store had never recorded. Checked inside the transaction, so the refused change is undone.

**An `approved` request can only become `received` (known gap).** If the customer keeps the items, it stays open and blocks another return of that order. Allowing "reject" from `approved` was tried and taken back: when one staff member approves and another one rejects at the same moment, both would succeed one after the other, and the rejection would silently win. It needs the client to say which status it saw.

**The customer never sees staff ids; staff see the customer's phone in the list,** because they call to collect the items and a request has no page of its own.

**Audit:** `return_request.status_changed` and `return_request.refund_status_changed`. Creating a request is not audited: the request itself says who and when. **No email:** not in the task. If one is added, the customer's reason must stay out of it (P7-T01).

**Differences from the frontend's mock:** `rejectionReason` is required to reject; the customer's history has no `by`; two audit actions instead of one; new fields `returnableUntil`, `rejectionReason`, `statusLabel`, `refundStatusLabel`, `byRole`; new `409` answers (no units left, order not paid, try again).

**Verification**
- Mentor: 155 checks over HTTP on a temporary local MongoDB, with real simultaneous requests, and the permissions collection. The review added 220 of its own. **Not** in the Postman app. On Atlas only: both unique indexes exist, and the seeded requests can be read.
- Learner still to confirm in Postman: a second request while one is open -> `409`; reject without a reason -> `400`; a refund before mark-paid -> `409`; another customer's order -> `404`.

### Full seed script (P7-T05)
At the learner's request the mentor wrote the whole task; points marked "(review)" come from an independent review. Sources: Node.js 24 docs ("Test runner": mock timers with `apis: ['Date']`; `util.parseArgs`), Mongoose docs (`Model.init()`), Resend docs ("Send Test Emails"), MongoDB Manual (`transactionLifetimeLimitSeconds`).

**Two commands**
- `npm run seed` adds what is missing and changes nothing else.
- `npm run seed -- --wipe=<database name>` deletes everything first.
- `seed:admin` stays for a real store. Both use the same `ensureAdmin`.

**Everything goes through the Zod schemas and the services of the app.** So the stock, the coupon uses and the audit log are right without any code that counts them. The only direct write is the wipe. Rejected: inserting orders directly, which is faster but needs a second copy of the stock and audit rules.

**The dates come from a pretend clock** (`seed/clock.js`): each step runs as if it were that day, so `createdAt`, the history, the order number and the audit log all agree. Rejected: correcting the dates afterwards, which is a direct write to many places that must match.
- Cost: a test tool in a script, and a trap. A schema default of `Date.now` keeps the real clock, so the two history defaults are now `() => new Date()`. Write new models like that.
- The clock is one for the whole process, so steps cannot run side by side.

**No email can leave:** `disableEmails()` in `sendEmail.js`, a switch that the server never uses and that refuses in production. Rejected: a wrong API key in `.env`, which depends on nobody forgetting it.

**The wipe:** production refused, the database name typed by hand and compared, name and host printed first, one transaction. It deletes documents, not the database, so the indexes stay, the Atlas Search index too.

**On a clash with other data it stops before writing anything** and names every clash. Rejected: adapting to what is there, which gives a store that is half demo.

**What is already there is found by email, SKU, name, code and address label;** an order by its customer and its exact time. So demo data that somebody deleted, or an address they renamed, comes back on the next run.

**`SEED_ADMIN_EMAIL` may not be a demo email (review).** It was accepted, and Mona became an admin.

**It is slow on a far database, and it says so (review).** Over 1,000 small requests one after the other: about 7 seconds on a local database, 8.5 minutes on Atlas at 360 ms a trip (measured before the reads were reduced by about 14%). The orders print their progress. Rejected: placing orders side by side, because their stock changes would be out of order in the audit log.

**Verification**
- Mentor: 1,105 checks on a temporary local MongoDB (second run, refusals, wipe, conflicts, every role over HTTP, the permissions collection and `check:race` on seeded data), and 9 kills in the middle, each finished by the next run. The review killed it at 14 other places.
- On the learner's Atlas cluster: one full run on a new database, all four roles can log in, search works.

**Impact on other tasks**
- A new model must be imported by the seed (directly or through a service), or the wipe does not know it.

### README, final ERD, Postman export (P7-T06)
At the learner's request the mentor wrote the whole task; points marked "(review)" come from an independent review. Sources: Postman Learning Center (exporting, importing, variables), MongoDB Manual ("Connection Strings", converting to a replica set), Atlas docs, npm docs (the `--` separator), Resend docs (errors).

**The README is for somebody who has never seen the project.** It holds what they need to start and to call the API, and links to `docs/` for the reasons. It was followed word by word from a fresh clone, twice by the mentor and once by the reviewer.

**Atlas is the recommended database, a local one the second choice.** Search needs MongoDB Search, so on a plain local MongoDB `?q=` answers `500`. Cost: an account is needed.

**Both rate limits are 100 in the developer's own `.env`.** The Postman collection and `check:race` need more than 10. Rejected: higher defaults, which would weaken a real store.

**The design docs follow the code.** `erd.md` and `data-model.md` were compared field by field and index by index with the Mongoose schemas by a script; every move in `order-state-machine.md` was tried over HTTP with every role; the 65 endpoints of the matrix were compared with the routers.
- Three sentences promised too much and now say so (review): one active admin at all times, at most 10 addresses, one default address. Requests at the same moment can break them. The code did not change: this was accepted in P2-T05 and P2-T09.

**A small script checks exported Postman files, `scripts/check-postman.js`.** It prints where a secret is and its kind, never the value. Rejected: `git grep`, which prints the line with the secret in it. Cost: it knows common names and shapes only, so a clean result is not a proof.

**The main collection goes to `postman/ecommerce-api.postman_collection.json`,** exported by the learner from the Postman app. Not there yet: `postman/README.md` has the steps.

**No secret** in the tracked files, the new files or the Git history (searched by shape and by name).

**Verification**
- Mentor: 37 steps from a fresh clone, 1,058 checks of the ERD and the data model, 285 moves, all diagrams and links. **Not** in the Postman app.
- Learner still to do: export the main collection, run `node scripts/check-postman.js`, and run the permissions collection in the Postman app.

## Additions for the web frontend (after Phase 7)
Asked for by the frontend (its `docs/api-gaps.md`). All are additions: nothing was renamed or removed. Written by the mentor at the learner's request.

- **Cart lines** also carry `slug` and `image` (the first product image, left out when there is none).
- **CORS** exposes `Retry-After`.
- **`GET /admin/categories`** (admin, catalog manager): all categories with `isActive` and `productCount`, paginated.
- **`GET /admin/users?staff=true`**: all staff roles in one list; `400` together with `role`.
- **Audit entries** carry `actorName` and `entityName`, read at request time (`null` once deleted). The audit module gets the model from Mongoose's registry by `entityType`, so it still imports no business module.
- **`GET /admin/products?q=`**: part of a title or SKU, ignoring case, with a regex and not MongoDB Search, so a new product shows at once.
- **`GET /delivery-governorates`** (public): `[{ governorate, fee }]` for active zones. Not paginated, an exception to the list rule: the list cannot be longer than the fixed list of governorates.
- **Staff return requests** carry `orderPaymentStatus`.
- **Not done:** an error `code` on `409` answers (it touches most services and no screen is broken without it), and a color on product images.

## Returns: stock and money (after the learner's manual test)
*Asked for by the learner; written by the mentor.* This replaces the two P7-T04 rules that a received item does not go back into stock and that no refund amount is recorded.

- **Received** puts the items back into stock (ledger reason `return_received`), unless staff send `restock: false` for items that cannot be sold.
- **`refundAmount`** is stored when the request is made: item prices minus their share of the coupon discount, rounded down, without the delivery fee.
- **Sales report:** `refunded` is the sum of the confirmed refunds of the orders in the range, and `revenue` is what was collected minus it. `averageOrderValue` follows `revenue`.
- **Kept as they are:** register says that an email is taken, and an admin may make a customer with orders a staff member. Both are under "Known limitations" in the README.

## API documentation (Swagger UI)
*Asked for by the learner after the MVP; written by the mentor.*

- **Where:** Swagger UI at `/api/v1/docs`, the OpenAPI 3.1 document at `/api/v1/docs/openapi.json`. Public in every environment: it describes the API and holds no data.
- **Request schemas** are converted from the Zod schemas the routes use (`z.toJSONSchema`, `io: 'input'`), so they cannot drift from validation. Rules between two fields have no JSON Schema form and are written in the description.
- **Response examples** are written by hand in `src/docs/examples.js`, and the response schemas are read from them. Nothing checks them against the services: a change of a response needs a change there.
- **Why not `swagger-jsdoc`:** YAML in comments would be a second copy of every rule. The only new package is `swagger-ui-express`. The install analytics of its dependency (`@scarf/scarf`) are turned off with `scarfSettings` in `package.json`.
- **Guard against drift:** `npm run check:docs` compares the operations with the permissions matrix and with the routers, and validates every body example.
- **A new endpoint** adds its operation in `src/docs/operations/`, next to its row in the matrix and its Postman request.
- **Folder:** `src/docs/`, outside `modules`: it is not a business area, and it only reads the modules' validation files.

## Open (the learner decides during `/plan-task`)
- **The server accepts requests before the unique indexes exist on a brand-new database (P7-T05).** Measured: 0.1 seconds when idle, up to 2.8 under load. In that time two open return requests of one order were both accepted, and with such a duplicate the index is never built, without any message. A database that already has its indexes is not affected. The seed waits for them. The mentor suggests that the server waits too, before it starts to listen, and logs an index that fails.
- **The server listens on `localhost` only** (`src/server.js`). Fine for now, but it must change before a deploy.
- **An `approved` return whose items never arrive (P7-T04)** has no way out.
- Subfolders inside `catalog` (promised for the end of Phase 3, P3-T04): it now has 26 files. The mentor suggests staying flat, since the file prefix already gives every file one obvious home.

## Libraries
**In scope (verify the latest version before using):** `express`, `mongoose`, `zod`, `jsonwebtoken`, `bcrypt` (or `bcryptjs`), `helmet`, `cors`, `express-rate-limit`, `dotenv` (or Node's `--env-file`), `morgan`, `slugify`, `resend`, `nodemon` (or `node --watch`), ESLint, Prettier.

**Deferred:** `multer`, `sharp`, a cloud storage SDK, `jest` or `vitest`, `supertest`, `mongodb-memory-server`, `swagger-ui-express`, `swagger-jsdoc`, `node-cron`, and the raw-body / HMAC handling needed for webhooks.

The authentication libraries are assumed to be familiar from the course. The learner will say if any library is new.

## Deployment (2027-01-01)

The learner brought deployment into the project after the MVP was finished (`01-scope.md` had left it out).

- **Frontend:** Vercel (Hobby plan, personal and non-commercial use).
- **Backend:** Render, free web service, in Frankfurt next to the database. The API is written as one long-running process: the rate limits are counted in its memory, and order emails are sent after the response. On a serverless platform both would need changes.
- **Database:** the existing Atlas database. Its network access list needs the outbound addresses of Render.
- **Code:** a `HOST` setting (default `localhost`, `0.0.0.0` on Render), and a rewrite to `index.html` in the frontend.
- **Accepted limits:** the free service sleeps after 15 minutes without requests and takes about a minute to wake. Without a verified domain, Resend delivers only to the owner of the account.
- The main Postman collection is not added to the repo: Swagger UI covers reading and trying the endpoints.
- **Live:** https://ecommerce-web-rho-nine.vercel.app (site) and the API on Render, reached by the browser as `https://ecommerce-web-rho-nine.vercel.app/api/v1`.
- **The site proxies `/api/*` to Render** (`vercel.json` of the frontend): the network of the learner cannot reach `onrender.com`.
- **`TRUST_PROXY_HOPS=4`,** measured on the live service: visitor, Vercel, Cloudflare, Render. A direct call to Render has 3, so a forged `X-Forwarded-For` there avoids the login limit. Accepted for a demo store; closing it needs a secret that only the proxy sends.
- **Costs:** Render asked for a payment card. The build spend limit is $0. Outbound bandwidth over the free amount would be billed.
