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
