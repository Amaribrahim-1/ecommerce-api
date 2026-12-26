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

## 2026-12-24 - P4-T02 Cart: add item and view cart

The learner could not follow this task at first: "I did not understand the task, the code or the flow". The mentor had explained too much at once, and code came before understanding. The task was restarted from zero with one small data set, and `getCart` was then built by the learner one step at a time. At the learner's request the mentor wrote the model, validation, controllers and routes and finished `addCartItem`. Decisions: `docs/02-decisions.md`, "Cart: add item and view cart (P4-T02)".

**The feature in one story**

Prices in EGP here; the code uses piasters. `v42` costs 1200 with 3 in stock, `v40` costs 1100 with 50 in stock. Mona is a new customer.

| Mona does | What the server thinks | The cart after |
|---|---|---|
| Adds 2 of `v42` | No cart yet: create one. 2 of 3, fine | `v42: 2` |
| Adds 1 of `v42` | Already there: increase it. 3 of 3, fine | `v42: 3` (still one line) |
| Adds 1 of `v42` | 3 + 1 = 4, only 3 in stock: refuse (`409`) | unchanged |
| Adds 1 of `v40` | A new variant: a new line | `v42: 3`, `v40: 1` |
| Opens the cart | (3 x 1200) + (1 x 1100) | sees 4700 |

**Concept 1: the cart is a shopping list, not a sale**
- It is a paper that says "what" and "how many". No price is written on it and nothing is reserved on the shelf.

```js
{ userId: 'mona', items: [{ variantId: 'v42', quantity: 3 }] }
```

- The price is read from the catalog every time the cart is opened. If it were copied into the cart, Mona would see last week's price.

**Concept 2: the four gates of `POST /cart/items`**
1. Who are you? No token `401`, not a customer `403` (router guard).
2. Is the request well formed? Quantity `0`, `1.5`, `11`, or id `abc`: `400` (Zod, no database).
3. Can it be bought? The variant, its product and its category must all be active, or `404` (`findPurchasableVariant`).
4. Does the quantity fit? **What she has + what she asks for**, against the maximum and the stock, or `409`.
- `400` or `409`? `400`: the request is wrong whatever the situation ("1.5 shoes"). `409`: the request is fine, but not with the current state ("4 shoes" when there are 3).

**Concept 3: saving, one of three cases**

| Case | What runs |
|---|---|
| No cart | An **upsert** creates an empty one ("find it, or create it"), then the last case |
| The variant is in the cart | `$inc: { 'items.$.quantity': 1 }` |
| The variant is not in the cart | `$push` a new line, only if no line has it (`$ne`) |

- `$` in `items.$.quantity` means "the line that the filter found". `$inc` adds to the number stored now, so two clicks at the same moment are both counted.
- Why not read the cart, change it in JavaScript and `save()`? Between the read and the save another request may have changed it, and we would overwrite that change.
- Why search by `variantId` **and** `userId`? The user picks the cart, the variant picks the line inside it. Without `userId` we could change somebody else's cart.

**Concept 4: `populate`**
- The cart holds only an id. `populate` goes to the other collection and puts the whole document in place of the id. A `populate` inside it does the same one level deeper:

```js
// before
{ variantId: '6b21...', quantity: 3 }
// after
{ variantId: { _id: '6b21...', sku: 'AIR-42-BLK', price: 150000,
               productId: { _id: '...', title: 'Air Runner' } }, quantity: 3 }
```

- The field keeps its name, so `variantId` now holds a variant. That is why `getCart` starts with `const variant = item.variantId`.
- A document that no longer exists gives `null`.

**Concept 5: `filter`, `map`, `reduce`, `find`**

| Method | Question it answers | Gives back |
|---|---|---|
| `filter` | Which lines stay? | An array, maybe shorter |
| `map` | What does each line look like? | An array of the **same** length |
| `reduce` | What do all the lines add up to? | One value |
| `find` | Which line is the one I want? | One line, or `undefined` |

- In `getCart`: `filter` drops the lines of deleted variants, `map` shapes each line and computes `lineTotal`, `reduce` adds the `lineTotal`s into `subtotal`. `lineTotal` needs one line, so it is inside the `map`; `subtotal` needs all of them, so it comes after.

**How to think when lost (the most useful lesson here)**
1. Start from the end: write the JSON you want to return.
2. For each field ask "where is it?". `quantity`: the cart line. `sku`, `size`, `color`, `unitPrice`: the variant. `title`: the product. `lineTotal`: computed.
3. Ask "what do I loop over?". Every line of the answer is one line of the cart, so loop over the cart. Starting from the variants is what made the first version hard: a variant does not know how many Mona wants.
4. Do one step, print it, then do the next.

**Mistakes made in `getCart`, and what each one teaches**

| Mistake | What happened | Remember |
|---|---|---|
| `Cart.findById(userId)` | Always `null`, so the cart always looked empty, with no error | `findById` searches by the document's own `_id`. For another field: `findOne({ userId })` |
| `console.log` after the `if (!cart) return` | Printed nothing | When something is empty, print before the first `return` |
| `path: 'items.$.variantId'` | No query, no error, the id stayed an id | `$` belongs to updates. `populate` goes over all lines by itself: `items.variantId` |
| `{ ...item }` on a line | `quantity` was lost | A Mongoose document is not a plain object; `...` copies its internals. Name the fields |
| `if` inside `map` to skip a line | Left `undefined` in the array, and `reduce` would crash | `map` never removes. Use `filter` |
| `lines` and `subTotal` in one return, `items` and `subtotal` in the other | The client would find the fields only when the cart is empty | Every `return` of a function has the same shape |
| Only one of the two returns of `addCartItem` changed | The first add answered correctly, the second one raw | Look for every `return`, and send the same request twice |

- Done well: handling the empty cart from the start, keeping `productId` in `select` so the second `populate` can work, a `reduce` that starts from `0` (it also covers an empty cart), and reusing `getCart` in `addCartItem` instead of copying it.
- Good questions by the learner: why `isActive` is checked when adding but not when viewing, and why one missing variant does not stop the whole function. The answer to both: **when adding, refuse what is wrong; when viewing, show what you can and explain the problem.** One bad line must not hide four good ones.

**How it is built, file by file (`modules/cart/`)**
1. `cart.constants.js`: the two limits, shared by the model, Zod and the service.
2. `cart.model.js`: one cart per user (unique `userId`), the lines embedded in it.
3. `cart.validation.js`: the body of the POST.
4. `cart.service.js`: `addCartItem` (gates 3 and 4, then the save) and `getCart` (read, filter, shape, add up).
5. `cart.controller.js` and `cart.routes.js`: HTTP in and out, and the customer guard for the whole router.
6. `catalog/variant.service.js`: `findPurchasableVariant`, because catalog owns the rule.

**Review (`/review-task`, 2026-12-24): "Ready" after small fixes by the mentor**
- No bug in the main flow.
- `getCart` also skips a line whose **product** is missing: it is read after the variants, and an admin may delete it in between. Rare, but it would have been a `500`.
- `variantId` comes first in each line, and `getCart` got its comments, including what it does not handle yet.
- Considered, not done: `lean()` in `getCart` (faster reads, but the project uses it nowhere, and 50 lines at most do not need it); `updateOne` instead of `findOneAndUpdate` in `addCartItem`, now that the returned cart is only used as "did it match?" (the same result).

**Verification**
- Mentor: ESLint and Prettier clean. Both endpoints called through the real app with a fake database, 33 checks: every acceptance criterion, a price change, a deleted variant, and two first adds at the same moment (one line of 2). **The mentor ran nothing against the real database.**
- Learner, in Postman: confirmed a new variant and the same request again, the GET after it, the empty cart of a new customer, quantity 11 (`400`) and an admin token (`403`).
- Learner, not confirmed yet:
  - Quantity `0`, `-1`, `1.5` -> `400`; more than the stock -> `409`.
  - A hidden variant and an unknown id -> `404`.
  - No token -> `401`.
  - A second customer does not see the first one's lines.
  - In Atlas, `carts` -> Indexes: `userId` is UNIQUE.

**Concepts learned**
- Intention vs sale; reading the price at view time; upsert; `$inc`, `$push`, `$ne` and the positional `$`; `400` vs `409`; nested `populate`; `filter` / `map` / `reduce` / `find`; Mongoose document vs plain object; one shape for one answer.

**To study next:** MDN, `Array.prototype.map()`, `filter()` and `reduce()`. Then write `getCart` again from an empty function, starting from the JSON, and compare. After that, explain `addCartItem` line by line in your own words: most of it was written by the mentor.

**Impact on other tasks**
- P4-T03 completes the cart: change a quantity, remove, clear, and mark lines that are hidden, deleted or short of stock.
- P4-T05 and P5-T01 check everything again before money is involved.

## 2026-12-24 - P4-T03 Cart: update, remove, clear, stale items

The learner said they could not have done this task alone, and was lost twice in part 3: once when code came before the picture, once when three edits came in one message. What worked, again: the picture first, then one small edit, test it, then the next. The learner wrote the first version of every service function and all the `getCart` changes; at their request the mentor wrote the validation, controllers and routes and finished `removeCartItem`, `clearCart` and `updateCartItem`. Decisions: `docs/02-decisions.md`, "Cart: update, remove, clear, stale lines (P4-T03)".

**The whole task in three lines**
1. Take something out of the cart, or empty it.
2. Change how many.
3. Learn that something in the cart can no longer be bought.

**Part 1: remove and clear**
- The cart is one document, and a line is one object inside its `items` array. So removing a line is not a delete, it is an **update** of the cart:

```js
// before
{ userId: 'mona', items: [{ variantId: 'v42', quantity: 3 }, { variantId: 'v40', quantity: 1 }] }
// after removing v40
{ userId: 'mona', items: [{ variantId: 'v42', quantity: 3 }] }
```

- `$pull` removes from an array the items that match a description: `{ $pull: { items: { variantId } } }` reads "from `items`, take out the one with this `variantId`". Left: the name of the array. Right: what the item looks like.
- If nothing matches, `$pull` does nothing and gives no error. So `variantId` is written twice, with two jobs: in the **filter** it answers "is it in the cart?" (no -> `null` -> `404`), in the **`$pull`** it says which line goes.

**Part 2: change the quantity**

The cart has `v42: 3` and Mona sends `quantity: 2`:

| Request | Means | Result |
|---|---|---|
| `POST /cart/items` | "add 2 more" (`$inc`) | 5 |
| `PATCH /cart/items/v42` | "make it 2" (`$set`) | 2 |

- The PATCH can be sent twice without harm; the POST cannot. The name for this is **idempotent**.
- `items.$.quantity`: the `$` is "the line that the filter found". Without `items.variantId` in the filter, MongoDB does not know which line.
- The order of the checks is a decision: "in your cart?" (`404`), then "still sold?" (`409`), then "enough stock?" (`409`), then save. Asking "still sold?" first would tell a stranger that a hidden item exists.
- Why a second `404` after the save, when we already checked? The line can be removed from another tab between the check and the save.

**Part 3: the shop changed while the cart waited**
- You write a shopping list on Saturday and go on Thursday. The list is the same, the **shop** is not: one pair left of the first shoe, the second is no longer sold. The list cannot tell you. A shop assistant looks at the list, then at the shelf, and tells you. The list is the cart, the shelf is the catalog, and **the assistant is `getCart`**.

| Line | Shelf | `issue` | `availableQuantity` | Counted |
|---|---|---|---|---|
| `v40` x 1 | 50 left | `null` | `null` | yes |
| `v42` x 2 | 1 left | `insufficient_stock` | 1 | no |
| `v45` x 1 | hidden by the admin | `unavailable` | `null` | no |
| `v77` x 1 | deleted | `unavailable` | `null` | no |

- "Still sold?" comes before "enough?". Otherwise Mona lowers the quantity to 1, and only then hears that it is not sold at all.
- **The deleted product.** `populate` is a clerk who takes each id and puts the item's card in its place. No card for `v77`: he leaves `null`, and the id is lost, so Mona could never remove that line. `transform: (doc, id) => doc ?? id` tells him: "if there is no card, leave the id".
- **How does the user know what to do?** They never see this JSON. The frontend reads `issue` and shows "only 1 left" or "no longer available" with a remove button, which sends the DELETE with that `variantId`.

**Why `null` and not a missing field** (the learner's question)
- JSON drops `undefined`, so a missing `unitPrice` could mean "no price", "the backend forgot it" or "I misspelled it". `null` says: the field exists and is empty on purpose. It is about clarity; nothing was broken.
- `lineTotal` is different, that one prevents a bug: no price times a quantity is `NaN`, and `1100 + NaN` is `NaN`. Postman showed `null` only because JSON turns `NaN` into `null`.

**Mistakes made, and what each one teaches**

| Mistake | What happened | Remember |
|---|---|---|
| `findOneAndDelete({ userId, variantId })` to remove a line | Always `404`; with a "fixed" filter it would have deleted the **whole cart** | Ask first: am I deleting a document, or editing one? |
| `'variant.id'`, then `'variant._id'` in the filter | Never matches, always `404`, no error | Write the stored document down and walk from the outside in: `items`, then `variantId` |
| `{ $pull: { 'items.variantId': null } }` | Did not say which line | `$pull: { array: description }` |
| Filter with `userId` only | The cart is always found, so the `404` can never happen | The filter must contain what you want to know |
| `throw new AppError('Cart not found', 200)` | An error with a success status | If nothing is wrong, throw nothing |
| No `return` in the service | The controller sends `data: {}` | Follow the value: service -> controller -> response |
| `(userId, { variantId, newQuantity })`, called with three separate values | Both `undefined`, always `404` | Before writing a function, look at how it is called |
| `getLineIssue()` outside the `map`, with no arguments | One answer (`unavailable`) for every line | A question about each line belongs inside the `map` |
| `return item.issue ? 0 : ...` in `reduce` | Erased everything added so far | To skip an item in `reduce`, return `sum` unchanged |
| Putting the returned object in `issue` | `issue: { issue: ... }`, while the subtotal still looked right | Read the whole response, not only the number |

- Done well: `$set` with `items.$.quantity` right on the first try, all the checks before the save, the third `populate` level written without help, and testing each step before the next.
- The learner's own idea, kept because it is better than the mentor's plan: `getLineIssue` returns `issue` **and** `availableQuantity`. The place that knows the problem also says how many are left.

**How it is built, file by file (`modules/cart/`)**
1. `cart.constants.js`: `CART_LINE_ISSUES`.
2. `cart.validation.js`: `quantitySchema`, shared by add and update; `updateCartItemSchema`; `cartItemParamsSchema` for the path.
3. `cart.service.js`: `removeCartItem`, `clearCart`, `updateCartItem`, `ensureEnoughStock` (shared with `addCartItem`), `getLineIssue`, and `getCart` with the wider `populate`.
4. `cart.controller.js`, `cart.routes.js`: the three endpoints, behind the router's customer guard.

**Review (`/review-task`, 2026-12-24): "Ready"**
- No bug found in the final code.
- Mentor fixes: comments that still described the old behavior (deleted lines left out, hidden lines not handled, what `getLineIssue` returns), braces around the short-stock `if`, comments on `transform` and on `null`, and two old notes in `cart.model.js` and `product.service.js`.
- Known and accepted: the purchasable rule is now in two places (`findPurchasableVariant` and `getLineIssue`). The second works on data already loaded, so 50 lines do not become over 100 queries.

**Verification**
- Mentor: ESLint and Prettier clean. All five cart endpoints called through the real app and real Mongoose with the collections replaced by arrays, 52 checks, all passing. **The mentor ran nothing against the real database.**
- Learner, in Postman: said parts 1 and 2 work (the cases were not listed). Part 3: saw lines of a removed product as `unavailable` with subtotal 0. In that test the product was gone but its variants were still in the database; `DELETE /admin/products/:id` removes both, so it was probably deleted by hand in Atlas (leftover variants to clean up).
- Learner, not confirmed yet:
  - Hide a variant, then its product, then its category: `unavailable`, out of the subtotal, and back to normal when shown again.
  - Lower the stock below the quantity: `insufficient_stock` with the number left.
  - Delete a product through the API (stock 0 first): only `variantId` and `quantity` are left, the details are `null`; then remove that line -> `200`.

**Concepts learned**
- Deleting a document vs editing it; `$pull`; `$set` vs `$inc`; idempotent requests; the order of checks as a decision; stale data; reporting vs correcting; codes vs messages; populate `transform`; `?.` and `??`; `undefined` vs `null` vs `NaN`; one shape for every line.

**To study next:** the MongoDB Manual page of `$pull` (first two examples). Then write `removeCartItem` again from an empty function and explain out loud why `variantId` is in it twice.

**Impact on other tasks**
- P4-T04 (coupons) does not depend on the cart: the same admin CRUD shape as the shipping zones, so a good one to write alone.
- P4-T05 reads the cart and refuses the quote when a line has an `issue`.
- P5-T01 checks everything again and clears the cart inside the order transaction.

## 2026-12-24 - P4-T04 Coupons (admin CRUD)

The learner said they did not know how to do this task at all, so this entry explains it from zero. What worked: one small edit, copy-paste requests for Postman, then the next edit. What did not: three ideas in one message, and "smaller than" without saying **what** is smaller. The learner wrote `getCoupon`, the first `updateCoupon` and the two type rules; at their request the mentor wrote the rest. Decisions: `docs/02-decisions.md`, "Coupons, admin side (P4-T04)".

**The whole task in three lines**
1. The admin creates a coupon: how much it takes off, from when to when, how many times.
2. The admin looks at the coupons: which work now, which are over.
3. The admin changes one, or stops it.

No customer uses a coupon yet. That is P4-T06 (the discount) and P5-T02 (counting the use).

**The two types**

| Code | Stored | Cart of 500 EGP | Cart of 3000 EGP |
|---|---|---|---|
| `SAVE10` | `percent`, `value: 10`, `maxDiscount: 20000` | 50 off | 10% is 300, the cap is 200, so **200** off |
| `MINUS50` | `fixed`, `value: 5000` | 50 off | 50 off |

- Money is in piasters, so 20000 is 200 EGP.
- **The same field means two things:** `value: 10` is 10% in one coupon and 10 piasters in the other. Almost every rule of this task comes from that sentence.

### Part 1: create

**The path of one request**

| Step | File | Its question |
|---|---|---|
| 1 | `coupon.admin.routes.js` | Are you logged in, and an admin? (`401`, `403`) |
| 2 | `coupon.validation.js` | Is the body correct? (`400`) |
| 3 | `coupon.controller.js` | None: it hands the data to the service and sends the answer |
| 4 | `coupon.service.js` | Save the coupon and who made it |
| 5 | the unique index in MongoDB | Is the code taken? (`409`) |

**Rules that depend on `type`**
- At a clinic, the receptionist first asks "child or adult?", then gives you the right form. `z.discriminatedUnion('type', [...])` is the receptionist: it reads `type`, then checks the body with that type's form only.
- `z.object` throws away a field it does not know, **silently**. So `maxDiscount` on a fixed coupon is refused on purpose (`z.never`): otherwise the admin gets `201` and believes there is a cap.

**The transaction in `createCoupon`**
- Two writes: the coupon, and the audit entry that says who made it. If the server dies between them, there is a coupon worth money and nobody knows who made it.
- A transaction is a deal: both are written, or neither. `session` is the number of the deal; a write without it is outside the deal and would stay even if the deal is cancelled.
- `Coupon.create([data], { session })`: Mongoose accepts options only when the first argument is an array. It answers with an array too, so `const [coupon] =` takes the first item.

**Who stops two coupons with one code?** Not Zod (it sees one request) and not an `if` in the service (two admins at the same moment would both hear "free"). Only the unique index, because the check and the save are one step there.

### Part 2: list, and "expired" is not stored

- Nobody writes "expired" on a milk carton on the day it goes bad. You read the date and compare it with today. The coupon is the same: two dates, compared with **now** on every request.
- A stored `isExpired` would need somebody to turn it on at midnight.

**The confusing part: which side is smaller?** The learner read `startsAt: { $lte: now }` as "now is smaller than the start" and concluded, correctly for that reading, that the rule was upside down. MongoDB starts with the **field**, so the question is about the field:

| Code | Read it as | Shop opens at 10, closes at 22 |
|---|---|---|
| `startsAt: { $lte: now }` | `startsAt <= now` | at 9: `10 <= 9` no, still closed. At 14: `10 <= 14` yes, opened |
| `expiresAt: { $gt: now }` | `expiresAt > now` | at 14: `22 > 14` yes, not closed yet. At 23: `22 > 23` no, closed |

- Both together: `startsAt <= now < expiresAt`. Now is between the opening and the closing.
- **When a comparison looks upside down, put numbers in place of the names and read it again.**
- `isActive` is the "closed today" sign the owner hangs on the door. `SAVE10` has `isActive: true` on 24 December, but it does not work before 1 January.
- `now` is read inside the function. At the top of the file it would be read once, when the server starts, and no coupon would ever expire.
- `find` and `countDocuments` get the same filter, or the page says "10 coupons" and shows 2.

### Part 3: edit and stop

**Why Zod is not enough here.** The admin edits `SAVE10`, wants 50 and types 500. The body is only `{ "value": 500 }`. Zod sees a number and does not know which coupon it is for: on `MINUS50` it is 5 EGP and fine, on `SAVE10` it is a 500% discount. Only the database knows the type. So: **look first, then change.**

| Checked by Zod (one value alone) | Checked by the service (needs the stored coupon) |
|---|---|
| a whole number above 0 | a percent is at most 100 |
| a real date | the end is after the start |
| `code`, `type`, `usedCount` not allowed | no cap on a fixed coupon |
| | locked after the first use; limit not below the uses |

**What `updateCoupon` does, in order**
1. `getCoupon`: the stored coupon, or `404`.
2. `pickRealChanges`: a form often sends every field back after one edit. Keep only what is really different.
3. `ensureChangesAllowed`: the right side of the table above.
4. Update. `null` means "remove this limit" (`buildMergePatchUpdate`).
5. `recordAudit`: only the changed fields, before and after.
6. All of it in one transaction.

**Why lock a used coupon?** 40 people used `SAVE10` at 10%. If it becomes 50%, their orders are safe (each keeps a copy), but the code now means two offers. A new offer gets a new code. Making it longer, giving it more uses or stopping it is always allowed.

**Three traps in the code**

| Trap | Why | What we do |
|---|---|---|
| `dateA !== dateB` is true for the same time | Two `Date` objects are two boxes with the same paper inside; `!==` compares the boxes | Compare `getTime()`, which is a number |
| `null < 40` is true | In this comparison JavaScript reads `null` as 0, so "remove the limit" would be refused | `changes.usageLimit &&` first |
| `{ ...coupon }` loses the fields | A Mongoose document is not a plain object | Read `coupon.type` directly, or use `toObject()` |

**Mistakes made, and what each one teaches**

| Mistake | What happened | Remember |
|---|---|---|
| `getCoupon` was written with the name `createCoupon` | The app did not start: "Identifier 'createCoupon' has already been declared" | After copying a function, change the name first. The error message had the answer in it |
| No `return` at the end of `updateCoupon` | The change is saved, but the answer has no coupon | The same mistake as in P4-T03. Before testing, ask: what does this function give back? |
| Update first, look later | `value: 500` was saved on `SAVE10` | A check after the save is too late |
| `new AppError('...', 400)` with the dots left in | The admin would read "..." | An error message must say what is wrong and what is allowed |

- Done well: the body of `getCoupon` was right on the first try, and so were both type conditions, written from a sentence in words.

**How it is built, file by file (`modules/coupons/`)**
1. `coupon.constants.js`: the two types, the two list filters, the code limits, the locked fields.
2. `coupon.model.js`: the fields, `unique` on `code`, `immutable` on `code` and `type`.
3. `coupon.validation.js`: the create schema (two forms), the update schema (every field optional), the list query.
4. `coupon.service.js`: `createCoupon`, `listCoupons`, `getCoupon`, `updateCoupon` and their small helpers.
5. `coupon.controller.js`, `coupon.admin.routes.js`: four endpoints behind one admin guard.
6. Outside the module: two audit actions, one line in `routes.js`, and `common/validators/isoDateTime.js`, moved out of the audit module because two modules use it now.

**Review (`/review-task`, 2026-12-24): "Ready" after the mentor's fixes**
- A PATCH could move `expiresAt` into the past, which the create refuses. Now refused in both.
- The dates were checked on every PATCH, even `{ isActive: false }`, so a coupon with broken dates could not be stopped. Now only when a date changes.
- The comment in `coupon.model.js` said the two-field rules live in Zod only. Corrected, with a note for scripts. Imports of the service put in the project's order.

**Verification**
- Mentor: ESLint and Prettier clean. All four endpoints called through the real app, Zod and Mongoose validation, with the collections replaced by arrays: 76 checks, all passing. **The mentor ran nothing against the real database**, so the unique index, the rollback and the write conflict were not seen working for real.
- Learner, in Postman: created both coupons; the list and the single coupon ("all fine", cases not listed); stopped and restarted a coupon, before the rules of part 3 were finished.
- Learner, not confirmed yet:
  - Atlas: the index on `coupons.code` is UNIQUE.
  - `value: 500` on `SAVE10` and `maxDiscount` on `MINUS50` -> `400`.
  - With `usedCount` set to 40 by hand in Atlas: `value: 20` -> `409`, `usageLimit: 30` -> `409`, `usageLimit: 150` -> `200`. Set it back to 0.
  - `GET /admin/audit-logs?action=coupon.changed`: only the edits that succeeded, with before and after.

**Concepts learned**
- Discriminated union; stripped vs refused fields; calculated vs stored state; reading a MongoDB condition from the field's side; partial update and why it needs the stored document; immutable, locked and open fields; `400` (the input is wrong) vs `409` (the input is fine, the current state does not allow it); comparing dates; `null` in comparisons.

**To study next:** the "Discriminated unions" part of the Zod docs and `immutable` in the Mongoose SchemaType page. Then close the code and say the six steps of `updateCoupon` out loud, with the reason for their order. After that, write `ensureChangesAllowed` again from an empty function.

**Impact on other tasks**
- P4-T05 (quote without a coupon) does not need this task. P4-T06 reads the coupon and calculates the discount.
- P5-T02 adds 1 to `usedCount` and must handle a coupon with no `usageLimit`. P5-T05 takes the 1 back.

## 2026-12-26 - P4-T05 Pricing service and checkout quote (no coupon)

The learner wrote the address step, the zone query, the first total and `discount` in the formula, one small step at a time. At their request the mentor wrote the validation, controller and routes, the shape of the answer and the two cart checks. Decisions: `docs/02-decisions.md`, "Checkout quote, no coupon (P4-T05)".

**The whole task in three lines**
1. Mona has a cart of 500 EGP and picks one of her saved addresses.
2. The server finds what delivery there costs (50) and answers: you will pay 550.
3. If something in the cart cannot be bought, it refuses and says which line.

A quote is an answer, not an order. Nothing is stored.

**How one id becomes a price**

| You have | You look in | You get |
|---|---|---|
| `addressId` | Mona's own `addresses` (already loaded with the user) | the address, with `governorate: 'cairo'` |
| `cairo` | the active zones | the zone whose `governorates` has `cairo` in it |
| the zone | itself | `fee: 5000` |

- **The governorate is the link** between an address and a zone: the same code is written in both. This is why it comes from a fixed list. If everybody typed it their own way, nothing would match.
- Mona never sees or sends the name of the zone; it is a name for the admin.

**Questions the learner asked**

| Question | Answer |
|---|---|
| Does the address come in the body? | Only its id. The form was filled earlier, when she saved the address (P2-T09). Here she only picks one |
| How do I search inside an array? | Like any other field: `{ tags: 'red' }` means "the array has `red` in it". `{ tags: ['red'] }` means "the array is exactly `['red']`", which is usually a mistake |
| Where does the discount come from? | Nowhere yet: it is a `0` we write. It holds the place for the coupon, so P4-T06 changes one line and the answer keeps its shape |
| Did we not already handle bad lines in the last task? | Half of it. `GET /cart` **reports** the problem (she is looking). The quote **refuses** because of it (she is paying) |

**Why refuse a bad line, when `getCart` already leaves it out of the subtotal?** A cart with shoes for 500 and a sold-out bag for 300 would give a quote of 550. It looks right, there is no error, and Mona believes she is buying both. A wrong answer that looks right is worse than an error, because nobody goes looking for it.

**Mistakes made, and what each one teaches**

| Mistake | What happened | Remember |
|---|---|---|
| `return total` only | The client gets `"quote": 55000` and cannot show where it came from | Write the JSON you want first, then the function |
| `new AppError('', 409)` | The customer is refused and not told why | An error message is written for the person who reads it |
| "I wrote the empty cart check", but it was not in the file | It would have been reviewed and committed without it | Before you say "done", look at the file on disk (`git diff`) |

- Done well: both conditions of the zone query right on the first try (`governorates` and `isActive`), `await` only where it is needed, and the steps in the right order.
- The learner's own choice, kept because it is simpler than the mentor's plan: the zone function throws the `409` itself instead of returning `null`.

**How it is built, file by file**
1. `checkout/checkout.validation.js`: the body, `addressId` only.
2. `checkout/pricing.service.js`: `priceCart`, the only calculation. First it loads (address, zone, cart), then it refuses, then it adds up.
3. `checkout/checkout.controller.js`, `checkout.routes.js`: `POST /quote` behind the customer guard.
4. `shipping/shippingZone.service.js`: `findShippingZoneOrThrow`. `users/address.service.js`: `findAddressOrThrow` is exported now.

**Review (`/review-task`, 2026-12-26): "Ready"**
- No bug found.
- Mentor polish: `findShippingZoneByGovernorate` renamed to `findShippingZoneOrThrow` (the name says that it throws, like `findAddressOrThrow`); comments on both service functions; the comments about `details` in `AppError` and `sendError` no longer say "validation only".

**Verification**
- Mentor: ESLint and Prettier clean. The endpoint called over HTTP through the real app, with the database reads replaced by fake data: 18 checks, all passing. **The mentor ran nothing against the real database.**
- Learner, in Postman: part 1 "all fine" (cases not listed).
- Learner, not confirmed yet (part 2):
  - `DELETE /cart`, then the quote -> `409`.
  - Stock lowered below the quantity, and a second variant hidden -> `409` with both in `details`.
  - Those lines removed -> `200`.

**Concepts learned**
- One source of truth for a calculation; loading data vs calculating; a service that does not know `req`; querying an array; a code as a link between two collections; reporting vs refusing; `400` vs `409`; ownership by searching only inside the user's own data.

**To study next:** the MongoDB Manual page "Query an Array". Then write `priceCart` again from an empty function, in three blocks: load, refuse, add up.

**Impact on other tasks**
- P4-T06 changes `discount` in `priceCart`.
- P5-T01 calls `priceCart` again when the order is placed, because a price may change after the quote.

## 2026-12-26 - P4-T06 Coupon application in the quote

The learner said they did not know how to do this task at all. They agreed to the six decisions, asked for each function in turn, and asked good questions about the result; the mentor wrote the code. So this entry explains everything from zero. Decisions: `docs/02-decisions.md`, "Coupon in the quote (P4-T06)".

**The whole task in three lines**
1. Mona types `SAVE10` on the payment page.
2. The server finds the coupon and asks: can it be used now, on this cart?
3. If yes, it works out the discount and answers with the new total. If no, it says why.

| | No coupon | `SAVE10` (10%) |
|---|---|---|
| subtotal | 50000 | 50000 |
| discount | 0 | 5000 |
| shipping | 5000 | 5000 |
| **total** | **55000** | **50000** |

The shipping is never discounted. Nothing is stored and no use is counted: a quote is only a question.

**Three functions, three questions**

| Function | Its question | Its answer |
|---|---|---|
| `findCouponByCodeOrThrow(code)` | Does this coupon exist? | the coupon, or `404` |
| `ensureCouponUsable(coupon, subtotal)` | Can it be used now, on this cart? | nothing if yes, `409` with the reason if no |
| `calculateDiscount(coupon, subtotal)` | How much do we take off? | a number |

Think of a cinema: is this a real ticket, is it for tonight, which seat is it? Each question makes sense only after the one before it.

### The calculation, step by step

`SAVE10` with a cap of 3000, on a subtotal of 50000:
1. Is there a coupon? Yes. (No -> 0, finished.)
2. `percent`: 50000 x 10 / 100 = 5000, rounded to a whole piaster.
3. The cap: the smaller of 5000 and 3000 = **3000**.
4. Never more than the products: the smaller of 3000 and 50000 = 3000.
5. In `priceCart`: 50000 - 3000 + 5000 = 52000.

A `fixed` coupon skips steps 2 and 3: its `value` is already the discount.

**Without step 4:** a fixed coupon of 80000 on 50000 gives 50000 - 80000 + 5000 = **-25000**. The store would owe Mona money.

### The five reasons to refuse

Example: today is the 26th, the subtotal is 50000.

| Question | Refused when | Example |
|---|---|---|
| Did the admin stop it? | `isActive` is false | |
| Has it started? | `now < startsAt` | starts on the 28th |
| Is it over? | `now >= expiresAt` | ended on the 25th |
| Any uses left? | `usedCount >= usageLimit` | 100 of 100 |
| Is the cart big enough? | `subtotal < minSubtotal` | the minimum is 60000 |

- **Always test the edge itself.** 100 uses of 100 is finished, so the sign is `>=`. A subtotal exactly on the minimum is accepted, so the sign is `<`. With a wrong sign everything works, except at that one value.

**Questions the learner asked**

| Question | Answer |
|---|---|
| A 100% coupon should give 0. Why does `calculateDiscount` return the price of the products? | It returns **what we take off**, not what she pays. Taking off 50000 of 50000 leaves 0. If it returned 0, there would be no discount at all |
| What is `Infinity`? | A JavaScript value bigger than every number. "No cap" becomes "a cap that is never reached", so the smaller of 5000 and `Infinity` is 5000. `Math.min(5000, undefined)` would be `NaN` |
| `coupon` is already `null` without a code. Why `if (!coupon) return 0` too? | The code does not stop at `null`; it goes on and calls `calculateDiscount(null, 50000)`. `null.value` is a `TypeError`, so everybody without a coupon would get a `500`. The line turns "no coupon" into a number |
| What does `coupon && { ... }` show without a coupon? | `null`. `&&` looks at its left side first; if that is `null`, it gives it back and never reads the right side |
| Two customers want the last use at the same moment. Who gets it? | See below |

**The last use of a coupon (built in P5-T02)**
- The problem: 99 uses of 100. Mona's request reads 99, Sara's reads 99, both add 1, and there are 101. The question and the change were two steps, and somebody came in between them. This is a **race condition**.
- The answer: make them one step. "Add 1 to `usedCount`, only if it is still below `usageLimit`." MongoDB changes one document at a time and makes sure the condition still holds. Mona's update makes it 100. Sara's finds nothing to change, and that is how we know to refuse her.
- The quote still asks the question, so Mona hears "it is finished" early. But a quote reserves nothing.

**Traps in the code**

| Trap | Why | What we do |
|---|---|---|
| `100 * 0.29` is `28.999999999999996` | Computers store most fractions approximately | Multiply whole numbers first, divide by 100 last, then round |
| An absent `maxDiscount` | `Math.min` with `undefined` is `NaN`, and the total becomes `NaN` | `?? Infinity` |
| `save10` against `SAVE10` | MongoDB compares text exactly | `uppercase` in the model; Mongoose applies it to the query too |
| "Minimum 60000" in a message | Mona would read 60 thousand pounds | Divide by 100, in the message only |

**How it is built, file by file**
1. `checkout/checkout.validation.js`: `couponCode`, optional; an empty box means no coupon.
2. `coupons/coupon.service.js`: `findCouponByCodeOrThrow`, `ensureCouponUsable`.
3. `checkout/pricing.service.js`: `calculateDiscount`, and `priceCart` calls all three.
4. The controller and the route did not change: `priceCart` already received the whole body. This is what "the controller only passes data" gives you.

**Review (`/review-task`, 2026-12-26): "Ready"**
- No bug found. The mentor reviewed code the mentor wrote, so the learner's own Postman checks matter more than usual here.
- Polish: one comment in `buildStatusFilter` still spoke of the quote as future work.

**Verification**
- Mentor: ESLint and Prettier clean. The endpoint called over HTTP through the real app, with the database reads replaced by fake data: 27 checks, all passing. **The mentor ran nothing against the real database.**
- Learner, not confirmed yet, in Postman (cart 50000, shipping 5000):
  - `SAVE10` and `save10` -> discount 5000, total 50000. No code -> total 55000, `coupon: null`.
  - Cap 3000 -> total 52000. Fixed 80000 -> total 5000. Subtotal 33333 -> discount 3333.
  - Unknown code -> `404`.
  - Stopped, not started, expired (create it to end in two minutes, then wait), limit reached (set `usedCount` by hand in Atlas), minimum not reached -> `409`, five different messages.

**Concepts learned**
- Finding vs checking vs calculating; guarding a total; rounding money; edges of a comparison; `??`, `&&` and `Infinity`; race condition and atomic conditional update (the idea; the code comes in P5-T02).

**To study next:** the MongoDB Manual page "Atomicity and Transactions". Then empty `calculateDiscount` and write it again from the five steps above. After that do the same with `ensureCouponUsable`, one `if` at a time.

**Impact on other tasks**
- P5-T01 calls `priceCart` with the same code, and also needs the id of the coupon.
- P5-T02 counts the use, with the conditional update described above.
