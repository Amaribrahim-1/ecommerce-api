# Learning log: Phase 2 (Auth and users)

One entry per task that reached "Ready" in `/review-task`: date, task ID, the most important feedback, concepts learned. Phase 1 is in `phase-1-foundation.md`.

<!-- entries are appended below -->

## 2026-11-25 - P2-T01 User model

**Most important feedback**
- **Hash in the service, not in a pre-save hook.** Save hooks do not run on `findOneAndUpdate` / `updateOne`, and the password will be changed by later tasks (P2-T06, P2-T08), so a hook could silently store a plain password. One module (`password.service.js`) is the only place that imports `bcrypt`; the field is named `passwordHash` so a plain value looks wrong in review.
- **`select: false` is not enough.** It only affects queries; the document returned by `create()` / `save()` still holds the hash. A `toJSON` transform removes `passwordHash` and `__v` from responses. `.lean()` skips `toJSON`, but lean results come from queries, where `select: false` applies.
- **Uniqueness belongs to an index, not a validator.** `unique` plus `lowercase` makes `A@x.com` and `a@x.com` collide, and the duplicate key (code `11000`) becomes `409` in the central error handler. The index only exists once it is built, and it cannot be built while duplicates exist.
- **bcrypt reads only 72 bytes.** Longer passwords are silently truncated, so Zod must reject them (bytes, not characters: an Arabic letter is 2 bytes). Cost factor lives in config (`BCRYPT_SALT_ROUNDS`, min 10, max 14); each +1 doubles the time.
- **One source of truth for shared constants:** `ROLES` and `EGYPT_PHONE_REGEX` are defined once and used by the schema, Zod and later the authorization middleware. The regex was fixed to accept only the local form `01[0125]` + 8 digits (no optional leading 0, no `+20`).
- **Fields come with the task that uses them (YAGNI):** reset-token fields in P2-T07, `addresses` in P2-T09. `__v` is kept in the database (protects array updates through `save()`).
- **Throwaway code must be removed:** the temporary test routes and the study file were deleted before the commit; the temporary route only proved the criteria in Postman (hash stored, hash hidden, `409` on duplicate email in another case, `400` on bad phone or role).
- **Still open for the learner:** delete the test users from Atlas.

**Concepts learned**
- bcrypt, salt and cost factor, the 72-byte limit, async hashing off the main thread, Mongoose `select: false`, `toJSON` transform, `.lean()`, `versionKey` (`__v`), schema `unique` vs validators, `lowercase` / `trim` setters, `autoIndex`, YAGNI, mass-assignment groundwork (role never comes from the client, enforced in P2-T02).

**Impact on other tasks**
- P2-T02: reuse `EGYPT_PHONE_REGEX` and `ROLES` in Zod; max 72 bytes password rule; role is never taken from the body.
- P2-T03: login asks for `+passwordHash`; compare with `verifyPassword`; token `iat` vs `passwordChangedAt` (seconds vs milliseconds).
- P2-T07 / P2-T09: add reset-token fields (also removed in `toJSON`) and `addresses`.
- Before deployment: turn `autoIndex` off and build indexes separately.
- The agreed folder structure (see `docs/02-decisions.md`) is applied in its own `refactor:` commit, next.

## 2026-11-26 - P2-T02 Register

The learner did not know how to start this task, so most of the code was written by the mentor at the learner's request. This entry therefore explains the whole flow, not only the feedback, so it can be studied and redone alone.

**The request, step by step (`POST /api/v1/auth/register`)**
1. `app.js`: `express.json()` parses the body (bad JSON -> `400`, too large -> `413`), then `/api/v1` goes to `routes.js`, which mounts `authRouter` at `/auth`. `routes.js` only decides prefixes; the module owns its paths.
2. `auth.routes.js`: `validation({ body: registerSchema })` runs first. If Zod fails, the request never reaches the controller: it becomes `AppError(400)` with `details` (one entry per field: `location`, `path`, `message`). The parsed, cleaned body is put on `req.validated.body`.
3. `auth.controller.js`: HTTP only. Reads `req.validated.body`, calls the service, sends `201` with `{ user, token }`. No rules here, no `try/catch` (Express 5 forwards a rejected promise to the error handler).
4. `auth.service.js` `register()`: hashes the password (`users/password.service.js`), creates the user with `role: ROLES.CUSTOMER` written explicitly, signs a token, returns both. No `req`/`res`, so a script could call it too.
5. Errors from any step land in `globalErrorHandler`: Mongo `11000` (duplicate email) -> `409`, Mongoose `ValidationError` -> `400`, anything unknown -> generic `500`.

**Most important points**
- **Mass assignment, defended twice.** The client sends `"role": "admin"`; `z.object` strips unknown keys, so it never reaches the service; and the service sets the role itself instead of relying on the schema default. The service also destructures only the fields it needs (an allow-list). Never pass `req.body` straight to `Model.create()`.
- **Do not check "does the email exist?" before creating.** Two requests at the same moment can both pass the check (a race, "check-then-act"). The unique index is the only real guard; its error is translated to `409` in one place. Cost accepted: register reveals that an email is registered (user enumeration), limited later by rate limiting (P2-T08).
- **Validation order inside the schema:** normalize first (`trim`, `toLowerCase`), then check (`.pipe(z.email())`), so `"  A@X.com "` is accepted and stored as `a@x.com`. Passwords are **not** trimmed (a space is a valid character, and trimming would break login).
- **Password policy:** 8 to 64 characters, no composition rules (NIST/OWASP), and at most 72 **bytes** because bcrypt ignores the rest (`Buffer.byteLength`, an Arabic letter is 2 bytes). `passwordConfirmation` is checked by an object-level `.refine` with `path: ['passwordConfirmation']`, so the error names the field.
- **Zod v4 detail (docs, `when`):** an object-level `.refine` runs only when no *non-continuable* issue happened. A failed regex or min length is continuable, so "bad phone + mismatched passwords" shows both errors; but a **missing** field (`invalid_type`) hides the mismatch error until the next try. Acceptable; the `when` option exists if it ever matters.
- **JWT basics:** a token is `header.payload.signature` (base64url). It is **signed, not encrypted**: anyone can read the payload, so it holds only `sub` (user id) plus `iat` and `exp`. No role inside: it can change while the token is alive, and P2-T03 reads the current user from the database on every request anyway.
- **JWT config is validated at startup:** `JWT_SECRET` at least 32 characters (HS256 key of 256 bits), `JWT_EXPIRES_IN` must have a unit (`15m`, `1d`) because jsonwebtoken reads `"120"` as 120 **milliseconds**. The algorithm is fixed in code (`config.jwt.algorithm = 'HS256'`), and P2-T03 must pass `algorithms: [config.jwt.algorithm]` to `verify()`.
- **Token transport: `Authorization: Bearer` header,** token returned in the body. Header = no CSRF (the browser never sends it alone), CORS `credentials` stays off; cost = a browser client can read it, so XSS on the client could steal it. httpOnly cookie rejected for now (needs CSRF protection, `SameSite`, `Secure`, CORS credentials).
- **Constants shared by Zod and Mongoose** (`NAME_MIN/MAX` in `users/user.constants.js`, like `EGYPT_PHONE_REGEX`): Zod gives good messages at the edge; the schema is the last line of defence for writes that skip Zod (seeds, scripts). One source, so they cannot drift.

**Verification**
- Mentor smoke test in-process (database write stubbed, no real DB): valid body -> `201`, `role: customer` even with `"role": "admin"`, no `passwordHash`/`__v`, token payload `{ sub, iat, exp }` with `exp - iat = 1 day`; duplicate key -> `409 "A record with this email already exists."`; weak password, mismatched confirmation, bad phone, bad email -> `400` naming the field; bad JSON -> `400`. ESLint and Prettier clean.
- **Still for the learner in Postman** (against the real database): `201` and the stored document has `role: customer` and a bcrypt hash; the same email in another case -> `409`. Then delete the test users.

**Concepts learned**
- JWT structure (header, payload, signature), `sub`/`iat`/`exp` claims, HS256 and secret length, signed vs encrypted; Bearer header vs httpOnly cookie (XSS, CSRF); mass assignment and allow-lists; race conditions and check-then-act; unique index as the guard; Zod v4 `trim`/`toLowerCase`/`pipe`, `refine` with `path`, continuable vs non-continuable issues, custom `error` messages; config validation at startup; controller/service split.

**Impact on other tasks**
- P2-T03: login reuses `signAccessToken`; the auth middleware reads `Authorization: Bearer`, calls `jwt.verify` with `algorithms: [config.jwt.algorithm]`, loads the user by `sub`, checks `isActive` and `passwordChangedAt` vs `iat` (seconds vs milliseconds).
- P2-T06: the email/password field schemas move to `users/user.validation.js` (so `users` never imports from `auth`); decide where `signAccessToken` lives if a password change returns a new token.
- P2-T08: rate-limit `/auth/register` together with login and the reset routes.

## 2026-11-28 - P2-T03 Login and authentication middleware

The learner wrote the first version of login and of the middleware. After two review rounds, the mentor wrote the remaining fixes and all comments at the learner's request. The points below are what to be able to explain alone.

**The two requests**
- `POST /api/v1/auth/login`: Zod (`loginSchema`) -> `loginController` -> `login()` in `auth.service.js`: find by email with `+passwordHash`, compare with bcrypt, check `isActive`, sign a token, `200` with `{ user, token }`.
- `GET /api/v1/users/me`: `authenticate` (header -> `jwt.verify` -> `findById(sub)` -> active? -> token newer than the last password change?) puts the user on `req.currentUser`, then `getMe` returns `{ user }`. Every failure in the middleware is `401`, sent by the global error handler.

**Most important points**
- **User enumeration, by message and by time.** Unknown email and wrong password give the same `401` and the same message (one constant). The response time must match too: the unknown-email path still runs one bcrypt compare against a dummy hash. A hand-written hash had cost `10` while the config uses `12` (about 4x faster), so the leak stayed; the dummy hash is now made by `hashPassword`, once, on first use.
- **Promise memoization.** `getDummyHash` stores the promise right away (no `await` before storing), so two first requests share one hashing job. `??=` assigns only when the variable is empty. The `.catch` clears the cache and re-throws: a catch that does not re-throw turns a failure into a wrong value (`undefined`) that breaks later, far away.
- **Inactive account at login: `403`, checked after the password.** Only someone with the right password learns the account is disabled, so this message reveals nothing. In the middleware the same case is `401`: the token is no longer a valid session.
- **Validate the shape at login, not the policy.** Reusing the register `passwordSchema` would lock out users if the policy got stricter and would answer a wrong password with a `400` describing the policy.
- **`jwt.verify` throws, it never returns a falsy value.** An `if (!payload)` after it is dead code. Express 5 sends the rejected promise of an async middleware to the error handler, so no try/catch is needed.
- **`algorithms` allow-list** in `verify`: the token header says which algorithm to use, and the client writes the header. The same constant is used by `sign` and `verify`.
- **Error class hierarchy:** `TokenExpiredError` and `NotBeforeError` extend `JsonWebTokenError`. Check the specific one first, then one `instanceof` for the base class covers the rest (a check by exact `err.name` missed `NotBeforeError` and gave `500`).
- **Why `passwordChangedAt` matters:** a JWT cannot be revoked one by one; the server keeps no list. Changing the password is how a user signs out every device, so tokens issued before it are refused. Units: `iat` is whole seconds, `getTime()` is milliseconds; `Math.floor(ms / 1000)` and `<` (not `<=`) so a token from the same second as the change still works. `parseInt` is for parsing strings, not for rounding numbers.
- **`promisify`** (`node:util`) wraps a callback-style function `(err, result)` into one that returns a promise. Not needed for `jwt.verify`: without a callback it is synchronous, and HS256 is CPU-only work.
- **Layers are used when there is a job.** `/users/me` has no service because there is no rule left after the middleware. `password.service.js` lives in `users` because `users` will hash passwords too (P2-T05 staff, P2-T06 password change) and dependencies go one way (`auth` -> `users`).
- **Paths:** `routes.js` sets the module prefix (`/users`); the module router writes only the rest (`/me`). Writing `/users` in both gave `/api/v1/users/users` and a 404. REST paths are nouns (`/me`), not verbs (`/getMe`).

**Verification**
- Mentor smoke test in-process (User queries stubbed, no real DB), 22 checks passed: login `200` + token without hash; wrong password and unknown email same `401` body and close timing (217 ms vs 215 ms); empty password `400`; inactive login `403`; `/users/me` without header, with `Basic`, with `Bearer ` only, tampered, HS512-signed, expired, and `nbf` in the future -> `401` (expired has its own message); valid -> `200` without hash; inactive, deleted, and token older than `passwordChangedAt` -> `401`; token from the same second as the change -> `200`. ESLint and Prettier clean.
- The learner confirmed the login timing difference in Postman. **Still for the learner in Postman** (real database): save the token with a test script; `/users/me` with and without the token; set `isActive: false` and then `passwordChangedAt` (as a Date) in the database and check the old token gets `401`.

**Concepts learned**
- User enumeration (messages and timing), bcrypt cost factor, promise memoization, `??=`, re-throwing in `.catch`; 401 vs 403; JWT verification errors and their class hierarchy, `nbf`, algorithm allow-lists; stateless tokens and revocation through `passwordChangedAt`; seconds vs milliseconds; `promisify` and callback vs sync APIs; Express 5 async error forwarding; router prefixes.

**Impact on other tasks**
- P2-T04: `authorize` runs after `authenticate` and reads the role from `req.currentUser`; the first admin is created by a seed that uses `hashPassword`.
- P2-T06: the password change must set `passwordChangedAt` and return a new token (it passes thanks to `<`); create `user.service.js` then; move the email/password Zod schemas to `users/user.validation.js`.
- Every later protected route: the user id comes from `req.currentUser`, never from body, params, or query.

## 2026-11-28 - P2-T04 Role authorization and first-admin seed

The learner wrote two versions of `authorize`; the mentor wrote the final version and the whole seed at the learner's request, because the learner had no background in standalone scripts. This entry explains the full reasoning so the task can be redone alone. Decisions: `docs/02-decisions.md`, "Authorization and first-admin seed (P2-T04)".

**Authentication vs authorization**
- `authenticate` answers "who are you?" (token -> user -> `req.currentUser`, failures `401`). `authorize` answers "may you do this?" (role check, failure `403`). Always in that order on the route: `authenticate, authorize(ROLES.ADMIN), handler`. This is **middleware composition**: small middlewares, each with one job, chained per route.

**`authorize`, and what the two earlier versions got wrong**
- **Middleware factory (higher-order function).** `authorize(...roles)` is not the middleware; it **returns** the middleware `(req, res, next)`. The outer function runs once when the route is defined; the inner one runs on every request. Rest parameters (`...roles`) make the call read like `authorize(ROLES.ADMIN, ROLES.CATALOG_MANAGER)`.
- **`ROLES` is an object, not an array.** Version 2 called `ROLES.includes` (not a function -> every request `500`). Version 3 used `Object.keys(ROLES)`, which gives the keys (`'ADMIN'`), not the stored values (`'admin'`), so every valid role was rejected. The values are `Object.values(ROLES)`. Lesson: run the code once before sending it; both bugs show on the first request.
- **Fail fast: check at the right moment.** Checks that depend only on the arguments (empty list, unknown role) belong in the outer function, so a typo crashes the app at startup instead of silently refusing everyone on that route. Checks that depend on the request (is there a user, is the role allowed) belong in the inner function.
- **Operational error vs programmer error.** `AppError` is `isOperational`, so `sendError` sends its message to the client. "Forgot `authenticate`" or "unknown role" is a bug, not a client mistake: it must not be `400` (the client did nothing wrong) and must not leak its message. A plain `Error` is logged and answered with a generic `500`. Only the `403` is an `AppError`.

**The seed script, step by step (`npm run seed:admin`)**
1. Why a script at all: register always creates a customer, so no API can create the first admin. Inserting it by hand in Compass/mongosh skips Mongoose (no `enum`, no `lowercase`, no timestamps), needs a bcrypt hash made by hand, is not repeatable on a new database, and production usually has no direct database access.
2. The npm script loads `.env` with `--env-file-if-exists` like `start`, because the script does not go through `server.js`.
3. Read the values through `getSeedAdminConfig()` (config is still the only place that reads `process.env`). They are not in the main config schema: the server does not need the admin password, so it can be left out of the server's env (**least privilege**).
4. Validate them with the register field schemas (one set of rules, no drift), **before** connecting to the database (fail fast). Messages name the key (`SEED_ADMIN_PASSWORD: ...`), never the value.
5. Connect, then `await User.init()` so the unique email index exists before writing (Mongoose builds indexes in the background).
6. If **any** admin exists -> "Nothing to do", exit `0`. This is **idempotency**: running it twice gives the same state as running it once, so it is safe by hand or in a deploy step.
7. If the email belongs to an existing user -> fail. Never promote: that user owns the password.
8. Hash with `hashPassword` (same cost as every other hash), create with `role: ROLES.ADMIN` written explicitly.
9. A duplicate key at insert means another run won the race (**check-then-act**): the `exists` checks are for clear messages only; the unique index is the real guard (same lesson as P2-T02).
10. Exit code `0` for success or already there, `1` for any failure, so a script or CI step can tell. `process.exitCode` instead of `process.exit()` so `finally` still disconnects. `new Error(msg, { cause: err })` keeps the original error inside the new one (ESLint `preserve-caught-error`).

**Verification**
- ESLint and Prettier clean (mentor). The learner confirmed in the terminal and Postman: first seed run creates the admin, second run says it already exists with no duplicate; on a temporary admin-only route, no token -> `401`, customer token -> `403`, admin token -> `200`; the temporary route was removed.

**Concepts learned**
- Authentication vs authorization; middleware composition and middleware factories (closures, rest parameters); fail fast; operational vs programmer errors; `Object.keys` vs `Object.values`; least privilege for secrets; idempotent scripts and exit codes; check-then-act races and the unique index as the guard; `Model.init()` and background index builds; `Error` `cause`.

**Impact on other tasks**
- P2-T05: every admin route uses `authenticate, authorize(ROLES.ADMIN)`; enforce "at least one active admin" when changing roles or deactivating (it also keeps the seed's "any admin exists" rule safe); `user.service.js` for staff creation can later be reused by the seed.
- P2-T06: when the field schemas move to `users/user.validation.js`, update the import in `scripts/seed-admin.js`.
- Later phases: catalog routes use `authorize(ROLES.ADMIN, ROLES.CATALOG_MANAGER)`, order operations `authorize(ROLES.ADMIN, ROLES.ORDER_OPERATOR)`; ownership checks (`404` for someone else's resource) are separate from role checks.

## 2026-11-29 - P2-T05 Staff management and the pagination convention

The learner built the task in four parts with many review rounds. At the learner's request the mentor wrote the partial email search (regex escape), the spread of the pagination fields into the list schema, the shared helpers of the role/status service, the error messages and every comment. This entry explains the whole task step by step so it can be redone alone. Decisions: `docs/02-decisions.md`, "Staff management and pagination (P2-T05)" and "Folder structure".

**Why the two staff roles exist**
- `catalog_manager` runs the catalog (products, prices, stock adjustments) and has no order rights; `order_operator` runs orders (status flow, COD paid, staff cancel) and cannot touch the catalog. This is **least privilege**. Removing them would not remove a single task (`authorize(...roles)` is generic), but it would reduce RBAC to "is admin or not".

**Part 1: create staff (`POST /admin/users`)**
- Where the files go: no `admin` module. "Admin" is *who* may call an endpoint, not a business area; an admin module would touch every model (god module). The users module gets a second routes file, `user.admin.routes.js`; controller, service and validation stay one file each per entity, because only the routes differ by audience.
- Do not reuse register: it hard-codes "public sign-up = customer", returns a token for the new user (the admin must not get it), lives in `auth` (users would import auth, the wrong direction), and "create, then update the role" is two writes that are not atomic. Shared logic is small: `hashPassword` and the unique index.
- The role rule is checked twice: Zod (`z.enum(STAFF_ROLES)`, a field-level check) and the service (the rule belongs to the function, like register sets `customer` itself). Check before bcrypt (fail fast).
- Mistakes on the way: an object-level `.refine` without `path` (the error was on the root, and it does not run while another field fails, see Zod `.refine` `when`); `authorize('admin')` instead of `ROLES.ADMIN`; `STAFF_ROLES` written as an object, then `STAFF_ROLES.includes` crashed (`500`) because objects have no `.includes`; the role list duplicated in two files and again as strings (fixed: built from `ROLES`, an array, frozen).
- Moving the field schemas from `auth` to `users`: they are User rules. After a move, **search the whole project** for the old import: `scripts/seed-admin.js` still imported the old path and would not start (ESM fails when an import is missing).

**Part 2: the pagination convention (shared, `common/`)**
- Three jobs, three places: parse the query (`common/validators/paginationSchema.js`), run the query with `sort`/`skip`/`limit` (the service), build `meta` (`common/http/buildPaginationMeta.js`, called in the controller because `meta` is response shape).
- Query values are strings: `z.coerce.number()` uses `Number(input)`, then `.int()` and `.min(1)` reject `"abc"` (NaN), `"2.5"`, `"0"`, `"-1"`, and `""` (which is `0`).
- **Check vs transform.** `.max(100)` *rejects* 1000; the agreed rule is to *cap* it. A value-changing step is needed: `.overwrite((limit) => Math.min(limit, MAX_LIMIT))`, after the checks (so only a valid number reaches it). `.overwrite` keeps the type a number; `.transform` could return anything. In Zod 4 `.default()` returns its value directly when the key is missing.
- `sendSuccess` got an optional fourth argument `meta`, added only when present. The first version sent `meta: null` in every response, silently changing the shape of the whole API.

**Part 3: list users (`GET /admin/users`)**
- A GET has no body but it has input: the query string. It is untrusted like a body, so it gets a schema: `listUsersQuerySchema`.
- Combining schemas: `.extend({ paginationSchema })` adds a field *named* `paginationSchema` (object shorthand), and `.extend(paginationSchema)` throws at import time ("expected a plain object"), which stops the whole app. `.extend` and spread need the **shape** (the fields object): `z.object({ ...paginationSchema.shape, role, email })`.
- The service: build the filter only from keys that are present; `skip = (page - 1) * limit`; `.limit(limit)` (it was missing, so every user after the skip came back); `countDocuments(filter)` with the **same filter** (first `users.length`, then no filter, both wrong); `Promise.all` because the two queries are independent.
- Mongoose sort string: **space**-separated, `-` for descending: `'-createdAt -_id'` (`'createdAt,_id'` is one unknown field). `_id` breaks ties so a user never shows on two pages.
- Partial email search: `$regex` with the input **escaped**, because user input is data, not a pattern. Unescaped, `.*` returns everyone (regex injection) and `(a+)+$` can hang the database (ReDoS). Emails are stored lowercase, so the input is lowercased instead of a case-insensitive regex.
- `meta` must be the fourth argument of `sendSuccess`, not inside `data`. The list is `{ users }`, like `{ user }` everywhere else.
- `router.use(authenticate, authorize(ROLES.ADMIN))` once for the admin router: a new route cannot be left unprotected, and unknown paths answer `401`/`403` before `404`.

**Part 4: change role and status (`PATCH /admin/users/:id/role`, `/status`)**
- The same four questions in both: (1) is the actor changing themselves? `409`; (2) does the target exist? `404`; (3) is it a real change? same value `409`; (4) would it remove an **active admin**? then at least one other active admin must exist, `409`; then update.
- Look at the target's **current** state, not the new value: the first version blocked promoting someone to admin and let demoting through. And fetch the **target**, not the actor (`findById(userId)` loaded the admin making the request).
- `findByIdAndUpdate` returns `null` when nothing matches (no error) and, by default, the document *before* the update (`returnDocument: 'after'`). It returns a Query: without `await` nothing runs. Update validators are off unless `runValidators: true`.
- Ids: `req.currentUser._id` is an ObjectId; `req.currentUser.id` is a Mongoose **virtual** (computed on access, not stored, so `console.log` does not show it) that returns the same id as a string. Strings compare with `===`; an ObjectId and a string never do.
- Destructuring takes a property *by name*: `const { userId } = req.currentUser.id` is `undefined` (a string has no `userId`), and `const { targetId } = req.validated.params` is `undefined` (the key is `id`; rename with `const { id: targetId } = ...`). The first made the self-rule never fire; the second made every request `404`.
- Every `async` helper must be awaited, or you get a Promise instead of the value and a thrown error does not stop the flow.
- Why the "last admin" count stays although the self-rule already guarantees it: the invariant is written explicitly instead of resting on a coincidence. It does **not** stop two admins demoting each other at the same moment (check-then-act; a transaction alone would not either: write skew). Recorded as a known limitation.

**Verification**
- Mentor: ESLint and Prettier clean; schema checks with `safeParse` (defaults, cap to 100, `400` cases, `isActive: "yes"`, role `customer` on create rejected); the admin routes module loads. The learner confirmed every endpoint in Postman (create, list, role, status, the `401`/`403`/`404`/`409`/`400` cases, deactivated user's token -> `401`).

**Concepts learned**
- Least privilege and RBAC; module boundaries and dependency direction; routes split by audience, logic by entity; check vs transform in Zod, coercion, `.default`, `.overwrite`, `.shape` and spread; offset pagination, stable sort, same filter for count; `Promise.all`; regex injection and ReDoS, escaping; query string as untrusted input; Mongoose virtuals (`id` vs `_id`), `findByIdAndUpdate` options, Query vs Promise; destructuring with rename; `router.use`; invariants and defense in depth; check-then-act and write skew; idempotency vs `409` for no-op updates.

**Impact on other tasks**
- P2-T06: `user.service.js` exists now; profile and password change go there and reuse `findUserOrThrow`. Field schemas are already in `users/user.validation.js`.
- P2-T10: role and status changes write audit entries (actor, target, before, after). The same-value `409` keeps no-op changes out of the log.
- Phases 3 to 6: every list spreads `paginationSchema.shape` into its query schema, returns `{ items, total }` from the service, and sends `{ <items> }` plus `buildPaginationMeta` from the controller. Admin routes go in `<entity>.admin.routes.js` with `router.use(authenticate, authorize(...))`.
- P3-T07: product search must not copy the unanchored regex blindly (index use at catalog size).
- Phase 5: revisit the "last admin" race once transactions are studied.

## 2026-11-30 - P2-T06 Own profile and password change

The learner started without knowing what the task was about, so the mentor explained it first, then reviewed two parts. The learner wrote both endpoints; at the learner's request the mentor fixed the review findings (profile schema and service, password schema), chose the open decisions, and wrote the comments, the decisions and this entry. This entry explains the task step by step so it can be redone alone. Decisions: `docs/02-decisions.md`, "Own profile and password change (P2-T06)".

**What the task is**
- Self-service: a logged-in user changes their **own** account (P2-T05 was the admin changing **other** accounts). Two endpoints: profile (`name`, `phone`) and password.
- "Me" means the user comes from the verified token (`req.currentUser`), never from an id in the URL or the body. That alone is the ownership check: there is no way to point at someone else.

**Where the code goes (and why)**
- A file is not "too big" because of its line count. The question is **cohesion**: does everything in it serve one responsibility? `user.service.js` (about 80 lines of code) is all "User business rules", and its helpers (`findUserOrThrow`, `updateUserById`) are shared by several functions. Split when the groups stop sharing helpers or the file gets hard to navigate, not before.
- Routes are split by audience (`user.routes.js`, `user.admin.routes.js`) because the admin router has its own middleware (`authorize`). Services have no middleware, so that reason does not apply to them.
- The profile update goes to `users`. The password change goes to **`auth`**: it must return a new token, `signAccessToken` is in `auth`, and `users` must never import `auth` (dependency direction, and a cycle since `auth` already imports `users`). So the URL became `PATCH /auth/password` instead of `/users/me/password`.

**Part 1: `PATCH /users/me`, step by step**
1. Route: `authenticate` -> `validation({ body: updateMyProfileSchema })` -> controller. `authenticate` first, so a request with no token is `401` before anything else.
2. Schema: reuse `nameSchema` and `phoneSchema` with `.optional()` (one set of rules for register and profile). `z.object` strips unknown keys, so `role: "admin"` never reaches the handler (**allow-listing**: name what is allowed instead of trying to list what is forbidden).
3. "At least one field": an object-level `.refine((data) => data.name !== undefined || data.phone !== undefined, ...)`. How to read a refine: the function describes the **valid** state; `true` = fine, `false` = an issue with the given message. It sees the data **after** parsing (trimmed, unknown keys removed), so `{ role: "admin" }` is `{}` for it. By default it does **not run** when a field already failed (Zod 4 `runChecks`; the `when` option changes that).
4. Service `updateMyProfile(userId, { name, phone })`: build the update only from fields that were sent (`!== undefined`, which says "was it sent?" more exactly than truthiness), then **one** query: `updateUserById` (`findByIdAndUpdate`, `returnDocument: 'after'`, `runValidators: true`). `null` means no document -> `404`.
5. Controller: pass `req.validated.body` as an object (named fields instead of positional arguments that are easy to swap).
- Mistakes on the way: `console.log` left in; empty body answered `409` in the service after a database query (it is an input mistake: `400`, at the edge, before any query); a `find` then an `update` (two round trips; the update result already tells you if the user exists); options of the update written again instead of reusing `updateUserById`; an early `return;` that would send `200` with `user: undefined`.

**Part 2: `PATCH /auth/password`, step by step**
1. Why the current password when there is already a token: the token proves an earlier login, not that the account owner is at the keyboard now (stolen token, unlocked laptop). Without it, whoever has the token could set a new password: the takeover becomes permanent and the owner's own sessions die. This is **re-authentication** before a sensitive action.
2. Schema: `currentPassword` like login (non-empty string, no policy), `newPassword` with `passwordSchema`, `newPasswordConfirmation` must match (`.refine` with `path`), and the new password must differ from the current one (second `.refine`).
3. Service: `findById(userId).select('+passwordHash')` (the hash has `select: false`) -> `verifyPassword` -> wrong -> `400` -> `hashPassword(newPassword)` -> set `passwordHash` and `passwordChangedAt` -> `user.save()` -> sign the new token -> return `{ user, token }`.
4. **Token invalidation without a server-side session.** A JWT cannot be deleted from the client, and the server stores no sessions. The cut-off line is `passwordChangedAt`: the auth middleware rejects any token whose `iat` is earlier (P2-T03). Changing the password signs out every device; the new token keeps this one logged in.
5. **Order matters:** save `passwordChangedAt` first, then sign. The other way round, the new token's `iat` could be earlier than the change and be rejected. Units: `iat` is seconds, `getTime()` is milliseconds; the middleware floors to seconds and uses `<`, so a token from the same second passes.
6. Why `400` and not `401` for a wrong current password: the token is valid. A `401` from this API means "your session is over, drop the token", so a client would log the user out for a typo.
- Mistakes on the way: `passwordChangedAt` not updated (old tokens kept working, the main acceptance criterion failed); `updateOne` returns a write result (`acknowledged`, `modifiedCount`), not the document, and has no `returnDocument` option; `console.log` of the new hash (a **secret in the logs**); a `null` user crashing as `500`; the URL `/updateMyPassword` (a verb and camelCase, not REST); `.min(1)` without a message and on fields that already had a stricter rule.

**Verification**
- Mentor: ESLint and Prettier clean on `src`; schema checks with `safeParse` (profile: `{}`, only `role`, `role` + `phone` stripped, bad phone, name trimmed; password: missing fields, empty current password, same password, confirmation mismatch, valid body). The endpoints were **not** run by the mentor.
- **Still to confirm by the learner in Postman:** update phone -> `200` and DB updated; `role: "admin"` -> role unchanged; wrong current password -> `400`; after a change, the old token on `GET /users/me` -> `401` and the new token -> `200`; no token on both endpoints -> `401`.

**Concepts learned**
- Cohesion vs file size; dependency direction between modules; allow-listing updatable fields; Zod object `.refine` (how to read it, when it runs, `path`); `400` vs `401` vs `409`; one query instead of find-then-update; `save()` vs `updateOne` (document vs write result); re-authentication; token invalidation without server sessions (`passwordChangedAt` vs `iat`, order of save and sign, seconds vs milliseconds); secrets never in logs.

**Impact on other tasks**
- P2-T07 / P2-T08: forgot and reset password live in `auth` next to the password change, and also set `passwordChangedAt` (so a reset signs out every device). Rate limiting must cover `PATCH /auth/password` too.
- P2-T07: a "your password was changed" email can be added once Resend is set up.
- P2-T10: self-service profile edits are not audited; staff changes are.

## 2026-12-01 - P2-T07 Email setup and forgot password

The mentor explained the task in two parts first. Part 1: the mentor wrote the config keys at the learner's request; the learner wrote `sendEmail` and fixed it after review (the `from` key, a generic subject, throwing on Resend's error with a `cause`). Part 2: the learner wrote a first version of `forgotPassword`, then asked the mentor to fix the review findings; the mentor finished the service, controller, route, config and comments, and in the final review made the failure cleanup conditional. The learner chose the four suggested decisions. Decisions: `docs/02-decisions.md`, "Email setup and forgot password (P2-T07)".

**What the task is**
- First half of "forgot / reset password": the user asks for a reset and gets an email with a link. Using the link is P2-T08.
- Two parts: a small email wrapper (`common/email/sendEmail.js`), then `POST /auth/forgot-password` in `auth`.

**Part 1: the email wrapper, step by step**
1. Config: `RESEND_API_KEY` and `EMAIL_FROM` validated by Zod in `config/index.js`, grouped as `config.email`. A wrong or missing key stops the server at startup, not at the first email.
2. One `new Resend(key)` when the file loads (the key never changes).
3. `sendEmail(to, subject, text)`: the subject is a parameter, so any module can reuse it (a hard-coded "Reset Token" made it a forgot-password helper, not a wrapper).
4. **Resend returns errors instead of throwing**: `{ data, error }`. Ignoring `error` means the caller believes the email was sent. So `if (error) throw new Error('Sending email failed', { cause: error })`.
5. Why a plain `Error` and not `AppError`: the failure is ours, not the client's. `sendError` logs non-operational errors and sends a generic `500`; the message is written for the developer reading the log. `cause` (ES2022) keeps Resend's original error attached, so the log shows both.
- Resend without a verified domain sends only to the account's own email: the first test failed with that message; nothing was wrong in the code.

**Part 2: forgot password, step by step**
1. Route: public (no `authenticate`), `validation({ body: forgotPasswordSchema })` with the shared `emailSchema`.
2. `User.findOne({ email, isActive: true })`. Not found -> `return` quietly. A `404` here would answer "does this email have an account?" to anyone (**user enumeration**).
3. Token: `randomBytes(32).toString('hex')`. Hash: `createHash('sha256').update(token).digest('hex')`. Without `update`, every user got the hash of an empty string.
4. **Why store the hash:** whoever reads the database (a leaked backup) cannot use a hash; the plain token exists only in the email. **Why SHA-256 and not bcrypt:** bcrypt is slow because passwords are guessable; a 32-byte random token is not. And P2-T08 must find the user by the hash, which needs the same hash every time (bcrypt salts it).
5. Expiry: `new Date(Date.now() + minutes * 60 * 1000)`. `Date.now()` is in **milliseconds**; `10 * 60 * 60` was 36 seconds. Named `...ExpiresAt` because it is a moment, not a duration.
6. **Save before sending.** Sending first risks an email whose token is not in the database. `save()` must be awaited, or its error never reaches the error handler.
7. Link: `new URL(PASSWORD_RESET_URL)` plus `searchParams.set('token', ...)` (encoding handled).
8. Send in `try/catch`. On failure remove the token, then rethrow. Clearing fields in memory only does nothing; the removal must reach the database. It is a conditional `updateOne` (`{ _id, resetTokenHash }` + `$unset`), so it cannot wipe a newer token saved by a parallel request.
9. Controller: same `200` and message whatever happened.
- Mistakes on the way: the function first went into `users/user.service.js` (credentials work belongs to `auth`); `404` for unknown emails; `crypto` used without importing `node:crypto` (the global `crypto` is Web Crypto, which has no `createHash`); `randomUUID(32)` (it takes no length); `createHash(token)` (its argument is the algorithm); fields not in the schema (Mongoose strict mode drops them silently); `.report` instead of `.route`; imports from `users` instead of `auth`; `validation(schema)` instead of `validation({ body: schema })`; `throw new Error(err)` (turns the error into a string and loses its details).

**Verification**
- Mentor: ESLint and Prettier clean on `src`. The endpoint was not run by the mentor.
- Learner in Postman: a known email -> the email arrived with the link; a non-account recipient -> Resend refused (a real failure-path test).
- **Still to confirm by the learner:** unknown email -> exactly the same status and body, nothing stored; invalid email -> `400`; after a success, `resetTokenHash` and `resetTokenExpiresAt` in Compass; after a Resend failure, generic `500` in Postman and both fields gone.

**Concepts learned**
- User enumeration (responses, and timing); hashing tokens at rest; fast hash vs slow hash and why lookups need a deterministic hash; secure random bytes; milliseconds vs seconds; libraries that return errors instead of throwing; `Error` `cause`; plain `Error` vs `AppError`; order of side effects (save, then send) and compensating a failed step; conditional atomic updates; Mongoose strict mode.

**Impact on other tasks**
- P2-T08: find the user by `hashResetToken(token)` (reuse it, it is in `auth.service.js`) with `resetTokenExpiresAt > now` and `isActive: true`, selecting the hidden fields; make it single-use atomically (two requests with the same token must not both succeed); clear both fields, set `passwordHash` and `passwordChangedAt`; consider an index on `resetTokenHash`; rate-limit `/auth/forgot-password` too.
- P2-T06 follow-up (optional): a "your password was changed" email can now use `sendEmail`.
- P7-T01: order emails reuse `sendEmail`; a verified domain is needed before real customers.

## 2026-12-01 - P2-T08 Reset password and auth rate limiting

The mentor explained the task in two parts first. Part 1 (reset password): the learner wrote the schema, service, controller and route, and fixed most review findings; at the learner's request the mentor made the last fixes (token shape check, message constant, sparse index, comments). Part 2 (rate limiting): new to the learner, so the mentor wrote it at the learner's request and explained it afterwards. The learner chose the suggested decisions (single use with one conditional update, check before bcrypt, `400`, message-only response; one limiter per route, count every request, `429` through the error handler). Decisions: `docs/02-decisions.md`, "Reset password and auth rate limiting (P2-T08)".

**What the task is**
- Second half of "forgot / reset password": the user opens the emailed link, types a new password, and the token from the link proves they own the email.
- Plus a guard on every auth route: a limited number of requests per IP in a time window, then `429`.

**Part 1: reset password, step by step**
1. Route: `POST /auth/reset-password`, public. `POST` and not `PATCH` because the URL names no resource; the user is found through the token. It is an action, like login.
2. Zod: `resetToken` must be 64 lowercase hex characters (the exact shape `forgotPassword` makes), `newPassword` with `passwordSchema`, confirmation must match.
3. Service: hash the incoming token with the same `hashResetToken` (SHA-256 gives the same hash for the same token, so the stored hash can be searched).
4. Build **one filter object**: hash, `isActive: true`, `resetTokenExpiresAt >= now`. Both queries use it, so they cannot disagree (the first version had `$lte` in one and `$gte` in the other).
5. `findOne(filter)` first: a wrong token is refused before bcrypt, which costs hundreds of milliseconds of CPU. This only saves work.
6. `hashPassword(newPassword)`.
7. `findOneAndUpdate(filter, { $set: { passwordHash, passwordChangedAt }, $unset: { resetTokenHash: 1, resetTokenExpiresAt: 1 } })`. The condition and the change are **one atomic write** on one document. This is the real guard.
8. If it returns `null` -> the same `400`. Why this check matters: two requests with the same token can both pass step 5, both run bcrypt, then the first update removes the token and the second matches nothing. Without the check the second would answer `200` although its password was never saved.
9. Controller: `200` with a message. No token: the user logs in again. `passwordChangedAt` makes every older JWT `401` through the P2-T03 middleware.

**Update operators (what `$set` and `$unset` are)**
- An update is written with operators. `$set: { field: value }` writes a value; `$unset: { field: 1 }` removes the field from the document (the `1` is ignored, any value works). Both can sit side by side in one update object.
- A plain object without operators is wrapped in `$set` by Mongoose.
- **`undefined` does not clear anything in an update:** Mongoose 6+ removes `undefined` keys before sending, so the field stays. (With `doc.field = undefined` + `save()` it is different: `save()` turns it into `$unset`.)
- `findOneAndUpdate(filter, update, options)`: the third argument is **options** (`returnDocument`, `runValidators`), not part of the update. By default it returns the document **before** the change, or `null` when nothing matched.

**Indexes (why `resetTokenHash` got one)**
- Without an index, finding a user by a field means reading every user (collection scan), on every attempt, even with a wrong token.
- An index is a sorted side table, like the index at the back of a book.
- **Sparse:** only documents that have the field are in it. Most users have no pending reset, so the index stays tiny. A field set to `null` still counts as present, which is why the token is cleared with `$unset`, not `null`.
- MongoDB recommends partial indexes over sparse in general (more control). A partial index is only used by queries that include its filter expression; sparse does exactly what is needed here.
- Mongoose builds it at startup (`autoIndex`); it shows in Atlas under the collection's Indexes.

**Part 2: rate limiting, step by step**
1. `npm install express-rate-limit` (8.7.5).
2. Config: `AUTH_RATE_LIMIT_WINDOW_MINUTES` (default 15) and `AUTH_RATE_LIMIT_MAX` (default 10), validated with bounds in `config/index.js`, exposed as `config.rateLimit.auth = { windowMs, limit }`. The library takes milliseconds, so the conversion happens once, in config. The bounds only reject a broken value (for example a typo that makes the limit useless).
3. `createRateLimiter({ windowMs, limit })` in `common/middlewares/rateLimit.js` returns `rateLimit({ windowMs, limit, standardHeaders: 'draft-8', legacyHeaders: false, handler })`. The only file that imports the library.
4. What a limiter does on each request: take `req.ip`, add one to that IP's counter for the current window; under the limit -> `next()`; over the limit -> call `handler` instead, and the request never reaches validation, the database or bcrypt. When the window ends, the counter starts again.
5. `handler` runs **only for a blocked request**, never for normal errors. Ours does `next(new AppError(..., 429))`, so the global error handler sends the usual `{ status: "fail", message }` (the default handler would send plain text).
6. Headers: `RateLimit-Policy` (the rule), `RateLimit` (requests left and seconds until reset), and `Retry-After` on a `429`, from the IETF draft standard. `legacyHeaders: false` turns off the older `X-RateLimit-*` convention.
7. Routes: `limitAuthRoute()` is the first middleware on all five auth routes (before `authenticate` on `/password`), so bad requests are counted too.
8. **Why `limitAuthRoute()` with parentheses on every route, and not `authRouter.use(...)` once:** each call creates a new limiter with its own counter, once, at startup. One `use` would mean one shared counter (password guessing on login would block forgot-password) and would also run on unknown `/auth/*` paths. Creating a limiter inside a request is an error the library reports.
9. **`req.ip` depends on `trust proxy`** (`TRUST_PROXY_HOPS`, P1-T07). `0` is right on a local machine. Behind a proxy with `0`, every user has the proxy's IP and shares one counter; with a value that is too high, a client can fake its IP with `X-Forwarded-For` and dodge the limit.

**Mistakes on the way**
- Missing `await` twice (`findOneAndUpdate`, then `findOne`): a Mongoose Query is an object, always truthy, so `if (!user)` never fired.
- The expiry condition reversed (`$lte` finds expired tokens).
- `undefined` to clear fields in `findOneAndUpdate` (silently ignored), then `$unset` in the third argument (options), then `$unset` nested inside `$unset`.
- A leftover `user.save()` after `findOneAndUpdate`, and not checking the update result (the race in step 8).
- An accidental undo brought back an older `forgotPassword` failure cleanup (plain `save()`), which could wipe a newer token from a parallel request. Found with `git diff` and reverted.

**Verification**
- Mentor: ESLint and Prettier clean on `src`; the library's `rateLimit` export checked. The mentor did not run the endpoints.
- Learner in Postman: valid token -> `200`, login with the new password works, old JWT -> `401`; same token again -> `400`; expired token -> rejected; login over the limit with the Runner -> `429` in the API error shape.

**Concepts learned**
- Single-use tokens; atomic conditional updates and race conditions (two requests between a check and a write); "cheap check first, atomic write as the guard"; Mongoose Query vs result (`await`); update operators (`$set`, `$unset`) and Mongoose stripping `undefined`; `findOneAndUpdate` arguments and return value; indexes, collection scans, sparse vs partial; `POST` for actions vs `PATCH` for resources; rate limiting by IP, windows and counters, per-route vs shared limiters, `429` and `Retry-After`, in-memory store limits; `trust proxy` and `req.ip`.

**Impact on other tasks**
- Any later public endpoint that can be abused can reuse `createRateLimiter` with its own config.
- Deployment (P7-T06 README): set `TRUST_PROXY_HOPS` to the real proxy count, and note the in-memory store limitation.
- P5 (orders and stock): the same atomic conditional update pattern (`stock >= n`, expected status in the filter, check the result).

## 2026-12-02 - P2-T09 Delivery addresses

Addresses were new to the learner, as a domain (what a courier needs) and as code (embedded subdocuments). The mentor explained the task in three parts first. At the learner's request the mentor wrote the governorate constant, the address constants and sub-schema (then explained every field), and finished the create schema. The learner wrote part 2 (list and add: routes, controllers, service) and fixed it after two reviews, then wrote a first version of part 3; the mentor finished part 3 (update and delete) and explained it, and in the final review added the `VersionError` mapping and hid addresses from the admin user list. The learner chose every suggested decision. Decisions: `docs/02-decisions.md`, "Delivery addresses (P2-T09)".

**What the task is, and why several addresses**
- A customer saves where orders go (home, work, a relative), and one of them is the **default**, picked automatically at checkout.
- Several saved addresses are required by the scope (EC-05, MVP: "multiple delivery addresses"), and later tasks rely on them: the quote (P4) and the order (P5) receive an **address id**, so the address was validated once and its ownership can be checked. An order still copies the address (**snapshot**), so editing or deleting a saved address never changes an old order.
- The governorate is a code from a fixed list because shipping zones (P4-T01) find the fee by that exact string: `cairo` and `Cairo` would not match, and the customer would see "no delivery there".

**What each address field is for (the courier's view)**
- `label`: the customer's own name for it ("Home"), only to pick it from a list.
- `recipientName` and `phone`: who receives the parcel and who the courier calls; may be someone other than the account owner (a gift).
- `governorate` -> `city` (city or district) -> `street` -> `building` (required: without it the courier stops in the street) -> `apartment` (optional: floor and flat; a villa has none) -> `notes` (optional: landmarks such as "next to the pharmacy", which matter a lot in Egypt).
- `isDefault`: exactly one is `true` while the customer has addresses.

**Part 1: the data, step by step**
1. `common/constants/governorates.js`: 27 codes, frozen array (checked against ISO 3166-2:EG). Array, not object: nothing in the code names one governorate; the only question is "is it in the list?", and both `enum` and `z.enum` take an array.
2. `users/user.constants.js`: `ADDRESSES_MAX` and the text length limits. **Why a constants file:** each rule lives in two places, Zod (clear `400` at the edge) and the Mongoose schema (last line of defence for scripts and seeds); a number typed in both would drift. A name must say what it limits: `GOVERNORATE_MAX` for "max addresses per user" would be read as "max governorates".
3. `addressSchema` in `user.model.js`: a schema used **inside** another (`addresses: [addressSchema]`), not a model, so there is no addresses collection. Mongoose gives each item its own `_id` (the `:addressId` in the URL). A subdocument is saved only through its parent's `save()`.
4. Two array validators: at most 10 items, at most one default. A unique index could not do the second: it compares documents, not items inside one array (the same reason variants got their own collection in P1-T08).
5. `timestamps: true` (on the user) adds `createdAt` and `updatedAt` automatically; addresses do not need them.

**Part 2: list and add, step by step**
1. Route `/me/addresses`: `authenticate` (`401`) -> `authorize(ROLES.CUSTOMER)` (`403`) -> `validation` (`400`) -> controller. `.get` and `.post` chained on one `.route()`.
2. `GET`: no service and no query. `authenticate` already loaded the whole user document, addresses included, into `req.currentUser`. Response key says what is inside: `{ addresses }`.
3. `createAddressSchema` (`address.validation.js`):
   - `requiredString` checks only "present and a string": `""` is a string. So required text fields need `trim()` then `min(1)`; `"   "` becomes `""` and fails. Helper `requiredText(label, max)` avoids repeating that chain.
   - `z.enum` is a schema of its own, not a string method (`.trim().enum(...)` crashes at import). Trim first, then `.pipe(z.enum(GOVERNORATES))`, like `emailSchema` pipes into `z.email()`.
   - Reusing `nameSchema` for `recipientName` gave the message "Name is required" on a form that has two names; build it from `requiredString('Recipient name')` with the same limits.
   - Optional text: `optionalText` turns `""` into `undefined`, so an empty value is not stored at all.
   - `isDefault` not accepted on create: the "one default" rule is written in one place (PATCH).
4. `addAddress(user, data)` in `address.service.js`: count -> `409` above the max -> build a **new** object with `isDefault: user.addresses.length === 0` (never mutate the input) -> `push` -> `save()` -> return `user.addresses.at(-1)`. `push` stores a new subdocument with its own `_id`; the object passed in has no `_id`, so returning it gave the client nothing to PATCH or DELETE.
5. Controller: `201` with `{ address }`; the service receives the **user** (already loaded), not an id, so there is no second query and no `null` case.
- Mistakes on the way: an Arabic letter "و" glued to an imported name (a valid identifier in JavaScript, so no syntax error, but "no such export" at startup); imports without `.js` (ESM needs the full file name); `throw new Error` for an expected case (a plain `Error` means "bug" -> `500`; expected cases use `AppError`); response keys `user` for a list of addresses and `addressData`.

**Why not one atomic update (decision, studied with a code sketch)**
- The service reads, checks, then writes (**check-then-act**). A double click with 9 addresses: both requests see 9, both pass, the user ends with 11. The model validators do not catch it: each request validates its own copy in memory (10 items).
- The alternative puts the condition inside one update (`addresses.9: { $exists: false }` = "there is no 10th item", `$size: 0` for the first address). Atomic, but harder to read, needs two tries for the default rule, and `$push` update validators check only the new item, not the array, so the model's array validators stop working there.
- Chosen: accept and document. One user racing themselves, small harm. The atomic technique is required where several users compete for one thing: stock and order status (Phase 5).

**Part 3: update and delete, step by step**
1. Route `/me/addresses/:addressId` with `validation({ params: addressIdParamsSchema, body })`. The params schema is an **object** whose key is the param name in the route (`addressId`, not `id`), and its value reuses `objectIdSchema` (no copy of the regex). `123` -> `400`.
2. **Ownership** (`findAddressOrThrow`): `user.addresses.id(addressId)` searches only this user's own array. Another user's address is simply not there -> `404`, the same answer as "does not exist", so nobody learns that the id exists. This is the difference from a role check: `403` says "your role may not do this"; `404` here says "you have no such address".
3. **Work on the array in memory, then `save()`** (not `updateOne`): consistent with part 2, all array validators run, and changing the default touches several items (the positional `$` would update only the first match).
4. `updateAddressSchema`: `...createAddressSchema.partial().shape` (every create rule, all optional), then:
   - `isDefault: z.literal(true)`: only `true` is valid; there is no "not default" button, the default moves by choosing another address.
   - `apartment` and `notes` with `clearableText`: a value changes it, `null` removes it, a missing key keeps it, `""` -> `400`. This is **JSON Merge Patch** (RFC 7396). Needed because in a PATCH a missing value means "do not touch", so with `optionalText` there was no way to remove old notes.
   - `.refine(... some value !== undefined)`: at least one field; it runs after unknown keys are stripped, so `{ "foo": 1 }` is empty too.
5. `updateAddress`: split `isDefault` from the other fields; `address.set(key, value === null ? undefined : value)` (setting `undefined` makes `save()` send `$unset`); if `isDefault`, loop over all addresses and set `item.isDefault = item === address` (`id()` returns the very object in the array, so `===` works). Both changes happen before one `save()`, so the "one default" validator always sees a valid array.
6. `deleteAddress`: remember `wasDefault` **before** removing; `address.deleteOne()` removes the item from the array **in memory only** (this is the subdocument's method, not `User.deleteOne()`); if it was the default and items remain, `addresses[0]` (oldest) becomes default; `save()`; return the remaining addresses with `200`.
- Mistakes on the way: the new controllers imported but not written (startup crash); `deleteOne()` without `save()` (nothing deleted); the params schema with key `id` and not used in the routes; the agreed decisions (`isDefault` in PATCH, promotion, delete response, `null`) missing; `message:` instead of Zod 4's `error:`.

**Final review fixes (mentor)**
- `VersionError` -> `409` in `globalErrorHandler`: `__v` makes Mongoose refuse a save that edits an array item by position after another request removed items (delete in one tab, edit in another). That is a conflict, not a bug, so `409` "reload and try again" instead of `500`.
- `GET /admin/users` uses `.select('-addresses')`: staff management does not need customers' addresses (smaller list, less personal data shared).
- Prettier formatting of `address.controller.js`.

**Verification**
- Mentor: ESLint and Prettier clean; the endpoints were not run by the mentor.
- Learner in Postman (parts 1 and 2): first address default, second not, list, `401`, `403`, bad governorate and phone `400`, maximum `409`, empty `apartment` not stored, `isDefault` on create ignored.
- **Still to confirm by the learner in Postman (part 3):** set the second address as default -> only one default in DB; `{}` -> `400`; `isDefault: false` -> `400`; `notes: null` -> field gone, `notes: ""` -> `400`; `:addressId` `123` -> `400`; user B PATCH/DELETE on A's address id -> `404` and A unchanged; delete the default -> the oldest remaining becomes default; delete the last -> empty list.

**Concepts learned**
- Embedded subdocument arrays (`id()`, `push`, `deleteOne()`, saving through the parent); schema-level vs query-level updates and which validators run; ownership checks vs role checks (`404` vs `403`); shared constants as one source of truth; Zod: required vs non-empty strings, `pipe` into `z.enum`, `.partial()` and `.shape` spread, `.nullable()`, `z.literal`, transforms; JSON Merge Patch semantics (missing / value / `null`); check-then-act races and when to accept them; Mongoose versioning (`__v`, `VersionError`, `optimisticConcurrency`); snapshots vs references; response shape for list, create, update and delete.

**Impact on other tasks**
- P4-T01 (shipping zones): import `GOVERNORATES` for the zone's list; a zone matches an address by the governorate code.
- P4 (quote) and P5 (order): take an `addressId` from the body and find it with the same ownership lookup (`user.addresses.id()`, `404` if missing); copy `recipientName`, `phone`, `governorate`, `city`, `street`, `building`, `apartment`, `notes` into the order snapshot. A default can be offered when no id is sent, if that is decided then.
- P7 (seed): seeded customers get addresses with valid governorate codes, at most one default each.

## 2026-12-02 - P2-T10 Audit log module

The audit log was completely new to the learner. The mentor explained the task in three parts (the log itself, the retrofit of P2-T05, the list endpoint) with four decisions; the learner accepted all four suggestions and asked the mentor to write the whole task, then review it, fix what the review found, and explain everything. Decisions: `docs/02-decisions.md`, "Audit log (P2-T10)".

**What an audit log is, and why the shop needs one**
- A permanent record of **who changed what, when, and from what to what**. Example: a shoe's price drops from 1500 to 150 EGP, or a customer suddenly becomes an admin. Without a log nobody can answer "who did this?". With one, the admin opens the history of that variant or that user and sees the entry.
- The brief asks for it ("log financial, inventory ... changes with the user identity and timestamp"). From now on, every task that changes money, stock, roles, coupons or order status writes an entry (P3-T04/T05, P4-T01/T04, P5-T02/T05, P6).
- It is also the **stock ledger** (P1-T08): the Variant holds the current stock, the log explains how it got there.
- **Audit log vs request log:** `morgan` prints every HTTP request for developers and is thrown away. The audit log stores business changes, for the shop owner, forever, in the database.

**The rules of an audit trail (the concepts behind the code)**
- **Append-only / immutable:** entries are only added, never edited or deleted. A history that can be rewritten proves nothing.
- **Snapshot of the actor:** store the actor's role *at that moment* (`actorRole`), because roles change. "An order operator did this" must stay true after they become an admin.
- **Only the changed fields** in `before` / `after`, and never secrets (hashes, tokens): admins read the log and it is never deleted.
- **Designed for the questions it must answer:** "what happened to this document?" and "what did this person do?", newest first. The indexes come from those questions.

**Part 1: the log itself, step by step**
1. `audit/auditLog.constants.js`: `AUDIT_ACTIONS` and `AUDIT_ENTITY_TYPES`, frozen objects, like `ROLES`. A typo becomes `undefined` (caught by the schema `enum`) instead of a wrong string stored forever. Names are `<entity>.<what happened>` (`user.role_changed`). Only what is used today; each later task adds its line.
2. `audit/auditLog.model.js`:
   - `actorId` (ObjectId, `ref: 'User'`), `actorRole` (enum of `ROLES`), `action`, `entityType` (enums from the constants), `entityId` (ObjectId, **no** `ref`: it may point to a User, a Variant, an Order..., this is a **polymorphic reference**), `before` / `after` (`Mixed`: the shape depends on the action), `reason` (optional text for now).
   - Every field `immutable: true`: Mongoose ignores changes to it in `save()` and in update queries. A guard against mistakes, not against someone with database access (it can be bypassed on purpose, and it does not stop deletes).
   - `timestamps: { createdAt: true, updatedAt: false }`: `timestamps` accepts an object, so only `createdAt` is set. An entry is never updated, so `updatedAt` has no meaning. `versionKey: false` for the same reason (`__v` only protects updates done with `save()`).
3. `audit/auditLog.service.js` -> `recordAudit(entry, { session })`: builds the document from `actor._id` and `actor.role` plus the rest, then `save({ session })`. There is no update or delete function: the service is the only door other modules use, so "append-only" is also guaranteed by what the module exports.
4. **Why a module of its own** (not `common`): it has a model and an endpoint, so it is a business area. **Direction of dependencies:** `users` imports `audit`; `audit` never imports `users` (or catalog, orders). The model's `ref: 'User'` is only a string, not an import. Same rule as `auth -> users`.

**Decision 1, explained: what if writing the entry fails?**
- Two writes happen one after the other: change the role, then write the entry. Without a **transaction**, MongoDB cannot undo the first write if the second one fails.
- Chosen: do not catch the error. The admin gets `500` (something went wrong, check), never a `200` for a change that left no trace. The rare remaining gap (role changed, no entry, `500`) is closed in P5-T02, where the change and its entry go into one transaction. That is why `recordAudit` already accepts `{ session }`: in P5 the caller passes it and nothing else changes.
- Swallowing the error was rejected: changes to money and stock could pass unrecorded, silently, which defeats the whole feature.

**Part 2: the retrofit of P2-T05, step by step**
1. The controllers pass `req.currentUser` (the whole actor) instead of its id: the service needs the id (not-self check) and the role (for the log). It comes from the verified token, never from the body.
2. `changeUserRole` / `changeUserStatus` keep the same checks (self `409`, not found `404`, same value `409`, last active admin `409`).
3. The update is now **conditional** (`updateUserIfUnchanged`): the filter is `{ _id, role: <the role we read> }`. Why: between our read and our write, another admin could change the same user. A plain update would still succeed, and the log would say "before: customer" while the real before was something else. With the value in the filter, the update matches nothing in that case -> `409`, no write, no entry. This is the same **check-then-act** problem as in P2-T09, solved here with the atomic conditional update that Phase 5 uses for stock and order status. Bonus: a user deleted in between no longer gives `200` with `user: null`.
4. After the update, `recordAudit({ actor, action: AUDIT_ACTIONS.USER_ROLE_CHANGED, entityType: AUDIT_ENTITY_TYPES.USER, entityId, before: { role: old }, after: { role: new } })`, awaited, not caught.
5. The same-value `409` from P2-T05 now pays off: a "change" that changes nothing never reaches the log.

**Part 3: reading the log, step by step**
1. `auditLog.admin.routes.js`, mounted at `/api/v1/admin/audit-logs` in `routes.js`. `router.use(authenticate, authorize(ROLES.ADMIN))` once, then only `GET /` (no POST, PATCH or DELETE: entries are written by services, not through the API).
2. `auditLog.validation.js` -> `listAuditLogsQuerySchema`: the pagination fields spread in; `entityType` and `action` with `z.enum` on the constants (a wrong name -> `400`, not an empty page); `entityId` and `actorId` with `objectIdSchema` (`400`, never a `CastError`); `from` / `to` with `z.iso.datetime({ offset: true })` then `.transform(value => new Date(value))`, and an object `.refine` so `from` after `to` -> `400`.
   - Why a full date and time and not `2026-12-02`: as `to`, a plain date means midnight, so the whole day would silently disappear from the result. With the offset the admin can send Cairo time (`2026-12-02T00:00:00+02:00`); it is converted to UTC for the query.
3. `auditLog.service.js` -> `listAuditLogs(query)`: build the filter only from the keys that were sent; `createdAt: { $gte: from, $lte: to }`; then `find` + `countDocuments` on the same filter in `Promise.all`, sorted `-createdAt -_id` (the P2-T05 convention). Mongoose casts the string ids in the filter to ObjectIds by the schema.
4. Controller: `{ auditLogs }` + `buildPaginationMeta`, same shape as `/admin/users`.

**Review fixes (mentor)**
- **Indexes now end with `_id: -1`.** MongoDB uses an index for a sort only if the sort keys are in the index in the same order (or all reversed), after equality filters on the keys before them (MongoDB Manual, "Use Indexes to Sort Query Results"; the ESR guideline: Equality, Sort, Range). The list sorts by `createdAt` **and** `_id`, so an index on `createdAt` alone left the final sort to memory, on a collection that only grows. Example: `find({ entityType: 'User', entityId: X }).sort('-createdAt -_id')` walks `{ entityType, entityId, createdAt: -1, _id: -1 }` already in order and stops after `limit` entries.
- A comment in `recordAudit`: never put secrets in `before` / `after`.
- Docs: action names changed to `<entity>.<what happened>` in `data-model.md` and `order-state-machine.md`; the AuditLog table and indexes updated; the folder tree lists `audit/`.

**Verification**
- Mentor: ESLint and Prettier clean; `listAuditLogsQuerySchema` checked with `safeParse` (empty query gets defaults; Cairo offset converted to UTC; a plain date, `from` after `to`, an unknown action and a malformed id give `400`). The endpoints were **not** run against the database by the mentor.
- **Still to confirm by the learner in Postman:** change a role -> `200` and one entry in `auditlogs` with `actorId`, `actorRole`, `action`, `before.role`, `after.role`, `createdAt` (no `updatedAt`, no `__v`); same role again -> `409` and no new entry; change status -> one `user.status_changed` entry; `GET /admin/audit-logs?entityId=<that user>` -> only that user's entries, newest first; `?action=foo` -> `400`; `?from=2026-12-02` -> `400`; no token -> `401`; catalog manager, order operator, customer -> `403`.

**Concepts learned**
- Audit trails: append-only, immutability and its limits, actor snapshots, before/after of changed fields only, no secrets; polymorphic references (`entityType` + `entityId`); designing indexes from the queries (equality, then sort; sort keys in index order; tie-breaker in the index); `timestamps` as an object, `versionKey: false`, `immutable`; cross-module calls in a modular monolith (one public service function, one-way dependencies); two writes without a transaction and what "fail the request" really means; conditional updates to make a logged "before" exact; ISO 8601 date-times with offsets vs plain dates, UTC storage.

**Impact on other tasks**
- Every task that changes money, stock, roles, coupons or order status calls `recordAudit` and adds its action (and entity type) to `auditLog.constants.js`: P3-T04 `variant.price_changed`, P3-T05 `variant.stock_adjusted` (adds the `reason` enum and `meta`), P3 product creation, P4-T01 shipping zones, P4-T04 coupons, P5-T02/T05 stock by orders, P6 order and payment status.
- P5-T02: pass `{ session }` to `recordAudit` so the change and its entry are one transaction; then revisit decision 1 for the user changes too.
- P7 (seed): seeded stock goes through the inventory-adjustment service, so it writes `initial_stock` entries with the seed's admin as actor.
