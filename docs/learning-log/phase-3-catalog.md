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

## 2026-12-15 - P3-T03 Update and deactivate products

The learner did not know how to approach this task at the start. The mentor explained it in two parts (PATCH, including hiding with `isActive`; DELETE) and three decisions, all accepted as suggested. At the learner's request the mentor wrote `updateProductSchema`; the learner wrote the routes, the controllers and the first `updateProduct` and `deleteProduct`; after two reviews the mentor, at the learner's request, rewrote `deleteProduct`, added the shared helpers, wrote the comments and the docs. Decisions: `docs/02-decisions.md`, "Update and delete products (P3-T03)".

**The feature in one story**
- A catalog manager made "Air Runner" in P3-T02. Two days later they fix a typo in the title, change the photos, or move it to another category: that is `PATCH /admin/products/:id` with only the changed fields. When the shoe stops selling they hide it (`PATCH { "isActive": false }`): it stays in the database, shoppers stop seeing it (checked again in P3-T06/T08). If the product was created by mistake, `DELETE /admin/products/:id` removes it and its variants for good.
- P3-T04 edits the variants (price, size, color), so variants are refused in this PATCH.

**Concept 1: a partial update (PATCH)**
- The client sends **only what changed**; every field is optional, but at least one must be sent. Three kinds of value, three meanings: a value = change it; `null` = remove it (only `description` can be removed); missing = leave it alone. This is JSON Merge Patch, the same rule as categories (P3-T01) and addresses (P2-T09).
- **Arrays are replaced as a whole.** `images: ["a", "b"]` means "the images are now a and b", not "add them". To remove one image, the client sends the list without it; `[]` empties it. One meaning only, so nobody has to guess.
- The schema is built from the create schema: `createProductSchema.partial()` makes each field optional and **keeps its rules** (length, URL format, count). `.optional()` on the whole object would be wrong: it makes the whole body optional, not each field (same lesson as P3-T01).
- **Refuse what the client would think was saved.** Zod strips unknown keys silently. For `slug` that is fine. For `variants` it is not: the staff member would get `200` and believe a price changed. So `variants: z.never().optional()` answers `400` with a message that points to the right endpoint, exactly like `stock` on create.
- On the service side, `buildMergePatchUpdate(changes)` turns the body into one update: values into `$set`, `null`s into `$unset`. Now one shared helper in `common/utils/`, used by categories and products.
- **`runValidators: true`:** update queries skip the schema validators by default (Mongoose docs, "Update Validators"). Without it, an update could store 11 images even though the model says at most 10. With `$set` of the whole array the count validator runs; with `$push` it would not (Mongoose only checks the pushed items). That is one more reason arrays are replaced as a whole.
- **The slug does not follow the title** (stable URLs, P3-T01). It is not in the schema, and the model marks it `immutable`.

**Concept 2: soft delete vs hard delete**
- **Soft delete (hide):** a flag (`isActive: false`). Nothing is lost; links from old orders, audit entries and carts still point to something; it can be undone. Cost: the data stays, and every public read must filter on the flag.
- **Hard delete:** the document is gone. Clean, but anything that pointed to it now points to nothing, and it cannot be undone.
- Our rule (same as categories): **PATCH `isActive` hides, DELETE really deletes, and DELETE is guarded.** Each endpoint does exactly what its name says. Here the guard is "no variant has stock", because deleting a variant with 20 units would make 20 units vanish without any audit entry.
- Products are special because the variants live in **another collection**. MongoDB has no "cascade delete": deleting the product leaves its variants behind unless we delete them ourselves. That is why the variants, the product and the audit entry are deleted together in one transaction.
- Orders survive a delete because their items keep **snapshots** (title, SKU, price copied at checkout, P1-T08). Carts (P4) and order cancellation (P5) need care later (see "Impact on other tasks").

**Concept 3: why the delete runs fully inside the transaction (a race condition)**
- Without a transaction: we read the variants (stock `0`), then a catalog manager adds `+20` stock at the same moment, then we delete the variant: 20 units gone, and the check said "fine". Reading first and acting later on what you read is **check-then-act**, the classic race.
- Inside the transaction, MongoDB protects us (MongoDB Manual, "In-progress Transactions and Write Conflicts"):
  - If the `+20` lands **after our read but before our delete**, our delete gets a **write conflict**; `mongoose.connection.transaction()` retries the whole callback, reads stock `20`, and answers `409`.
  - If the `+20` comes **after our delete**, it waits until our transaction commits, and then finds no variant.
- The rules of P3-T02 still apply: `{ session }` on every operation (reads included, so they see the transaction's data), one `await` after another, no `catch` inside, and a `throw` (`404`, `409`) aborts everything.

**Part 1: PATCH, step by step**
1. `product.validation.js` -> `updateProductSchema` (mentor): `.partial()` of the create schema, plus `description` (`null` removes, `""` refused), `isActive` (real boolean), `variants` (refused); `.refine` "at least one field" last.
2. `product.admin.routes.js` -> `.route('/:id').patch(validation({ body, params: idParamsSchema }), updateProductController)` (learner).
3. `product.controller.js` -> `updateProductController`: `200 { product }` (learner).
4. `product.service.js` -> `updateProduct(id, changes)` (learner, then mentor): `ensureActiveCategory` only when `categoryId` is sent; one `findByIdAndUpdate(id, buildMergePatchUpdate(changes), { returnDocument: 'after', runValidators: true })`; `null` -> `404`.

**Part 2: DELETE, step by step**
1. `auditLog.constants.js` -> `PRODUCT_DELETED: 'product.deleted'` (learner).
2. Route `.delete(validation({ params: idParamsSchema }), deleteProductController)`; controller `200` with `data: null`, actor first (learner, order fixed by the mentor).
3. `deleteProduct(actor, id)` (mentor): inside `mongoose.connection.transaction`: `Product.findById(id).session(session)` -> `404`; `Variant.find({ productId }).session(session)`; any `stock > 0` -> `409`; `Variant.deleteMany`; `Product.deleteOne`; `recordAudit` with `before` = title, slug, categoryId and the variants (id, SKU, price).

**Most important review feedback (mistakes made on the way, and why they mattered)**
- **Filter by `_id`, not `id`.** `Product.deleteOne({ id })`: `id` is a Mongoose virtual, not a stored field. Since Mongoose 7 `strictQuery` is `false`, so the filter is sent as it is and matches **nothing**. The request still answered `200`.
- **`deleteOne` returns a result, not the document** (`{ acknowledged, deletedCount }`). So `deletedProduct.productId` was `undefined`, and a filter `{ productId: undefined }` is treated as `{ productId: null }`: no variant was deleted. Use `findById`/`findOneAndDelete` when you need the document.
- Together those two meant: `200`, nothing deleted, and an audit entry saying "deleted". **A success response proves nothing; check the database.**
- **A write without `{ session }` is outside the transaction** (`Variant.deleteMany`): it stays done even if the transaction aborts (again, as in P3-T02).
- **The agreed rule must be in the code:** the stock guard was missing.
- **An audit `before` must hold the data, not a query result**: after a delete, the entry is the only trace left.
- **Missing category check on update:** a product could be moved to an unknown or hidden category.
- **Duplicated code drifts:** the same category check was copied into `updateProduct`; now one `ensureActiveCategory`.
- **Same argument order everywhere:** services that audit take the actor first.

**Final review fixes (mentor)**
- `buildMergePatchUpdate` in `common/utils/`, used by `updateCategory` and `updateProduct` (P3-T04 is the third user).
- Comments on `updateProduct` and `deleteProduct` (slug rule, no audit for edits, `runValidators`, the race, P4/P5 follow-ups).
- `data-model.md` (product delete rule, `product.deleted`), folder structure (`common/utils/`), this log, the index.

**Verification**
- Mentor: ESLint and Prettier clean; all routes load; `updateProductSchema` checked with `safeParse` (`{}`, only `slug`, `description: null` and `""`, `images: []` and `null`, `isActive: "false"`, `variants`, bad `categoryId`); `buildMergePatchUpdate` output checked. Nothing was run against the database.
- Learner, still to confirm in Postman: title change -> `200`, slug unchanged; `categoryId` unknown `404`, hidden `409`, malformed `400`; 11 images `400`; `description: null` removes it; `images: []` empties them; `variants` in the body `400`; `isActive: false` -> `200`, variants unchanged in Atlas; DELETE a product with stock `0` -> `200`, product and variants gone from Atlas, one `product.deleted` entry in `GET /admin/audit-logs?entityType=Product`; DELETE again -> `404`; a variant with stock (set by hand in Atlas until P3-T05) -> `409`, nothing deleted; `401` without a token, `403` for customer and order operator. Note: recheck in P3-T06/T08 that a hidden product never appears in public reads.

**Concepts learned**
- Partial updates and JSON Merge Patch (value / `null` / missing; arrays replaced whole); Zod `.partial()` vs `.optional()`, `z.never()` to refuse a key with a clear message; update validators and `runValidators` (and what `$push` skips); soft vs hard delete; no cascade delete in MongoDB; check-then-act races and how a transaction's write conflicts and retries close them; `strictQuery` and why a wrong field name in a filter matches nothing; `deleteOne` result vs a returned document; `undefined` in a filter means `null`.

**Impact on other tasks**
- P3-T04: variant PATCH uses `buildMergePatchUpdate` (removing `size`/`color` with `null`); a variant added while its product is being deleted is a known, accepted gap.
- P3-T05: stock must be `0` before a product can be deleted, so the adjustment endpoint is how staff empty it.
- P3-T06/T08: public reads filter on `isActive` of product, category and variant; recheck that a hidden product never appears.
- P4: a cart line may point to a deleted variant; treat it as unavailable.
- P5: the delete guard must also refuse while an order that can still be cancelled holds one of the variants (cancel puts stock back).

## 2026-12-15 - P3-T04 Variant management

The mentor explained the task in two parts (add a variant; edit a variant) with seven decisions, all accepted as suggested. The learner wrote the first `createVariant` (transaction and audit included), the create controller and route, moved the variant schema into `variant.validation.js`, and started the update schema; at the learner's request the mentor finished `createVariant`, wrote the whole of part 2, moved the text helpers to `common/validators/`, switched the address schemas to them, and wrote the comments and the docs. In the chat the mentor explained decision 3 with an example, when a check goes inside or outside a transaction, and `return` vs `return await`. Decisions: `docs/02-decisions.md`, "Variant management (P3-T04)".

**The feature in one story**
- "Air Runner" was created with sizes 42 and 43. A week later a catalog manager adds size 44 (`POST /admin/products/:id/variants`, stock `0`). Later they discount size 44 only (`PATCH /admin/products/:id/variants/:variantId` with `price`), and the log keeps the old price, the new price and who changed it. When size 44 is no longer made, they hide it (`isActive: false`).
- P3-T05 gives the new variant its first stock; P3-T06/T08 show only active variants to shoppers.

**Concept 1: scoping a query by its parent**
- A variant is its own document, so `findById(variantId)` would find it even through **another product's** URL (`/products/A/variants/<a variant of B>`). Filtering on both, `{ _id: variantId, productId }`, makes the path a real rule: the variant must belong to that product.
- Wrong pair, unknown variant, unknown product: one `404` and one message. The answer reveals nothing more (project rule for `404`).

**Concept 2: why the SKU never changes**
- The SKU is the item's name everywhere outside the variant document: audit entries (`product.created`, `variant.created`), order snapshots, warehouse labels, reports. Change it and one item has two names in its history; a report would count two items.
- So: `sku` in a PATCH -> `400` with a message that says what to do (new variant, hide the old one), and `immutable: true` in the model as the last line of defence (Mongoose drops any update to it), like `slug`.

**Concept 3: an honest `before` in the audit log**
- The race: Ahmed reads price 1500; Mona changes it to 1400; Ahmed sets 1350 and logs "1500 -> 1350". The log lies: what was replaced was 1400.
- The fix (same as `deleteProduct`): read and update **the same document** inside one transaction. If anyone writes to it between our read and our update, our update gets a **write conflict** and `transaction()` reruns the whole callback with fresh data (MongoDB Manual, "In-progress Transactions and Write Conflicts"). The audit entry is in the same transaction, so the change and its entry are saved together or not at all.
- Only a **real** change is logged: `price` sent and different from the old one. Same price, or only `isActive`/`size`/`color` -> `200`, no entry.

**Concept 4: when a check goes inside or outside a transaction (from the chat)**
- Rule of thumb: a transaction when **more than one write** must succeed or fail together. One write on one document is atomic by itself.
- Ask: "if someone changes what I read between my read and my write, does something important break?" No, or rare and accepted -> outside, so the transaction stays short (`createVariant`'s product check). Yes -> inside, **and** the transaction must write to the document it read (`updateVariant`, `deleteProduct`).
- A read alone inside a transaction does not protect anything: it may return old data, and only writes to the same document conflict (MongoDB Manual, "In-progress Transactions and Stale Reads").

**Concept 5: `return` vs `return await` (from the chat)**
- `transaction()` returns what its callback returns. The callback's `return` goes to `transaction()`; the outer `return` goes from the service to the controller. Both are needed when the controller needs the value.
- Inside `try/catch`, `return await` keeps the error inside the `try`, so the `catch` can translate it. A plain `return` leaves the `try` with the promise, and a later failure skips the `catch`.

**Part 1: add a variant, step by step**
1. `variant.validation.js` -> `createVariantSchema`, moved out of `product.validation.js`, which imports it (learner).
2. `variant.service.js` -> `createVariant(actor, productId, data)`: `Product.exists` -> `404`, outside; in a transaction `Variant.create([{ ...data, productId }], { session })` and `recordAudit` (`variant.created`); outside, the size+color `11000` turned into a clear `409` (learner, finished by the mentor).
3. `variant.controller.js` -> `createVariantController` (`201 { variant }`); route `.route('/:id/variants').post(...)` in `product.admin.routes.js` (learner).
4. `auditLog.constants.js`: `VARIANT_CREATED`, `VARIANT` (learner).

**Part 2: edit a variant, step by step (mentor)**
1. `common/validators/clearableText.js` (value / `null` removes / `""` refused, optional `lowercase`).
2. `updateVariantSchema`: `.partial()` of the create schema plus `size`/`color` (`clearableText`), `isActive`, `sku` refused; `.refine` last. `variantParamsSchema` with `id` **and** `variantId`.
3. `variant.model.js`: `sku` `immutable: true`. `auditLog.constants.js`: `VARIANT_PRICE_CHANGED`.
4. `updateVariant(actor, productId, variantId, changes)`: in a transaction `findOne({ _id, productId }).session(session)` -> `404`; `findOneAndUpdate({ _id }, buildMergePatchUpdate(changes), { returnDocument: 'after', runValidators: true, session })`; `variant.price_changed` only for a real price change. `translateDuplicateSizeColor` shared with create.
5. `updateVariantController` (`200 { variant }`); route `.route('/:id/variants/:variantId').patch(...)`.

**Most important review feedback (mistakes made on the way, and why they mattered)**
- **Returning the function instead of the result** (`return createVariant` inside `createVariant`): the controller would have sent a function. Read the name you return.
- **The path's `productId` not put on the document**: `Variant.create(data)` without it fails the model's `required` (`400`), and the variant would never be linked to its product.
- **`entityType` and `entityId` must point to the same document**: `Variant` with the product's id made the entry unreachable by the `Variant` filter, and pointed to no variant at all.
- **`before`/`after` hold fields, not documents**: the whole product inside `after` would copy title, images and description into a log that is never deleted.
- **Missing `.js` in ESM imports** (third time, after P3-T01 and P3-T02): `ERR_MODULE_NOT_FOUND`, the server cannot start. ESLint does not catch it.
- **Importing a name the file does not export** (`optionalText` from `requiredString.js`) and a **circular import** waiting to happen (`product.validation` <-> `variant.validation`): shared helpers go to `common`.
- **A params schema must list every route param it validates**: `variantParamsSchema` had `variantId` only, so `req.validated.params.id` would have been `undefined`.

**Final review fixes (mentor)**
- `optionalText` and `clearableText` in `common/validators/`; `address.validation.js` uses them (own `refactor:` commit).
- One `translateDuplicateSizeColor` for create and update; `Product.exists` instead of `findById` for a yes/no check.
- Comments on every new file and function; `data-model.md`, the folder structure, this log, the index.

**Second review (after the commits): "Ready"**
- Rechecked every acceptance criterion against the code, the edge cases (`price: null` and `isActive: null` -> `400`, so a required field can never be `$unset`; a variant deleted between the read and the update -> write conflict, retry, `404`), and `Connection#transaction()` (Mongoose docs, `docs/transactions.md` and `types/connection.d.ts`, Mongoose 9: it commits, aborts on a throw and retries on transient errors). No code change needed.
- Two comments had gone stale and were updated: `buildMergePatchUpdate` now names variants as a current user, and `auditLog.constants.js` points to the next action (`variant.stock_adjusted`, P3-T05).

**Verification**
- Mentor: ESLint and Prettier clean; the app loads (no server, no database); `updateVariantSchema` checked with `safeParse` (`price`, `size: null`, `size: "  "`, `color: " Black "` -> `black`, `sku`, `stock`, `{}`, only unknown keys, `isActive: "false"`, `99.5`); `variantParamsSchema` with a bad `id`; address create/update with `""` and `null`; `sku` immutable in the model; `buildMergePatchUpdate` output (`$set` color and price, `$unset` size). Nothing was run against the database.
- Learner, still to confirm in Postman:
  - Part 1: size 44 -> `201`, stock `0`; `stock` in the body -> `400`; an existing SKU (other case, other product) -> `409`; size 42 with the same color again -> `409` with the size-and-color message; unknown product -> `404`; malformed id -> `400`; `401` without a token; `403` for customer and order operator; one `variant.created` entry (`GET /admin/audit-logs?entityType=Variant`).
  - Part 2: catalog manager changes the price `150000` -> `135000` -> `200` and one `variant.price_changed` entry with before, after and that actor; the same price again -> `200`, no new entry; `isActive: false` only -> `200`, no entry; `sku`, `stock`, `{}` -> `400`; a variant id of another product -> `404`; unknown variant -> `404`; size changed to an existing size+color -> `409`; `size: null` removes it in Atlas; `401`/`403`.
  - Addresses (refactor, behaviour unchanged): create with `apartment: ""` stores no apartment; PATCH `apartment: null` removes it, `""` -> `400`.

**Concepts learned**
- Nested resources and scoping a query by its parent; immutable identifiers (SKU) and why history depends on them; honest `before` values (read and write the same document in one transaction, write conflicts and retries); logging only real changes; when a check belongs inside a transaction; stale reads; `return` vs `return await` inside `try/catch`; `Model.exists()`; translating a specific duplicate key by its `keyValue`; shared validators and circular imports; Express `mergeParams` (considered, not used).

**Impact on other tasks**
- P3-T05: stock adjustments are variant code (`variant.*` or their own files); the variant already has `variant.created` as its first audit entry.
- P3-T06: if the product keeps a denormalized min/max price, `createVariant` and `updateVariant` must update it in the same transaction.
- P3-T08: public reads show active variants only; staff see all, with exact stock.

## 2026-12-18 - P3-T05 Inventory adjustments (including initial stock)

The mentor explained the task in two parts (the adjustment endpoint; the initial stock) with six decisions. The learner accepted the four part-1 decisions and asked the mentor to write part 1; then asked to be taught `$inc`, the race and the guards (a lesson in `docs/current-task.md`, plus the line `if (change < 0) filter.stock = { $gte: -change }` explained in the chat); then asked the mentor to finish the task, so the mentor took the two part-2 decisions as suggested and wrote part 2, the comments and the docs. The learner read the code and asked about three lines (answers below); `/review-task` returned "Ready" after small fixes the mentor applied at the learner's request. Decisions: `docs/02-decisions.md`, "Inventory adjustments (P3-T05)".

**The feature in one story**
- Size 44 of "Air Runner" was created with stock `0` (P3-T04). 20 pairs arrive: the catalog manager records `initial_stock` `20`. A month later `restock` `10` (stock 30). A pair is torn: `damaged` `-1` (stock 29). `lost` `-100` is refused (`409`) and nothing changes. Each successful adjustment leaves one entry in the audit log, the stock ledger.
- P5-T02 deducts stock for orders with the same pattern.

**Concept 1: `$inc` vs `$set`**
- `$set: { stock: 18 }`: JavaScript computed 18 from a value it read earlier, and the database stores it.
- `$inc: { stock: -2 }`: the database computes from the value it holds **now**. A negative number subtracts.

**Concept 2: the read-modify-write race (stock 3, two requests of `-2` at the same moment)**
- Read in JavaScript, check with `if`, write with `$set`: both read 3, both pass, both write 1. 4 units left out of 3, and one change is lost (lost update). The `if` checked a photo of the past.
- `$inc` alone: 3 -> 1 -> -1. Nothing lost, but negative stock (overselling).
- `$inc` with the condition in the filter (`{ _id, stock: { $gte: 2 } }`): the first matches (3 -> 1); for the second MongoDB checks 1 >= 2 at the moment of the write, nothing matches, `null` -> `409`. MongoDB finds, checks and updates one document as one step (MongoDB Manual, "Atomicity and Transactions"): an **atomic conditional update**.
- The line `filter.stock = { $gte: -change }`: "the result must not go below 0" is `stock + change >= 0`, which is `stock >= -change`. With `change = -2`, `-change = 2`. A positive change needs no stock condition.

**Concept 3: four guards, each against something else**
1. Zod: the shape of the request (whole number, not 0, a known reason). Not concurrency.
2. The condition in the filter: the real guard against races, checked by the database during the write.
3. `min: 0` in the schema: `save()` and `create()` only. Update validators never run on `$inc`, even with `runValidators: true` (Mongoose docs, "Update Validators Only Run For Some Operations").
4. The transaction: keeps the stock and its ledger entry together; it is not the race guard here.
- Rule: a decision that depends on a value that can change (stock, status, a flag) goes into the filter of the write, never into an `if` before it.

**Concept 4: "only once" is the same pattern**
- `initial_stock`: the filter says "flag not set yet" (`initialStockSet: { $ne: true }`) and the update sets it (`$set: { initialStockSet: true }`) next to the `$inc`. Check and mark in one step, so of two requests only one matches.
- `{ $ne: true }` and not `false`: a Mongoose default is not written into documents already in the database, and `$ne` also matches a missing field (MongoDB Manual, "$ne").
- Every other reason requires the flag (`initialStockSet: true`), so a variant's history always starts with `initial_stock`.

**Concept 5: when the filter matches nothing**
- `findOneAndUpdate` returns `null`, it does not throw. The service must throw, or the transaction commits as if all went well.
- `null` has several causes, so a read **after** the failed write picks the answer (`404`, or `409` with the reason). It decides nothing; the success path has no extra read.
- `before` for the audit = `after - change`: exact, because the update was one atomic step.

**Part 1: the adjustment endpoint, step by step (mentor)**
1. `auditLog.constants.js`: `VARIANT_STOCK_ADJUSTED`, `STOCK_REASONS`, `AUDIT_NOTE_MAX`.
2. `auditLog.model.js`: `reason` an enum, required when `action` is `variant.stock_adjusted` (`required` as a function); new `note` and `meta`, both immutable. `recordAudit` passes them on.
3. `stockAdjustment.validation.js`: `stockAdjustmentParamsSchema` (`variantId`), `createStockAdjustmentSchema` (`change`, `reason`, `note`).
4. `stockAdjustment.service.js`: `adjustStock(actor, variantId, data)`: one transaction, `findOneAndUpdate(filter, { $inc }, { returnDocument: 'after', session })`, throw on `null`, `recordAudit` with `before`/`after`/`reason`/`note`/`meta`.
5. `stockAdjustment.controller.js` (`200 { variant }`), `stockAdjustment.admin.routes.js` (guard with `router.use()`), mounted at `/admin/variants` in `routes.js`.

**Part 2: the initial stock, step by step (mentor)**
1. `variant.model.js`: `initialStockSet` (Boolean, default `false`).
2. `createStockAdjustmentSchema`: `.refine` on the object: `initial_stock` needs a positive change (path `change`).
3. `stockAdjustment.service.js`: `buildStockUpdate` (filter and update by reason), `explainRefusedAdjustment` (the read after a refused write: `404` or one of three `409` messages).

**Questions the learner asked while reading (and the answers)**
- *`filter.stock = { $gte: -change }`?* `$gte` = "greater than or equal". With `change = -2`, `-change = 2`, so the filter says "this variant **and** stock at least 2". "Stock must not go below 0" is `stock + change >= 0`, which is `stock >= -change`. A positive change needs no condition.
- *`data.reason !== STOCK_REASONS.INITIAL_STOCK || data.change > 0`?* A `.refine` describes the **valid** request: `true` = fine, `false` = error. It reads "valid if the reason is not `initial_stock`, or the change is positive". Any other reason passes on the first half; the error appears only for `initial_stock` **and** a negative change. The pattern "if A then B" is written `!A || B`. Why `400` and not leave it to the filter: a negative first stock is an input mistake (`400`), not a state conflict (`409`), and the acceptance criteria ask for `400`.
- *Why `{ $ne: true }` and not `false`?* `$ne` = "not equal". Variants saved before P3-T05 have no `initialStockSet` in the database (a default is not written into old documents). `{ initialStockSet: false }` would never match them, so they could never get an initial stock; `{ $ne: true }` matches `false` **and** a missing field. Alternative not taken: a migration script that writes `false` everywhere.

**Review (`/review-task`, 2026-12-18): "Ready" after small fixes by the mentor**
- All acceptance criteria are covered by the code; the learner confirms them in Postman (list below).
- `explainRefusedAdjustment` decided "already set" from the reason alone. Through the HTTP endpoint that was right (Zod makes an `initial_stock` change positive, so only the flag can refuse it), but a caller without Zod (the seed, P7-T05) sending a negative `initial_stock` would have been told "already set". Now each check looks at the field its filter condition is about, in the filter's order. Lesson: an error message must come from the same facts the filter checked.
- A known limit was written down: the read after the refused write may see a newer state in a rare race (transactions with read concern `"local"` may, not must, read from their snapshot). Only the message can be less precise; the data is never wrong.
- The comment on the `.refine` was made exact: Zod skips refinements while **any** field has a type error, so a client sees this error after fixing the others.
- A stale comment in `recordAudit` still said callers pass `{ session }` only "from P5-T02"; catalog does it since P3-T02. Updated, and the new `reason`/`note`/`meta` are described there.
- Considered, not done: a maximum per adjustment (the task has none, and `z.int()` already limits to safe integers); a `reason` filter on `GET /admin/audit-logs` (useful for "all lost units", not required; revisit with the low-stock report, P7-T03).

**Verification**
- Mentor: ESLint and Prettier clean; all routes load (no server, no database); the schema checked with `safeParse` (`20 restock`, `-2 damaged`, `note: "  "` dropped, `0`, `1.5`, `"20"`, missing reason, `stolen`, `order_placed`, `initial_stock` `-5` and `1.5`); an AuditLog stock entry without `reason` is refused and a role entry without it is valid; a new Variant has `initialStockSet: false`; the cast filter and update of an `initial_stock` checked in memory. Nothing was run against the database.
- Learner, still to confirm in Postman (on a variant never adjusted, stock `0`):
  - `restock` `20` first -> `409` "Set the initial stock first".
  - `initial_stock` `20` -> `200`, stock `20`, `initialStockSet: true`, one entry with reason `initial_stock`, before `0`, after `20`, `meta.change` `20`, the actor.
  - `initial_stock` again -> `409`, stock still `20`, no new entry. `initial_stock` `-5` -> `400`.
  - `damaged` `-2` -> `200`, stock `18`, one entry. `lost` `-100` -> `409`, stock still `18`, no entry. `restock` `10` -> `28`.
  - `change` `0`, `1.5`, `"20"`; missing reason; `stolen`; `order_placed` -> `400`. A body with `+20` -> `400` "not valid JSON".
  - Unknown `variantId` -> `404`; malformed id -> `400`; no token -> `401`; order operator or customer -> `403`.
  - Entries: `GET /admin/audit-logs?entityType=Variant&entityId=<id>`.

**Concepts learned**
- `$inc` vs `$set`; the read-modify-write race and the lost update; overselling; atomic conditional updates (the guard in the filter); `$gte` and `$ne` (and `$ne` on a missing field); defaults are not written into old documents; update validators and `$inc`; `null` from `findOneAndUpdate` and throwing to abort a transaction; a read after a failed write to pick the error; deriving `before` from an atomic result; `required` as a function in Mongoose; Zod `.refine` across two fields with `path`.

**Impact on other tasks**
- P5-T02: each order line is the same conditional `$inc` (`stock: { $gte: quantity }`) inside the order's transaction; one refused line throws and the whole order is aborted. Entries with `order_placed` and `meta: { change, orderId }`; add those reasons to `STOCK_REASONS` and keep the body on the manual reasons only.
- P5-T05 / P6-T04: cancellation restores stock with `$inc` and `order_cancelled`.
- P3-T03 delete guard (stock `> 0` -> `409`) can now be satisfied: bring the stock to `0` with an adjustment.
- P7-T03 reads `stock`; P7-T05 (seed) calls `adjustStock` with `initial_stock`.

## 2026-12-19 - P3-T06 Public product listing: filter, sort, paginate

The mentor explained the task in two parts (1 = the base list; 2 = filters and sort). The learner accepted the five part-1 decisions, then said the aggregation was new and asked to be taught each stage first: `docs/current-task.md` became a lesson (each stage's syntax on a restaurants/meals example, not the product pipeline), then "what is required" and "where in code". The learner wrote the `skip`, the `distinct` step (after a chat explanation of `distinct` vs `find().select()`), the first `$match` and most of the `$lookup` (the mentor fixed the syntax), then the validation, controller, routes file and the mount. At the learner's request the mentor wrote the rest of the pipeline, all of part 2, the review fixes, the comments and the docs. Decisions: `docs/02-decisions.md`, "Public product listing (P3-T06)".

**The feature in one story**
- A shopper opens the shop: `GET /api/v1/products` (no token) returns cards (title, first image, "from 1200 to 1500", in stock or not), newest first, 20 per page.
- They narrow it: `?category=men-shoes&minPrice=130000&maxPrice=140000&inStock=true&sort=price`. P3-T07 adds `q` (search) to the same endpoint; P3-T08 opens one product by slug.

**Concept 1: why an aggregation at all**
- The card needs a price and "in stock", but both live on the variants, in another collection (P1-T08). `find` on Product cannot see them.
- Two ways: compute them at read time (aggregation with `$lookup`), or keep a copy (`minPrice`, `maxPrice`, `inStock`) on the product. A copy must be updated by every write that touches a price, an `isActive` or a stock (five paths today, orders later); one forgotten path and the list lies. So: computed at read time. The cost: the price sort cannot use an index.

**Concept 2: what an aggregation is**
- A pipeline: an array of stages. Each stage receives the documents of the previous one, changes them, and passes them on. Order matters.
- `await Model.aggregate([...])` returns an array of **plain objects**, not Mongoose documents: no `toJSON` (so `__v` is not hidden by the model), no virtuals.
- Mongoose does **not cast** a pipeline: an id written as a string matches nothing; values must already have the right type.
- Inside a stage, a key starting with `$` is a MongoDB stage or operator (`$match`, `$min`); a string value starting with `$` means "the value of this field" (`'$images'`); `'$variants.price'` on an array of objects gives the array of the prices (`[120000, 150000]`). A plain string (`'count'`, `'variants'` in `as`) is a name we chose.

**Concept 3: the stages, in the order the list uses them**
1. `Category.distinct('_id', { isActive: true })` (before the pipeline): the values of one field, as a plain array (`[A, C]`), ready for `$in`. `find().select('_id')` returns documents (`[{ _id: A }]`), which `$in` cannot use.
2. `$match`: the same filter as `find`. First, so it can use an index and drop products early.
3. `$lookup`: the join. `from` (the collection name, `Variant.collection.name`), `localField: '_id'` = `foreignField: 'productId'`, an inner `pipeline` (active variants, `price` and `stock` only), `as: 'variants'`. A product without a match gets `[]`, it does not disappear by itself.
4. `$match` again: anywhere in the pipeline; here on the joined array (no index possible).
5. `$addFields`: adds computed fields and keeps the rest. `$min`/`$max` with one array operand walk through the array; `$gt: [a, b]` is `a > b`, and `a` can itself be an expression.
6. `$sort`: `-1` descending, `1` ascending; `_id` last as a tie-breaker.
7. `$facet`: the same documents go into two independent branches: `products` (`$skip`, `$limit`, `$project`) and `total` (`$count`). The result is **one** document: `[{ products: [...], total: [{ count: 37 }] }]`, hence `const [result] = ...`.
8. `$count: 'count'` counts the documents and puts the number in a field we named `count`. With no input it returns **nothing**, so `total` is `[]` and the service turns it into `0`.
9. `$project`: only the listed fields come out (`_id` by default). `1` keeps a field; `image: { $first: '$images' }` makes a new one (`null` when there are no images). Include (`1`) and exclude (`0`) cannot be mixed, except `_id: 0`.

**Concept 4: filters (part 2)**
- Express 5 "simple" query parser: every value is a string, a repeated key becomes an array (`?a=1&a=2`), no nested keys (`price[gte]` stays a literal key name). Hence flat names, and Zod checks every value.
- Zod on query strings: `z.coerce.number()` turns `""` into `0` (so `.min(1)` makes `""` a `400`); `z.coerce.boolean()` turns `"false"` into `true` (so `inStock` uses `z.literal('true')`); `z.enum` is the allow-list for `sort`; `.refine` with `path` compares two fields (`minPrice <= maxPrice`).
- Two different `minPrice`: the **query param** (the filter, a number from Zod, used in `$elemMatch` against each variant's `price`, built in JS before the pipeline runs) and the **computed field** (the card's lowest price, from `$addFields`). `$facet` computes nothing; it only splits the final documents into a page and a count.
- `$elemMatch`: the same array element must meet every condition. Without it, `{ 'variants.price': { $gte: 1300, $lte: 1400 } }` accepts variants at 1200 and 1500 (one element per condition).
- The filter runs after the `$lookup`, not inside it: inside, it would remove variants from the array and the card would show the wrong price range.
- The pipeline is a JS array and its filters are JS objects, so they are built with `if` (`buildVariantConditions`). Both price bounds go into one `price` object; writing `price` twice would replace the first.
- `PRODUCT_SORTS`: one object is both the Zod allow-list and the `$sort` stage.

**Review (`/review-task`, 2026-12-19): "Ready" after small fixes by the mentor**
- No bug found; all acceptance criteria are covered by the code (the learner confirms them in Postman, list below).
- `findListedCategoryIds` used `findOne().select('_id')`; now `Category.exists()`, which answers `{ _id }` or `null` without loading the document (same as `createVariant`).
- When no category can be listed (unknown or hidden slug, or none active), the service now returns `{ products: [], total: 0 }` without running the aggregation.
- Prettier formatting applied to `product.validation.js` and `product.service.js`.
- Docs that still said "decided in P3-T06" (`02-decisions.md` P1-T08 and P3-T04 sections, `data-model.md`) now state the decision.
- Considered, not done: a compound index `{ categoryId, isActive }` (the `categoryId` index already narrows the first `$match`; revisit with real data); denormalized prices (rejected, see decisions).

**Verification**
- Mentor: ESLint and Prettier clean; the query schema checked with `safeParse` in node: `{}` (defaults `page 1`, `limit 20`, `sort newest`), a full valid query (numbers coerced, `inStock: true`), `minPrice > maxPrice`, `maxPrice=`, `minPrice=0`, `1.5`, `abc`, `inStock=false`, `sort=password`, `category=Men Shoes`, a repeated `category` (array): all `400` with the right message. `slugParamsSchema` still works. **Nothing was run against the database**: the aggregation itself is untested.
- Learner, still to confirm in Postman (`GET /api/v1/products`, no token):
  - Data: product A active, two active variants (120000 and 150000), one with stock from `initial_stock`; product B hidden; product C in a hidden category; product D whose variants are all hidden.
  - Only A appears, `minPrice` 120000, `maxPrice` 150000, `inStock: true`, `image` the first image (or `null`), no `__v`, no `variants`. `meta` follows P2-T05; `page=2&limit=1` works; `limit=0` -> `400`.
  - `?category=<A's category slug>` -> A only; a hidden or unknown slug -> `products: []`, `total: 0`; `?category=Bad Slug` -> `400`.
  - `?minPrice=130000&maxPrice=140000` -> A does **not** appear; `?minPrice=140000` -> A appears; `?minPrice=200000&maxPrice=100000` -> `400`.
  - `?inStock=true` -> only products with an active variant in stock; with a price range, the in-stock variant must be the one in the range.
  - `?sort=price` cheapest first, `?sort=-price` most expensive first (both by `minPrice`); `?sort=password` -> `400`.
  - Recheck P3-T03: a deactivated product is gone from this list.

**Concepts learned**
- Aggregation pipeline and stage order; `Model.aggregate()` (plain objects, no casting); `distinct`; `$match`, `$lookup` (concise correlated subquery), `$addFields`, `$min`/`$max` on arrays, `$gt` as an expression, `$sort` with a tie-breaker, `$facet`, `$skip`/`$limit`, `$count` on empty input, `$project` and `$first`; `"$field"` references; `$elemMatch` vs conditions on different array elements; denormalization vs computing at read time; Express 5 query parser; Zod coercion traps (`""` -> `0`, `"false"` -> `true`), `z.literal`, `z.enum` from an object's keys, `.refine` with `path`; array destructuring of a one-document result.

**Impact on other tasks**
- P3-T07: `q` is added to this pipeline, before the `$lookup` (a `$text` match must be the first stage: check the docs then).
- P3-T08: the product page reuses the purchasable rule and `slugSchema`; it decides what the public sees about stock.
- P4/P5: the cart, quote and order check the same three flags (variant, product, category) on each line.

## 2026-12-22 - P3-T07 Product search

This task was completely new to the learner: they had not studied indexes, and said they were lost "from the index onwards". The mentor first explained a `$text` version; the learner tried the index themselves (`index: { name: 'text' }`), then asked for the better tool to be chosen and built. So the mentor wrote all the code (part 1 = the search, part 2 = the relevance sort), the review fixes and the docs. The learner's part was understanding it: they asked how a partial word is found, what a score is and who sets it, whether the table of word beginnings becomes too big, and what `$facet` does. This entry is written so it can be reread from zero. Decisions: `docs/02-decisions.md`, "Product search (P3-T07)".

**The feature in one story**
- A shopper types "air runner" in the search box. The frontend sends `GET /api/v1/products?q=air runner`.
- The task has two halves: **find** the products that contain those words, then **order** them so the closest one is first.

The same four products are used below:

| # | Title | Added |
|---|---|---|
| 1 | Air Runner | a month ago |
| 2 | Leather Sneakers | two weeks ago |
| 3 | Classic Shirt | a week ago |
| 4 | Air Max | yesterday |

**Concept 1: what an index is**
- A book of 500 pages: to find "MongoDB", either turn every page, or open the index at the back ("MongoDB: pages 12, 80"). A database index is that last part: prepared **before** anyone asks, so the question is answered without reading everything.
- We pay with **space** (the index is extra data) and a little work on every write, and get **speed** on reads. That trade is the same for every index.
- A **search index** is an index for text. It splits the title into words and writes, next to each word, the products that contain it: `air -> 1, 4`, `runner -> 1`, `sneaker -> 2`. Searching "air" reads one line and never looks at products 2 and 3. (The name of this idea: **inverted index**.)

**Concept 2: two tables for one title**

| | Words table | Beginnings table |
|---|---|---|
| In the code | `type: 'string'`, `analyzer: 'lucene.english'` | `type: 'autocomplete'`, `tokenization: 'edgeGram'`, `minGrams: 3` |
| "Leather Sneakers" is stored as | `leather`, `sneaker` | `lea`, `leat`, `leath`... and `sne`, `snea`, `sneak`... |
| Solves | singular and plural | a word that is not finished |
| Read by | the `text` operator | the `autocomplete` operator |

- **The root of a word (stemming):** fixed English rules cut the ending (the plural `s`, `ing`). It is not a dictionary and does not understand meaning. The rules run **twice**, once when the product is indexed and once on what the shopper typed, so `sneakers` and `sneaker` meet at the same word.
- **A partial word is not guessed:** `snea` is found because `snea` was stored in advance. So `sn` is not found (we start from 3 letters), and `akers` is not found (only beginnings are stored).
- **Why both:** for a product "Leather Shoe", the beginnings are `sho`, `shoe`; `shoes` is not one of them. Only the words table finds it.
- **Is the beginnings table too big?** (The learner's question.) It is bigger, and that is its price, but an 8-letter word gives 6 lines, not every possible piece (that would be 21); only the title is indexed; and a word shared by 50 products is one line with 50 products next to it.

**Concept 3: the code, read as sentences**
1. `productSchema.searchIndex({...})` in `product.model.js` only **prepares**: "Atlas, build these two tables for the title". `autoSearchIndex: true`, in the schema options (the second argument of `new mongoose.Schema`), means "ask for it when the app connects".
2. `$search` in `buildSearchStages` (`product.service.js`) is what **searches**: "open this index, look for `q` in the words table and in the beginnings table; one of them is enough". `compound` = several conditions together, `should` = the list of them, `minimumShouldMatch: 1` = at least one must match.
3. `...(q === undefined ? [] : buildSearchStages(q))`: the pipeline is a JS array, so the search stages are spread into it only when the shopper searched.

**Concept 4: relevance and score**
- **Relevant** = related to what the shopper typed. Sorting by relevance = the closest match first, not the newest or the cheapest.
- A computer compares numbers, so each found product gets a **score**, like an exam mark. **MongoDB** computes it while running `$search`; nobody sends it and it is not stored in the product, because it belongs to the pair (product, search text): Air Runner is close to "air runner" and has nothing to do with "shirt".
- What raises it: more of the typed words are in the title, and a **rare** word counts more than a common one ("runner" is in one product, "air" in two). The formula is called BM25; knowing its name is enough.
- Before part 2, `q=air runner` showed Air Max first, because it is newer. With the score, Air Runner has both words, so it comes first.

**Concept 5: from the score to the order**
1. MongoDB keeps the score **beside** the document, not in it. `{ $addFields: { searchScore: { $meta: 'searchScore' } } }` copies it into a field for the length of this request (`$meta` = "give me the information kept beside the document").
2. `relevance: { searchScore: -1, _id: -1 }` in `PRODUCT_SORTS`: a sort like `newest` and `price`.
3. The schema picks the default: `q` sent -> `relevance`; no `q` -> `newest`; a `sort` sent by the client always wins. `.default()` on `sort` could not do this, because a field sees only itself; `.transform()` at the end sees the whole query.
4. `.refine` refuses `sort=relevance` without `q` (`400`): no search, no score.

**Concept 6: `q` and the query string**
- Everything after `?` is `name=value` pairs joined by `&`. `q` is short for "query": a common habit, not a rule. The name only has to be the same in the client, the Zod schema and the service.
- A name that is not in the schema is stripped by Zod: `?search=shoe` returns **all** products with no error.
- The path of the value: URL -> `req.query` -> `validation` middleware (Zod) -> `req.validated.query` -> controller -> `listActiveProducts({ q, ... })`.

**Concept 7: `$facet` again**
- The page needs two answers from the same products: the 2 cards of this page and the total (5). A pipeline is one line: after `$limit` the rest is gone, after `$count` only the number is left. `$facet` splits the line in two, and both branches receive all 5.
- Each branch gives an array, even for one number, so the total is `result.total[0]?.count ?? 0` (`$count` gives `[]`, not 0, when nothing matched).

**Mistake worth remembering**
- `title: { index: { name: 'text' } }` does **not** make a text index: it makes a normal index on `title` whose **name** is "text". In the options of an index, `name` is only its label. If the server ran with that line, an unused index called `text` is still in Atlas (Mongoose never drops an index): delete it there.

**Traps to remember**
- A missing or misspelled search index gives an **empty list, not an error**, and Mongoose hides a failed creation. Every search empty? Look at Atlas > Search indexes before the code.
- Changing the index definition in the code does nothing to an index that already exists: edit or delete it in Atlas.
- A product created a moment ago may take a few seconds to be found.
- `$search` must be the first stage, and cannot be inside `$facet`.

**Review (`/review-task`, 2026-12-22): "Ready" after small fixes by the mentor**
- No bug found in the code.
- The comment on the search index said "Works on Atlas only". Wrong: the MongoDB Manual says MongoDB Search can now be installed on self-managed servers too. It now says what is needed.
- The comment on the first `$match` now states the cost of filtering after `$search` and why it was accepted.
- `docs/design/data-model.md` still said "a text index for search".
- Considered, not done: `isActive` and `categoryId` inside the `$search` filter (faster, but the "what may be listed" rule would live in two places); `fuzzy` for typos; logging a failed index creation (what Atlas answers when the index already exists was not verified, so it might log an error on every start).

**Verification**
- Mentor: ESLint and Prettier clean. The schema and the pipeline checked in node with a stubbed database: no `q` -> the P3-T06 stages, unchanged; with `q` -> `$search` first, together with category, price, stock and page; default sorts; `.*`, `(` and 100 characters accepted; 101 characters, empty, spaces only, a repeated `q`, `sort=relevance` without `q` and `sort=password` -> `400` with the right message. **Nothing was run against the database by the mentor.**
- Learner: tried the search (part 1) in Postman and reported that it works, without listing the cases.
- Learner, still to confirm in Postman. Data: "Air Runner" (120000), then "Leather Sneakers" (200000), then "Air Max" (150000).
  - `q=sneaker` and `q=snea` -> Leather Sneakers; with `category=<another category>` -> not there.
  - `q=.*` and `q=(` -> `200`, and not every product. `q=` and 101 characters -> `400`.
  - A hidden product whose title matches -> not there.
  - `q=air runner` -> Air Runner first; the same with `sort=newest` -> Air Max first.
  - `q=air&sort=price` -> Air Runner before Air Max. `sort=relevance` without `q` -> `400`.
  - No `q` -> newest first, as in P3-T06.

**Concepts learned**
- Index as "space for speed"; inverted index; analyzer, tokens and stemming; `edgeGram`; `$search` with `compound`/`should`, `text` and `autocomplete`; score, relevance and BM25; `$meta`; `.refine` vs `.transform` on a whole object, and why a default that depends on another field cannot be a `.default()`; query string conventions; regex injection does not apply when input is read as words.

**To study next:** normal MongoDB indexes (MongoDB Manual, "Indexes", then `explain()`): this project already relies on them (`slug`, `categoryId`, `sku`), and the search index will make more sense beside them.

**Impact on other tasks**
- P3-T08: no search in its scope; `buildSearchStages` can be reused if the staff list needs one.
- Any later change to how a product is hidden must keep the `$match` after `$search`: the search index knows only titles, not what is active.

## 2026-12-22 - P3-T08 Product detail by slug and staff product list

The learner had never used `populate` and said they did not know how to do this task at all. They wrote a first version of each of the three functions, moved the slug schema and wrote the public controller and route; the mentor reviewed each attempt, then finished the functions at the learner's request and explained them. This entry is written so it can be reread from zero. Decisions: `docs/02-decisions.md`, "Product page and staff product reads (P3-T08)".

**The feature in one story**
- A shopper likes the "Air Runner" card and clicks it: `GET /api/v1/products/air-runner`. They see the sizes and colors, the price of each, and which are in stock, then choose one. The `_id` of that variant is what goes into the cart (P4-T02).
- A catalog manager hid a product yesterday and wants it back. The public list hides it from them too, so they need their own reads: `GET /api/v1/admin/products` and `GET /api/v1/admin/products/:id`, which show everything.

**Concept 1: one product, two views**
- The database holds one product. The API shows two versions: the **public** one (only what a shopper may know) and the **internal** one (everything).
- Shopper: we **write the fields that go out**, one by one (an allow-list). If someone adds `costPrice` to the model next month, it does not leak. The opposite, "send everything and delete the secret fields", leaks each time somebody forgets.
- Staff: the whole document, because they are meant to see it.
- For something hidden, a shopper gets the same `404` and message as for something that never existed. A different answer ("this product is hidden") would already tell them it is there.

**Concept 2: `populate`**
- A product does not hold its category, only its id: `{ title: "Air Runner", categoryId: "c1" }`. Like having a phone number without the name.
- `populate` means "this id belongs to a document in another collection: fetch it and put it in place of the id". After it: `categoryId: { name: "Men Shoes", slug: "men-shoes" }`. Only the result changes, never the database.
- It knows where to look from `ref: 'Category'` in the Product model.
- The options: `path` = which field holds the id; `select` = which fields of the category to bring; `match` = bring it only if it meets this condition.
- **The trap:** `match` does **not** remove the product. With a hidden category the product comes back with `categoryId: null`. Without a check, a product that should be hidden is shown. So one line covers three cases: `if (!product?.categoryId)` = no such slug (`product` is `null`), a hidden product (the filter has `isActive: true`, so also `null`), a hidden category (`product` is there, `categoryId` is `null`).

**Concept 3: why the category uses `populate` and the variants do not**
- Look at **who stores the id**. The product stores `categoryId`, so there is an id to replace. The product stores nothing about its variants; each variant stores `productId`. So we ask the variants: "who has my `_id` in `productId`?" -> `Variant.find({ productId: product._id })`.

**Concept 4: the N+1 problem and `$in`**
- The staff list shows 20 products with their variants. The first idea, a loop with one query per product, sends 20 queries (100 for `limit=100`). One query for the list + N for its items = **N+1**. Like going back to the supermarket once per item on the list.
- The fix: write the whole list, go once, then share out what you brought.
  1. `products.map((product) => product._id)` -> `[p1, p2]`.
  2. `Variant.find({ productId: { $in: [p1, p2] } })`: every variant whose `productId` is **one of** these. They come back mixed in one array.
  3. For each product, `variants.filter(...)` keeps its own. No `await` here: everything is already in memory.
- Only the ids of **this page**: `Variant.find()` with no filter gives the right answer too, but reads every variant of the store to show 20 products.
- `populate` on a list does the same for the categories by itself: one query for all of them.

**Concept 5: `true`, `false` and "not sent"**
- `isActive` in the list has three states: `true` (active only), `false` (hidden only), `undefined` (not sent: both).

| Sent | Should filter? | `if (isActive)` | `if (!isActive)` | `if (isActive !== undefined)` |
|---|---|---|---|---|
| `true` | yes | yes | **no** | yes |
| `false` | yes | **no** | yes | yes |
| nothing | no | no | **yes** | no |

- The rule: when `false` or `0` is a real value, do not ask "is it true?", ask "is it there?".
- Before that, the value arrives from the URL as **text**, and `Boolean("false")` is `true` (any non-empty text is). `z.stringbool()` translates the word into the boolean it means.
- `.pipe(next)` in Zod = "give what came out of this check to the next one": first "is it text?", then "does it look like an id?". Each step has its own clear message.

**Mistakes worth remembering (most of them give a wrong answer, not an error)**

| Written | What happens | Right |
|---|---|---|
| `Variant.findOne(...)` for "the variants" | one document, not an array, so `.length` is `undefined` | `find` |
| `variants.length < 0` | never true: the smallest length is 0 | `=== 0` |
| `ensureActiveCategory(...)` without `await` | the code goes on without the answer, and an error in it is caught by nobody | `await` it (here `populate` replaced it: that function answers `409` with staff wording) |
| `Variant.findMany(...)` | not a Mongoose function: `500` | `find` |
| `variant.productId === product._id` | always `false`: two objects, even with the same id inside; every product shows `variants: []` | `.equals()` |
| `{ ...product }` on a Mongoose document | copies Mongoose's internals (`$__`, `_doc`), not the title | `product.toJSON()` first |
| `products.toJSON()` | an array has no `toJSON` | on each product, inside `map` |
| `$in: { ids }` | the braces make an object; `$in` needs an array | `$in: ids` |
| `Promise.all([await a, await b])` | the first `await` finishes before the second query starts, so they are not parallel | no `await` inside the array |
| a function reading `{ categoryId }` when the route param is `:id` | `undefined`, so every request is a `404` | the same name in the route, the schema and the function |

**Reading one new line**
- `const { categoryId: category, ...productFields } = product.toJSON();` = take `categoryId` out and call it `category`; put all the other fields in `productFields`.

**Why every list needs a `sort`**
- MongoDB promises no order without one. With pages, a product could then appear on two pages and another on none. The newest first, and `_id` last to decide between two products with the same time (the MongoDB Manual asks for one unique field in a sort used with `skip`).

**Review (`/review-task`, 2026-12-22): "Ready" after small fixes by the mentor**
- No bug found in the final code.
- The staff shape was written twice (list and single product): now one helper, `toStaffProduct`, and one constant for the category fields, so the two can never differ.
- Two old comments fixed: `product.routes.js` still said "P3-T08 adds /:slug", and `slugParamsSchema` was described as for categories only.
- Considered, not done: an index on `createdAt` for the staff list (small catalog, few readers); search in the staff list (not in the task; `buildSearchStages` can be reused).

**Verification**
- Mentor: ESLint and Prettier clean. Full requests sent through the real app (routes, token guard, Zod, services, Mongoose queries and `populate`), with the collections replaced by arrays in memory: every acceptance criterion passed, including one message for the four `404` cases, `isActive=false`, pages, and `401`/`403`/`404`/`400` on the staff routes; the staff list sent one variants query and one category query for the whole page. **Nothing was run against the real database.**
- Learner, still to confirm in Postman:
  - `GET /products/<slug>` without a token -> `200`, active variants only, `inStock`, no `stock`, no `sku`, no `isActive`.
  - Hide one variant -> it disappears from the page. A variant with stock 0 stays, `inStock: false`.
  - Hide the product -> `404`, and it is gone from `GET /products` and from the search too (recheck of P3-T03). Show it again and hide its category -> `404`. Unknown slug -> `404`. `/products/Air Runner!` -> `400`.
  - `GET /admin/products` as admin or catalog manager -> hidden products included, each with its own variants and stock. `isActive=false`, `isActive=true`, `categoryId=<id>`, `limit=1` (check `meta.total`), `isActive=abc` -> `400`.
  - `GET /admin/products/<id>` of a hidden product -> `200`; an unknown id -> `404`.
  - Both staff routes: no token -> `401`; customer or order operator -> `403`.

**Concepts learned**
- Public vs internal representation; allow-list; `populate` (`path`, `select`, `match` and its `null`); which side stores the reference; N+1, `$in` and grouping in memory; comparing ObjectIds; Mongoose document vs plain object (`toJSON`); three-state filters; `z.stringbool()` and `.pipe()`; `Promise.all` without inner `await`; stable sorting for pages; renaming and rest in destructuring.

**To study next:** Mongoose "Populate" (the first page and "Query conditions and other options"), then try to rewrite `listStaffProducts` from an empty function, without looking.

**Impact on other tasks**
- P4-T02: the cart receives the variant `_id` from this page and must check the same three flags again (variant, product, category): the page may have been opened an hour ago.
- Phase 3 is complete.
