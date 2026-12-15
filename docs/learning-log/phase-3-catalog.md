# Learning log: Phase 3 (Catalog)

One entry per task that reached "Ready" in `/review-task`: date, task ID, the most important feedback, concepts learned. Phase 2 is in `phase-2-auth-and-users.md`.

<!-- entries are appended below -->

## 2026-12-15 - P3-T01 Categories

The first catalog task, after a two-week break. The learner did not know indexes, collations or slugs before this task. The mentor explained it in three parts (create; update and delete; public reads) with eight decisions, all accepted as suggested. The learner wrote the validation, services, controllers and routes and fixed them through several reviews; at the learner's request the mentor wrote the constants and the model, the `$set`/`$unset` split, the update schema fixes and the final review fixes. Decisions: `docs/02-decisions.md`, "Categories (P3-T01)".

**The feature in one story**
- The shop groups products into sections ("Men Shoes", "Women Bags"). Staff (admin, catalog manager) create, rename, hide and delete them; shoppers see only active ones, as a list and one by one through a readable link (`/categories/men-shoes`).
- P3-T02 links products to a category (and forbids deleting a category that has products); P3-T06 filters products by category slug.

**Concept 1: an index, and a unique index**
- An **index** is like the index at the back of a book: a sorted list of one field's values, each pointing to its document. Without it MongoDB reads every document (a collection scan); with it, it jumps to the value.
- A **unique index** adds one rule: a value may appear only once. MongoDB checks the sorted list before every write and refuses a duplicate with error code `11000`, which `globalErrorHandler` turns into `409`. You already used it on `email` (P2-T01).
- Why the database and not a "find first, then create" in code: two requests at the same moment can both find nothing and both create. The index is checked inside the write, so only one wins.
- In Mongoose: `schema.index({ name: 1 }, { unique: true, ... })`. `{ name: 1 }` = the field, sorted ascending (`-1` = descending; for one field the direction does not matter). The second object holds the index options. `unique: true` on a field is a short form that has no room for other options.

**Concept 2: collation (rules for comparing text)**
- By default MongoDB compares text byte by byte: `M` is not `m`, so `Men Shoes` and `men shoes` are two different names, and in a sort every capital letter comes before every small one (`Zebra` before `apple`).
- For `email` we solved it with `lowercase: true` (store one form). For a category name we want to keep the name as the admin wrote it, so we change the **comparison** instead: an index with `collation: { locale: 'en', strength: 2 }`.
  - `locale`: whose language rules (Arabic has no capital letters, so it is not affected).
  - `strength`: how strict. `3` (default) = everything counts; `2` = ignore case only; `1` = ignore case and accents (`café` = `cafe`).
- The catch: a query uses a collation index only if it passes the **same** collation. That is why `CATEGORY_NAME_COLLATION` is one exported constant, used by the index and by the public list's sort.

**Concept 3: slugs and stable URLs**
- A **slug** is the readable part of a link: `men-shoes`. Made by the server from the name with `slugify` (`lower` for small letters, `strict` to keep only letters, digits and hyphens). The client never sends it.
- A link is an address: people bookmark it, share it, search engines store it. So the slug **never changes**, even when the category is renamed. `immutable: true` makes Mongoose drop any later change to it (silently, in `save()` and in update queries).
- Edge cases met: `Men's Shoes` -> `men's-shoes` without `strict` (would fail the slug regex); `!!!` or `鞋子` -> `""` (no slug possible, `400` with a message about the name); `Men Shoes` and `Men Shoes!` -> same slug (`409`).

**Part 1: create, step by step**
1. `npm install slugify`; `catalog/slug.service.js` -> `createSlug`, the only file that imports slugify (same idea as `sendEmail` for Resend).
2. `category.constants.js`: length limits, `CATEGORY_NAME_COLLATION`, `SLUG_REGEX`, `SLUG_MAX`. Shared by the model and Zod so they never drift.
3. `category.model.js`: `name` (collation unique index), `slug` (unique, `match`, `immutable`), `description`, `isActive`, timestamps; `toJSON` hides `__v`.
4. `category.validation.js` -> `createCategorySchema`: name trimmed, 2-50, at least one letter or digit; description optional. Unknown keys (`slug`, `isActive`) are stripped.
5. `category.service.js` -> `createCategory`: make the slug, refuse an empty one (`400`), skip an empty description, `Category.create`. No "does it exist?" query: the indexes decide.
6. Controller `201 { category }`; `category.admin.routes.js` with the guard set once; mounted at `/admin/categories`.

**Part 2: update and delete, step by step**
1. `updateCategorySchema`: `createCategorySchema.partial().shape` (every field optional, same rules) plus `description` that accepts `null` and refuses `""`, plus `isActive` as a real boolean; then `.refine` "at least one field" with `Object.values(data).some(value => value !== undefined)` (so `false` and `null` count as sent).
2. `updateCategory(id, changes)`: split the changes into `$set` (values) and `$unset` (nulls), then one `findByIdAndUpdate` with `returnDocument: 'after'` (otherwise you get the old document) and `runValidators: true` (otherwise schema rules are skipped on updates). `null` -> `404`.
3. `deleteCategory(id)`: `findByIdAndDelete`, `null` -> `404`. Hard delete; hiding is `PATCH { isActive: false }`. Response `200` with `data: null`.

**Part 3: public reads, step by step**
1. `category.routes.js` (no guard), mounted at `/categories`.
2. `GET /`: `listCategoriesQuerySchema` (pagination only). Service: `skip = (page - 1) * limit`, `find` active + `collation` + `sort({ name: 1 })` + `skip` + `limit` + `select` public fields, and `countDocuments` on the **same** filter, in `Promise.all`. Controller builds `meta` with `buildPaginationMeta`.
3. `GET /:slug`: `slugParamsSchema` (max length, then regex; the key matches the route param name). Service: one `findOne({ isActive: true, slug })`; hidden and unknown give the same `404`.

**Most important review feedback (mistakes made on the way, and why they mattered)**
- **ESM imports need the `.js` extension** (`'./category.model'` failed with `ERR_MODULE_NOT_FOUND`, so the server could not start).
- **`req.validated`, not `req.validate`**; and **pass the value, not the object**: `req.validated.params` is `{ id }`, so `findByIdAndUpdate({ id })` threw a `CastError` (every PATCH was `400`). The same mistake came back with `params.slug`.
- **`new AppError(message, statusCode)`**: with the arguments swapped, `res.status('...')` throws in Express 5 (it accepts only integers 100-999), inside the error handler itself, so the client got a raw `500`.
- **`.optional()` vs `.partial()` on an object**: `.optional()` makes the whole body optional, `.partial()` makes each field optional.
- **`a || b` between two schemas** is plain JavaScript and always returns the first (an object is truthy). Zod's way to also accept `null` is `.nullable()`.
- **`value && value === null` is never true** (`null` is falsy). And a field must not be in `$set` and `$unset` together.
- **Missing `await`**: `findOne(...)` without it is a Query object, always truthy, so the `404` never happened and an unknown slug returned `200` with `category: null`.
- **Route wiring**: the controller passed inside `validation(...)` instead of next to it; `body` instead of `query` for a GET; a route param named `:id` while the schema expects `slug`; an empty `.get()` that makes Express throw at startup.
- **Read filters must match**: `countDocuments()` without the `isActive` filter counted hidden categories; the detail query without `isActive` showed hidden ones.
- **Sorting text without the collation** puts `Zebra` before `apple`.

**Final review fixes (mentor)**
- `requiredString` moved to `common/validators/` so catalog schemas get "Name is required" style messages without importing the users module; friendly messages on every category rule.
- A name must contain a letter or digit on create **and** rename (it was only indirectly enforced on create, through the empty slug).
- Shared `ACTIVE_FILTER` and `PUBLIC_FIELDS` constants, so the list and the detail can never differ.
- `toJSON` hides `__v`; comments on every file and function explaining the why.
- `data-model.md` updated (collation index, immutable slug).

**Verification**
- Mentor: ESLint and Prettier clean; the server loads; schemas checked with `safeParse` (missing name, `!!`, `isActive: "yes"`, `description: null`, malformed and too long slugs); `createSlug` outputs checked. While checking imports, `scripts/seed-admin.js` was loaded by mistake: it connected, found the admin and changed nothing.
- Learner: every acceptance criterion and the extra cases confirmed in Postman (create, `409` on any case, `401`/`403`, PATCH with null/`isActive`/duplicate/unknown id, DELETE twice, public list order, hidden category `404`).

**Concepts learned**
- Indexes, unique indexes and why uniqueness belongs to the database; collation and `strength`; slugs and stable URLs; `immutable` fields; partial updates with `$set` and `$unset` (JSON Merge Patch); `returnDocument` and `runValidators`; hard delete vs hiding; offset pagination (`skip`, `limit`, total with the same filter); public vs internal representation (`select` as an allow-list); same `404` for hidden and missing; Zod `.partial()`, `.nullable()`, `.refine()` order.

**Impact on other tasks**
- P3-T02: `deleteCategory` gets the "has products -> `409`" check before the delete; products need an active category; product slugs reuse `createSlug` (decide there whether duplicates get `409` or a suffix).
- P3-T03: renaming a product follows the same stable-slug rule (acceptance criterion "the slug follows the rule you chose in P3-T01").
- P3-T06: filter products by category **slug**, and only in active categories.

## 2026-12-15 - P3-T02 Product and variant model, create product

The learner had never used a transaction or written to the audit log before this task. The mentor explained it in three parts (models; create product; category delete guard) with nine decisions, all accepted as suggested. At the learner's request the mentor wrote the models, constants and validation schema; the learner wrote the first service, controller and routes and fixed them after two reviews; then, at the learner's request, the mentor wrote the transaction and audit step, part 3, the final review fixes, the comments and the docs, and explained transactions and the audit log in the chat. Decisions: `docs/02-decisions.md`, "Products and variants, create product (P3-T02)".

**The feature in one story**
- A catalog manager adds the shoe "Air Runner" to "Men Shoes" in sizes 42 and 43. The shoe is one **product**; each size is a **variant** with its own SKU, price and stock. The product is saved with stock `0` everywhere: nobody can buy it until P3-T05 sets the first stock.
- P3-T03 edits and hides products, P3-T04 adds and edits variants (price changes audited), P3-T05 sets stock, P3-T06 to P3-T08 show products to shoppers.

**Concept 1: product vs variant, and why variants are their own collection (P1-T08)**
- A unique index compares **different documents**, never the items inside one document's array. If variants were an array inside the product, MongoDB could not refuse a repeated SKU or a repeated size+color inside one product; the code would have to guard it, and two requests at once would slip through.
- Stock deduction must be one atomic conditional update on one small document (`stock >= n`, P3-T05 and Phase 5).
- Cart lines, order items and audit entries all point to one `variantId`.
- Price: creating a product writes to two collections (so a transaction), and the product page needs a second query.

**Concept 2: attributes**
- Facts shared by every size of the product, shown as a small table on the product page: `[{ name: "Material", value: "Leather" }, { name: "Sole", value: "Rubber" }]`. The shopper reads them; they do not choose from them and they do not change the price. Size and color are different: they tell one variant from another, so they live on the variant.

**Concept 3: rules the database enforces (last line of defence)**
- `sku` is trimmed and uppercased by the schema **before** validation and saving, so `snk-42` and `SNK-42` collide in a plain unique index (no collation needed, unlike category names).
- `{ productId, size, color }` unique: a missing field is indexed as `null`, so one product can have only one variant without a size. `""` is a real value, different from missing, so empty strings are never stored.
- Mongoose `Number` has only `min`/`max`: an integer check needs a custom `validate` (`Number.isInteger`). Money is integer piasters.
- `ref` only tells `populate()` which model to read. MongoDB does not check that the category exists: the service does.

**Concept 4: a transaction (all or nothing)**
- The problem: the service writes three things in a row (product, variants, audit entry). Without a transaction, if the second variant has a duplicate SKU, the product (and maybe the first variant) stays in the database: a broken product nobody cleans up.
- The idea, like a bank transfer: the money leaves one account and arrives in the other, or neither happens. If every write succeeds, MongoDB **commits** (saves them all at once); if one fails, it **aborts** (undoes the earlier ones, as if the request never came). Until the commit, nobody outside the transaction sees the new product.
- The code: `mongoose.connection.transaction(async (session) => { ... })`. It opens the transaction, gives the callback a `session`, commits if the callback finishes, aborts if it throws (and throws the same error on), and returns what the callback returns.
- **The `session` is the transaction's pass.** Every write that receives it is inside; a write without it is outside and stays saved even if the rest is undone. Forgetting it in one write is the classic mistake.
- **Why `Product.create([doc], { session })` uses an array:** `create` reads every extra object as one more document (`create(a, b)` = two products), so Mongoose could not tell `{ session }` from a product. The docs say: to pass options, the first argument must be an array. An array goes in, an array comes out, so `const [product] = ...` takes the one product. The variants are already an array, so the options just follow it, and all of them are kept (`createdVariants`), not only the first.
- **`ordered: true`:** by default `create` sends several documents at the same moment (in parallel); `ordered: true` saves one, waits, then the next, and stops at the first failure. Inside a transaction they must go one by one, and Mongoose 9 throws if you pass a session with several documents without it.
- **Why no `Promise.all` inside a transaction:** the session is like one phone call with MongoDB. Two operations at the same moment on the same call are not supported (Mongoose docs: "undefined behaviour"): if one fails and the transaction aborts while the other is still running, nobody knows whether the second was undone. And here the order matters anyway: the variants need `product._id`, the audit entry needs the variant ids.
- **Why no `catch` inside:** the transaction learns that something went wrong only from an error leaving the callback. Catching it and staying quiet makes the callback "succeed", so the transaction **commits half the work** and the client gets `201`. To do something on an error, catch it **outside** the transaction (it is already aborted there) and throw again, as `createProduct` does to turn a duplicate slug into a clear message.
- **The callback may run more than once:** Mongoose retries on some temporary errors, so nothing inside may be unsafe to repeat (no email; send it after the transaction).
- **Who catches the error:** `Variant.create` throws `11000` -> the callback stops -> `transaction()` aborts and rethrows -> `createProduct` rethrows -> the controller's `await` throws -> Express 5 sends the rejected handler to the error middleware -> `globalErrorHandler` turns `11000` into `409` -> `sendError`. Every layer lets it pass; only the global handler answers.
- Transactions need a replica set (Atlas is one). Reads that change nothing (category check, slug) stay outside, to keep the transaction short.
- Reusable recipe for the next ones (P3-T05 is a single atomic update, P5-T02 order creation is the next transaction): reads and checks first; then `transaction(async (session) => { ... })`; `{ session }` on every write, `recordAudit` included; one `await` after another; no catch inside; no side effects inside; side effects after the commit.

**Concept 5: the audit log, and how to write to it**
- A permanent, never-edited record of important changes: **who** (actor id and role), **when**, **what happened** (`action`), **on what** (`entityType` + `entityId`), **values before and after**. Like a shop's camera or ledger: if a price became 15 EGP by mistake, the admin can see who did it and when. Required for money, stock, roles, coupons and order status, not for every edit (category edits are not audited).
- One door: other modules call `recordAudit(entry, { session })` from `audit/auditLog.service.js` and never touch the model.
- `before`/`after` hold **only the changed fields**, never a password, a token or a secret. A creation has no `before` (nothing existed): only `after`. A change has both (P3-T04: `before: { price: 150000 }`, `after: { price: 120000 }`).
- Inside a transaction, pass `{ session }`: the entry is saved or undone together with the change, so the log never holds a change that did not happen (this closes the P2-T10 gap for this operation).
- Recipe to log something new (next: `variant.price_changed` in P3-T04): (1) add the action to `AUDIT_ACTIONS` as `<entity>.<what happened>`; (2) add the entity type to `AUDIT_ENTITY_TYPES` if new (the model reads its `enum` from there); (3) call `recordAudit` after the change with the actor (`req.currentUser`), the ids and the changed fields. Read it with `GET /api/v1/admin/audit-logs?entityType=Product`.

**Part 1: models, step by step (mentor)**
1. `slug.constants.js`: `SLUG_REGEX` and `SLUG_MAX` moved from `category.constants.js` (now shared with products); `SLUG_MAX` raised to `200`.
2. `product.constants.js` and `variant.constants.js`: limits and `SKU_REGEX`, shared by the schemas and Zod.
3. `product.model.js` (`attributeSchema` with `_id: false`, array count validators like the addresses) and `variant.model.js` (`wholeNumber` validator, compound unique index).

**Part 2: create product, step by step**
1. `product.validation.js` -> `createProductSchema` (mentor): `arrayOf` and `optionalText` helpers; `z.httpUrl()` for images; `z.int()` for the price; `stock: z.never().optional()`; `.check()` on the variants array for repeats inside the body.
2. `product.service.js` -> `createProduct(actor, data)` (learner first, then mentor): category `404`/`409`, slug `400`, then the transaction (product, variants, audit), and outside it the duplicate-slug message.
3. `product.controller.js` (`201 { product, variants }`), `product.admin.routes.js` (guard once), mounted at `/admin/products` (learner).
4. `auditLog.constants.js`: `PRODUCT_CREATED`, `PRODUCT`.

**Part 3: category delete guard (mentor)**
- `deleteCategory`: `Product.exists({ categoryId: id })` -> `409` before the delete.

**Most important review feedback (mistakes made on the way, and why they mattered)**
- **Redeclaring and reassigning a `const`** (`variants` destructured, then `variants = ...` and `const variants = ...` again): a `SyntaxError`, the file could not load. Use one name per meaning (`variants`, `variantsToCreate`, `createdVariants`).
- **An arrow function that returns an object needs parentheses**: `(variant) => ({ ...variant })`. Without them `{` starts a function body.
- **Missing `await`** on `Category.findById` (again, as in P3-T01): a Query object is always truthy and has no `isActive`, so every request would have been `409`.
- **Using a value Zod already stripped**: `slug` came from the body (always `undefined`) instead of the slug just made, so every create would fail with "slug is required".
- **A typo repeated twice hides itself**: `attribites` in the destructuring and in `create` gave no error; attributes were just never saved.
- **Missing import** (`Variant`) and **wrong letter case in an import path** (`./Product.model.js`): works on Windows, fails on Linux, and two spellings of one path load the model twice (`OverwriteModelError`).
- **Missing `.js` in an ESM import** (again, as in P3-T01): `ERR_MODULE_NOT_FOUND`, the server cannot start.
- **Arguments in the wrong order**: the service takes `(actor, data)`; the controller passed only the body, so `data` was `undefined` (`500`).
- **Wrapping a returned object again**: `const product = await createProduct(...)` then `{ product }` gave `data.product.product`; destructure `{ product, variants }`.
- **Double negative in a message**: "Category is not inactive" means it is active.

**Final review fixes (mentor)**
- A duplicate product slug now answers "A product with a similar title already exists; change the title" (caught outside the transaction and rethrown), instead of "A record with this slug already exists".
- Clear messages when an item of `variants` or `attributes` is not an object.
- Leftover first line removed from `product.admin.routes.js`; comments on every new file and function; `data-model.md` and the folder structure updated.

**Verification**
- Mentor: ESLint and Prettier clean; all routes load; the models checked in memory (`99.5`, `-1`, `SNK 42`, 11 images refused; `snk-42-blk` stored as `SNK-42-BLK`; indexes defined); the schema checked with `safeParse` (valid body, `stock`, repeated SKU in any case, repeated size+color, `""` next to a missing size, bad prices, `mailto:` and `localhost` images, missing fields, `null` items); a `size` sent as `""` is not stored. Nothing was run against the database.
- Learner, still to confirm in Postman: `201` with two variants at stock `0`; `stock` -> `400`; duplicate SKU on another product -> `409` **and nothing new in Atlas**; repeated size+color, `99.5`, `-1`, bad URL -> `400`; unknown category `404`, hidden `409`; `401`/`403`; one `product.created` entry in `GET /admin/audit-logs?entityType=Product` and none for the failed attempt; delete a category with a product -> `409`, an empty one -> `200`; the indexes on `products` and `variants` in Atlas.

**Concepts learned**
- Product vs variant (SKU-level stock); embedded array vs separate collection for uniqueness; attributes; normalization before a unique index; missing vs `null` vs `""` in a unique compound index; custom integer validators; `ref` is not a foreign key; transactions (commit, abort, session, retries, no parallel work, no catch inside, catch-and-rethrow outside); `Model.create` array form and `ordered`; the audit log (`recordAudit`, `before`/`after`, inside a transaction); Zod `z.httpUrl()`, `z.int()`, `z.never()`, `.check()`.

**Impact on other tasks**
- P3-T03: the product slug is immutable (renaming keeps it); a moved product needs an active category; attributes and images use the same limits.
- P3-T04: new variants start at stock `0`; `stock` in the body is refused the same way; SKU immutability is decided there (the model does not mark it yet); price changes add `variant.price_changed` + `Variant` and pass `before`/`after`.
- P3-T05: add `initialStockSet` (or the chosen option); stock updates must keep `stock >= n` in the filter (update validators are off).
- P3-T06/T08: price lives on variants; the public `GET /products/:slug` reuses `SLUG_REGEX`/`SLUG_MAX`.
- P5-T02: order creation reuses the transaction recipe above.
