# Learning log: Phase 4 (Cart, shipping, coupons, quote)

One entry per task that reached "Ready" in `/review-task`: date, task ID, the most important feedback, concepts learned. Phase 3 is in `phase-3-catalog.md`.

<!-- entries are appended below -->

## 2026-12-23 - P4-T01 Shipping zones

The learner did not know how to approach this task, and indexes were still unclear from Phase 3. The mentor explained it in three parts (create; read; update and delete). The learner accepted the three part 1 decisions, added the audit constants and wrote a first `createShippingZone`; at their request the mentor wrote the rest and chose the decisions of parts 2 and 3. Decisions: `docs/02-decisions.md`, "Shipping zones (P4-T01)".

**The feature in one story**
- A customer in Giza and a customer in Aswan order the same shoe. Delivery to Giza costs 50 EGP, to Aswan 120, and the store does not deliver to North Sinai at all. The admin tells the server this by grouping governorates into **zones**, each with one fee.
- A governorate in no active zone means "we do not deliver there".
- The one important rule: **a governorate is in at most one active zone.** With Giza in two zones (50 and 70), what would the customer pay?
- This task only manages the zones. P4-T05 uses them: it takes the governorate of the customer's address, finds its zone and adds the fee.

**Concept 1: an index, from zero**
- A book of 500 pages: to find the word "Giza" you turn every page, unless the book has an index at the back that says "Giza: page 40". A database index is the same: a small sorted list that MongoDB keeps next to the data. You declare it once in the model; MongoDB updates it by itself on every save.
- An index has two jobs: find things fast, and (with `unique`) refuse duplicates.

**Concept 2: a unique index on an array**
- For a normal field, one document gives one line in the index. For an array, MongoDB writes **one line per item** (a "multikey" index; there is nothing extra to write, it sees that the field is an array):

| Line in the index | Zone |
|---|---|
| `cairo` | Greater Cairo |
| `giza` | Greater Cairo |

- `unique` means "no two documents may have the same line". A new zone "Delta" with `giza` needs a line that is already there, so MongoDB refuses the whole save (error code `11000`, which we answer as `409`).
- It compares **different documents** only. `["giza", "giza"]` inside one zone passes the index, so Zod refuses it (`400`).

**Concept 3: a partial index**
- `partialFilterExpression: { isActive: true }` is a condition at the door of the index: only active zones get lines in it. The inactive zone is still in the database; it just has no lines, so `unique` cannot see it.
- Why we need it: the admin stops "Greater Cairo" and makes a new "Giza Only" with another fee. Nobody pays the old fee any more, so this must work. Without the condition, the stopped zone would hold `giza` forever.
- The answer to the check question: "Greater Cairo" is stopped, "Giza Only" is active and has `giza`, and the admin turns "Greater Cairo" on again. MongoDB must now write its lines into the index, finds `giza` taken, and refuses the update: `409`. No code of ours does this.
- One line to remember: `unique` says "no governorate twice"; `partial` says "among active zones only".
- A search uses this index only if it also says `isActive: true` (P4-T05).

**Concept 4: why the rule lives in the database, not in `if`**
- The natural idea: ask "is Giza taken?", then save. Two admins do it at the same moment: both ask, both hear "no", both save. Giza has two fees.
- This is **check-then-act**, the same race as stock (P3-T05). The cure is always the same: make the check and the write one step. Here the index does both at the moment of the save.
- So the service has no "is it taken?" query. It saves, and handles the refusal.

**Concept 5: turning the refusal into a useful message**
- The general handler would say "A record with this governorates already exists". The admin chose 7 governorates and cannot tell which one is the problem.
- The error carries `keyValue`, for example `{ governorates: 'giza' }`. `translateDuplicateGovernorate` reads it and answers "giza is already in another active shipping zone". A duplicate **name** is also `11000`, but its `keyValue` is about `name`, so it is left to the general handler.
- The `try/catch` is **outside** the transaction: the error leaving the callback is what cancels the transaction, so it must get out first.

**Concept 6: a snapshot (how an old order keeps its old fee)**
- There is no special table or tool. When an order is created (P5-T01), the server reads `fee: 5000` from the zone and writes `shippingFee: 5000` in the order. Two numbers in two places with no link between them. Tomorrow the zone becomes 7000; nobody touched the order.
- If the order kept the zone's **id** instead, every read would fetch the fee of today, and old orders would show a wrong total.
- The audit log is not used for this: it is there for the admin to see who changed a fee and when. No calculation reads it.

**Concept 7: settings as data**
- Delivery fees are in the database with endpoints, not in `.env`: the admin changes them any day without a developer or a restart, each change is checked and recorded, and `.env` could not refuse a repeated governorate.

**How it was built, file by file (`modules/shipping/`)**
1. `shippingZone.constants.js`: name limits and the collation (case is ignored), used by both the model and Zod.
2. `shippingZone.model.js`: the fields and the two indexes. `type: [{ type: String, enum: GOVERNORATES }]` reads from the inside out: a text, one of the 27 codes, and the `[ ]` make it a list of them. `required` accepts an empty list in Mongoose, so a validator checks the length.
3. `shippingZone.validation.js`: the create, update and list schemas. The update one is the create one with every field optional (`.partial()`), plus `isActive`, plus "at least one field".
4. `shippingZone.service.js`: the five functions (below).
5. `shippingZone.controller.js`: takes the validated request, calls the service, sends the response. Nothing else.
6. `shippingZone.admin.routes.js`: the guard (admin only) once for the whole router, then the paths. Mounted in `routes.js`.

The way of one request: `routes.js` -> guard (who are you, may you?) -> Zod (is the data right?) -> controller -> service -> database, then back.

**The service, function by function**
- `createShippingZone(actor, data)`: in one transaction, save the zone and write `shipping_zone.created`. `create([data], { session })` takes an array because `create` reads any extra object as another document; so it returns an array too, and `const [shippingZone]` takes the first.
- `getShippingZone(id)`: find it, or `404`. A stopped zone is returned too, or the admin could never turn it on again.
- `listShippingZones({ page, limit })`: the page and the total, together with `Promise.all`. That is allowed here because there is no transaction; inside one, operations go one by one.
- `updateShippingZone(actor, id, changes)`: **read, update, audit**, in one transaction.
  - Why read first, when the update alone would work? The audit entry needs the **old** fee, and after the update it is gone. `returnDocument: 'after'` gives only the new one. The read also gives the `404`, and tells us whether the fee really changed.
  - Why in a transaction? If another admin changes the zone between our read and our update, MongoDB reports a write conflict and Mongoose runs the callback again with fresh data. So the "before" in the log is always the fee that was really replaced.
  - The same fee again writes no entry: the log holds changes that happened.
- `deleteShippingZone(actor, id)`: no read needed: `findByIdAndDelete` returns the document it deleted, and that is the "before" of the entry.

**Stop or delete?**
- Stop = `PATCH { "isActive": false }`: the zone stays, its governorates are free, it can come back. Delete = gone for good, for a zone made by mistake. Same rule as categories and products.
- Deleting is safe here without a "is it used?" check, unlike a category: nothing points to a zone. Addresses match it by the governorate code, and orders hold a copy of the fee.

**Feedback on the learner's first version of `createShippingZone`**
- It saved the zone correctly, and it rightly had no "is it taken?" query. Missing: the audit entry, the transaction that keeps the two together, and the clear `409`.
- Good call by the learner: noticing that parts 2 and 3 repeat what they already know. `updateShippingZone` is `updateVariant` with other names.

**Review (`/review-task`, 2026-12-23): "Ready" after small fixes by the mentor**
- No bug found.
- `arrayOf` (Zod) and `wholeNumber` (Mongoose) were written twice, in catalog and in shipping: now one copy each in `common/validators/`. Coupons (P4-T04) will need `wholeNumber` as well.
- Two old comments in the audit module still described shipping zones as future work.
- Considered, not done: auditing changes of the governorates or of `isActive` (the task asks for creation and fee changes; written in the decisions as a known limit); an `isActive` filter on the list (at most 27 active zones).

**Verification**
- Mentor: ESLint and Prettier clean. Every endpoint called through the real app with a fake database: `200`, `201`, `400`, `401`, `403`, `404` and `409` as expected, one audit entry per real change and none for a refused one. The update was also run through the real Mongoose validators: `25.5`, `-1`, `[]` and `paris` are refused even without Zod. **The mentor ran nothing against the real database.**
- Learner, on Atlas (part 1): confirmed after creating a zone, repeating a governorate and stopping a zone.
- Learner, still to confirm in Postman (parts 2 and 3):
  - The list, then `limit=1` (`meta.total` keeps the full count). A stopped zone is in the list.
  - `GET /:id`: a real id `200`, an unknown id `404`, `abc` `400`.
  - `PATCH { "fee": 6000 }` -> `200` and one `shipping_zone.fee_changed` entry with both fees; the same body again -> `200` and no new entry.
  - `PATCH` another zone with a list that holds `giza` -> `409` naming it. `PATCH {}` -> `400`.
  - `DELETE` -> `200`, one `shipping_zone.deleted` entry; again -> `404`.
  - Each of them without a token -> `401`; with a non-admin token -> `403`.

**Concepts learned**
- What an index is; multikey, unique and partial indexes; enforcing a rule across documents in the database; check-then-act; `11000` and `keyValue`; snapshot vs reference; read-update-audit in one transaction; stop vs delete; settings as data; sharing a helper on its second use.

**To study next:** MongoDB Manual, "Partial Indexes" (the page is short, with one example). Then write `updateShippingZone` from an empty function without looking, and compare.

**Impact on other tasks**
- P4-T04 (coupons): the same shape again (admin CRUD, read-update-audit, `wholeNumber`), so a good one to write alone.
- P4-T05: find the zone with `{ governorates: <code>, isActive: true }`; nothing found = "we do not deliver there".
- P5-T01: store `shippingFee` in the order as a number, never the zone's id.
