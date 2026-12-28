# Learning log: Phase 5 (Orders and stock)

One entry per task that reached "Ready" in `/review-task`: date, task ID, the most important feedback, concepts learned. Phase 4 is in `phase-4-cart-and-pricing.md`.

<!-- entries are appended below -->

## 2026-12-27 - P5-T01 Order model and place order (snapshots, no stock yet)

The learner asked to keep the services for themselves. They added `productId` and `couponId`, cleared the cart, and wrote the first steps of `placeOrder` and the `expectedTotal` condition; at their request the mentor wrote the rest. Decisions: `docs/02-decisions.md`, "Order model and place order (P5-T01)".

**The whole task in one story**
- Mona pays 250 for a shoe. A week later the price is 300, the coupon is stopped, and she deleted the address. Her old order must still say 250, the discount, and the old address.
- An order is a **printed receipt**. The price on the shelf changes; the paper in your hand does not. So the order keeps **copies** (snapshots), not links.

| | Cart | Order |
|---|---|---|
| What it is | an intention to buy | a sale that happened |
| Stores the price? | no, reads it every time | yes, a copy |
| After a price change | shows the new price | shows the old one |

**What `placeOrder` does, step by step**
1. Finds the address inside the user (to copy it).
2. `priceCart`: the whole calculation, and every refusal.
3. Is the total the one she saw? If not, stop here.
4. Makes a number.
5. Saves the order.
6. Clears the cart.

**`expectedTotal` is an alarm bell**

| Time | What happens |
|---|---|
| 5:00 | Mona sees 500 |
| 5:03 | The admin raises the price; the real total is 590 |
| 5:05 | She presses "confirm", with 500 still on the screen |

- Without it, the courier asks for 590 at the door. With it, the server refuses and sends 590, and she decides.
- It is compared, never used as the price. Sending 100 to pay less only gets a refusal.

**Questions the learner asked (two of them changed the design)**

| Question | Answer |
|---|---|
| How can `expectedTotal` be optional, if we must never charge a new price silently? | It should not be. The task said optional; it is required now |
| Isn't this order number function overdone? There must be a shorter way | Yes. About 40 lines became three steps, with `randomBytes`, already used for the reset token |
| Can a library make it unique? | No. Random only makes a repeat rare. The unique index is what makes it impossible |
| Why not tell the customer what changed? I will not compare every price myself | Right for the screen. The server does not know what she saw; the page does. It gets a new quote and compares |
| Three orders of the same cart are in the database. Because the cart is not cleared yet? | Yes: three requests, one full cart |
| Why did `usedCount` not go up? | Nobody wrote it yet. It belongs to P5-T02, together with the stock: all of it happens, or none |

**Mistakes made, and what each one teaches**

| Mistake | What would happen | Remember |
|---|---|---|
| `product._id` for a product that may be deleted | `TypeError`, and one deleted product breaks the **whole cart** with a `500` | Look at the line next to yours: `title` already used `?.` and `?? null` |
| `createOrderNumber` called without an import | `500` on every order | ESLint says it at once (`no-undef`); run it before Postman |
| `new AppError('', 409)` (the second time, after P4-T05) | The customer is refused and not told why | Write the message first, then the condition |

- Done well: the order of the steps in `placeOrder`, clearing the cart after the save, and the condition in the right place on the first try.

**New syntax: spread**
- `{ orderNumber: 'ORD-1', ...quote }` opens `quote` and puts its fields here. It fits because the names in the quote and in the model are the same.
- Extra keys (`issue`, `label`) are not in the schema, so Mongoose drops them (`strict`, on by default).

**Two traps in the model**
- `immutable` on an array only stops replacing the array. The fields inside need it too.
- A plain object inside a schema always exists for Mongoose. With a required `code` inside, every order **without** a coupon would be refused. A sub-schema may be absent.

**How it is built, file by file**
1. `orders/order.constants.js`: statuses, payment statuses, `cod`.
2. `orders/order.model.js`: the receipt (immutable) and the journey (changes later).
3. `orders/order.validation.js`: the four things the customer chooses.
4. `orders/orderNumber.service.js`, `orders/order.service.js`.
5. `orders/order.controller.js`, `order.routes.js`, one line in `routes.js`.
6. `productId` in `cart.service.js`, `couponId` in `pricing.service.js`.

**Review (`/review-task`, 2026-12-27): "Ready"**
- No bug found. The mentor reviewed code that is mostly the mentor's, so the learner's own Postman checks matter more than usual.
- Polish: a comment on `placeOrder`; three comments that still spoke of the order as future work.

**Verification**
- Mentor: ESLint and Prettier clean. The endpoint called over HTTP through the real app, with the database replaced by fake data: 24 checks, all passing. **The mentor ran nothing against the real database.**
- Learner, in Postman: an order is saved, and a second one gives `409` because the cart is empty.
- Learner, not confirmed yet:
  - Without `expectedTotal` -> `400`. With 100 -> `409` and the real total in `details`.
  - Change a price, send the old total -> `409`, and the cart is still full. Send the new one -> `201`.
  - Change a price after an order -> the order in Atlas keeps the old one.
  - `card` -> `400`. Another user's address -> `404`. No token -> `401`. Staff -> `403`.
  - Atlas: `orders` has a unique index on `orderNumber`.

**Concepts learned**
- Snapshot vs reference; `immutable`; sub-schema vs nested object; unique by an index, not by luck; comparing a client's value without trusting it; the order of two writes when one may fail; spread.

**To study next:** MongoDB transactions (the Mongoose page "Transactions"), for P5-T02. Then empty `placeOrder` and write it again from the six steps above.

**Impact on other tasks**
- P5-T02 puts all of this in one transaction and adds the stock and the coupon use.
- Delete the test orders from Atlas before P5-T02: they took no stock, so cancelling one later would add units that never left.

## 2026-12-27 - P5-T02 Transactional order creation with atomic stock and coupon usage

The learner asked the mentor to write the whole task, then asked about the code piece by piece. Decisions: `docs/02-decisions.md`, "Transactional order creation (P5-T02)".

**The whole task in one story**
- One shoe is left. Mona and Sara press "confirm" at the same moment. Before this task both got an order.
- Mona wants a shoe and a bag. The shoe is taken, then the bag turns out to be sold out. The shoe must go back.
- A bank transfer works the same way: money leaves one account **and** enters the other, or neither. That is a **transaction**.

**What `placeOrder` does now**
1. Finds the address (in memory).
2. Opens the transaction. Everything below is inside it.
3. `priceCart`, then compares with `expectedTotal`.
4. Saves the order.
5. For every line: takes the stock, writes one entry in the audit log.
6. Counts the coupon use, if there is one.
7. Clears the cart.
8. No error -> all of it is saved. Any error -> none of it.

**Three ideas**

| Idea | In one sentence |
|---|---|
| `session` | The transaction's number. A query without it runs outside, even if it is written inside, and nothing warns you |
| The condition in the filter | "Take 1 **if** at least 1 is left" is one step for MongoDB, so two people cannot both get the last one |
| Reading the cart inside | On a double click, the second request conflicts on the cart, runs again, and finds it empty |

**Questions the learner asked**

| Question | Answer |
|---|---|
| What does the `$or` in the coupon mean? | Usable if there is no limit (`usageLimit: null` also matches a missing field), **or** `usedCount` is below it. `$expr` compares two fields of one document |
| Why do the other functions take `session`? Is it not enough in `placeOrder`? | The queries are inside those functions. MongoDB knows a query belongs to the transaction only from the session sent with that query |
| Why `{ session }` with braces? Is it an object already? | It is an object, and the braces are a box around it. Sending makes the box, the parameter opens it, and the query's box is the Mongoose options |
| Why `null` in `findOne({ userId }, null, { session })`? | Arguments are known by place: filter, projection, options. `null` keeps the second place empty |
| Why `(session)` without braces in `transaction(async (session) => ...)`? | Mongoose calls that function, as `fn(session)`. Receive in the same shape as it is sent |

**Traps**
- A filter that matches nothing is not an error. Without our `throw`, the order would be saved without its stock.
- No `Promise.all` and no `catch` inside a transaction.
- The callback can run more than once, so no email inside.
- `{ session } = {}`: without `= {}`, `getCart(userId)` would crash with a `TypeError`.

**How it is built, file by file**
1. `audit/auditLog.constants.js`: `order_placed`; `MANUAL_STOCK_REASONS` for what staff may send.
2. `catalog/stockAdjustment.service.js`: `takeOrderedStock`, and `recordStockChange`, shared with the manual adjustment.
3. `coupons/coupon.service.js`: `countCouponUse`.
4. `cart.service.js`, `shippingZone.service.js`, `coupon.service.js`, `pricing.service.js`: an optional `session`.
5. `orders/order.service.js`: all of it together.

**Review (`/review-task`, 2026-12-27): "Ready"**
- The mentor reviewed the mentor's own code, so the learner's Postman checks matter more than usual.
- Fixed: when the stock filter itself refused, the answer said `availableQuantity: null`, and the web page shows that as "Out of stock" even when one is left. It is the real number now. Lesson: a value the client reads is a contract; check who reads it before sending "unknown".
- Polish: `countCouponUse` returned a coupon nobody used.

**Verification**
- Mentor: ESLint and Prettier clean. 23 checks over HTTP through the real app, all passing, with the database replaced by fake data. The rollback and the conflict were simulated. **The mentor ran nothing against the real database.**
- Learner, not confirmed yet (table in `docs/current-task.md`):
  - Delete the old test orders from Atlas.
  - Order 1 of variant A -> only A goes down by 1, with an `order_placed` entry in the audit log.
  - A has enough, B does not -> `409`, A **unchanged**, cart still full.
  - Stock 1, quantity 2 -> `409`, stock still 1.
  - With a coupon -> `usedCount` + 1. A used-up coupon -> `409`.
  - Stock adjustment with `order_placed` -> `400`.
  - No token -> `401`. Staff -> `403`. Another user's address -> `404`.

**Concepts learned**
- Transaction, commit, abort; session; atomic conditional update; write conflict and automatic retry; `$or`, `$expr`; destructuring with a default; positional arguments vs an options object.

**To study next:** "atomicity vs isolation" (MongoDB Manual, "Transactions"). Then answer without looking: if the `throw` after `takeOrderedStock` is removed, what is saved when B is sold out?

**Impact on other tasks**
- P5-T03 proves the race on the real database.
- P5-T04: after a lost connection the order may exist although the customer saw no answer; the orders list is where they find out.
- P5-T05 gives the stock and the coupon use back; it adds `order_cancelled` and can reuse `recordStockChange`.

## 2026-12-29 - P5-T03 Concurrency verification script

The learner said they did not know how to do this task at all, so the mentor wrote the script and explained it. The learner ran it on the real API and Atlas. Decisions: `docs/02-decisions.md`, "Concurrency verification script (P5-T03)".

**The whole task in one story**
- One shoe is left, and 5 customers press "confirm" in the same second. P5-T02 put a guard on the stock, but nobody had ever seen it work.
- So we hire 5 **actors**, let them all rush at the shoe, and watch the guard.
- The script is the director. It is not part of the shop: it adds nothing to the API. It stands outside, like Postman, and **proves** that the earlier code works.

**Why not Postman?**
- By the time you press Send again, the first request has finished. The second one finds 0 and is refused, and even code with **no guard** would do that.
- The danger exists only when two requests read "1 left" before either of them writes. That is a **race condition**.

**What the script does**

| # | Step | Why |
|---|---|---|
| 1 | Logs in the admin and 5 customers | Everything goes through the API, as in real life |
| 2 | Sets the stock to 1 | With 13 units all five would buy, and nothing would be tested |
| 3 | Each customer clears the cart, adds one unit, asks for a quote | All five can: a cart reserves nothing. The order needs `expectedTotal` |
| 4 | Sends the 5 orders together | The race itself |
| 5 | Counts: 1 created, 4 refused **because of the stock**, stock 0 | The verdict |
| 6 | Again with a one-use coupon and a stock of 10 | Now the stock is enough for all, so only the coupon can refuse |

**How the stock of the first variant moved**

| Moment | Change | Stock |
|---|---|---|
| Before | | 13 |
| Prepare scenario A | -12 | 1 |
| One order wins | -1 | 0 |
| Prepare scenario B | +10 | 10 |
| One order wins | -1 | **9** |

- So a passing run always ends at 9. If all five had passed with the coupon, it would be 5.
- The same journey is in the audit log: the stock ledger from P3-T05 explains every number.

**Four ideas**

| Idea | In one sentence |
|---|---|
| Sending together | Call five restaurants one after the other, **then** wait for all the food. `map` makes the calls, `Promise.all` waits. An `await` inside a loop waits for each meal before the next call, and there is no race |
| Prepare first, race after | If each customer also logged in and filled a cart during the race, they would reach the order at different times |
| `fetch` does not throw on a `409` | Its job is to deliver the answer, and "no" is an answer. It throws only when no answer comes. So the status must be checked by hand |
| "4 failed" is not proof | They could fail because the total changed, which is a `409` too. A test must check that it failed **for the reason it is testing** |

**Questions the learner asked**

| Question | Answer |
|---|---|
| What are you doing exactly? Explain the flow without code | The story above. The script tests the shop from outside |
| Isn't the stock in the variant? Why do I write a product id? | Right, it is. The product id is only the door: the staff product page returns all its variants with their stock, and the script takes the first one |
| Where did the 9 come from? My stocks are 13, 5, 0, 2, 7 | It was the number **after** the run: 10 minus one sale. The other four variants are not touched |
| Why did 13 become 9? | The script does not continue from your number. It sets the number each test needs |

**Traps**
- Each run logs in 6 times, and the login limit was 10 in 15 minutes: the second run would get `429`. The limit is higher in the local `.env` only, never in the code.
- Adding to a cart increases what is there. Whoever lost the last race still has the shoe, so the cart is cleared first.
- The stock must be set before the carts: an item with 0 cannot be added.
- A stock change of 0 is a `400`, so nothing is sent when the stock is already right.
- A used coupon stays used, so every run makes a new one.
- The first version printed nothing while it worked, and it looked stuck. A slow script should say what it is doing.

**How it is built, file by file**
1. `scripts/check-race.js`: read it from the bottom, starting at `checkRaces`.
   - `sendRequest` returns any answer (the race); `callApi` throws on a refusal (the setup).
   - `prepareCustomer`, `setStock`, `prepareOrder`: steps 1 to 3.
   - `race`: step 4. `reportChecks`: step 5.
2. `config/index.js`: `getRaceCheckConfig()`, outside the server's schema like the seed.
3. `package.json` (`check:race`), `.env.example` (`RACE_*`).

**Review (`/review-task`, 2026-12-29): "Ready"**
- No bug found. The mentor reviewed the mentor's own code, so the run on Atlas is the evidence that counts.
- Improved: the script prints the SKU it sells and its stock before it starts, because the 9 was a surprise.

**Verification**
- Learner, on the real API and Atlas: every check `PASS`, first variant at 9.
- Mentor: ESLint and Prettier clean. The script tested on a fake API: it passes with the guard, and fails without it, on a wrong reason, and on a `500`. A test that cannot fail proves nothing.
- Not done yet (steps in the task file and in `docs/02-decisions.md`): take the guard out, write down what you expect, run it, then put it back.

**Concepts learned**
- Race condition; concurrent vs one after the other; `Promise.all`; `fetch` and HTTP statuses; testing from outside; checking the reason, not only the result; exit code (`0` = fine, `1` = failed).

**To study next:** `Promise.all` vs `Promise.allSettled` (MDN). Then answer without looking: if the five orders were sent with `await` in a loop, what would the script print, and what would it prove?

**Impact on other tasks**
- P5-T05 gives the stock back when an order is cancelled. Two cancellations of one order at the same moment are the same kind of race.
- Run `npm run check:race` again after any change to `placeOrder`, the stock or the coupons.

## 2026-12-29 - P5-T04 Customer order history

The learner wrote `listMyOrders`; the mentor wrote the rest at their request and explained it. Decisions: `docs/02-decisions.md`, "Customer order history (P5-T04)".

**The whole task in one story**
- Mona ordered yesterday. The order is in the database, but once she closed the page she had no way to see it again.
- So she gets a list of her orders, and a page for each one. The rule above all others: **Mona sees Mona's orders only.**

**How `listMyOrders` got there (the learner's own fixes)**

| First version | What would happen | Fix |
|---|---|---|
| No `userId` in the filter | Mona sees everybody's orders | Added before the review answered, in `find` **and** in `countDocuments` |
| `await` inside `Promise.all([...])`, none outside | `Promise.all` returns a promise, and a promise cannot be unpacked with `[orders, total]`: `TypeError`, so `500` every time | One `await` outside; the two queries now really run together |
| `{ userId, status }` when no status was sent | `status: undefined` reaches MongoDB as `null`: an empty list and no error | `status` joins the filter only when it was sent |
| No sort, then `1` | Random order, then oldest first | `-1` = from the newest down; `_id` decides between equal dates |

**Three ideas**

| Idea | In one sentence |
|---|---|
| Ownership in the query | Ask for "order 5 **of Mona**", instead of taking order 5 and then checking whose it is. A forgotten `if` would show it to the wrong person; here there is nothing to forget |
| List and detail are different | The list is a row to recognise an order; the detail is the whole receipt. Sending the receipt for every row is waste |
| Send what the customer needs, not what is stored | The stored order holds ids of our staff. Naming the fields to send is safer than removing the secret ones: a new secret field stays hidden by itself |

**Question the learner asked**

| Question | Answer |
|---|---|
| What is the problem your suggestions solve? | Seen on the JSON of one order: the id of the employee who accepted it reached Mona; `pending` meant two things (waiting for us, not paid yet); and `POST /orders` and the detail would return two shapes of one order |

**Traps**
- A field that is not in the schema (`statusLabel`), set on a Mongoose document, disappears from the JSON without an error. Build a new plain object.
- "Not yours" and "does not exist" must give the same `404`, or the answer says that the id is real.
- No orders is `200` with `[]`, not a `404`: "you have none" is a normal answer.

**How it is built, file by file**
1. `order.constants.js`: `ORDER_STATUS_LABELS`, `PAYMENT_STATUS_LABELS`.
2. `order.model.js`: the index `{ userId, createdAt: -1, _id: -1 }`, the same as the filter and the sort.
3. `order.validation.js`: `listMyOrdersQuerySchema`.
4. `order.service.js`: `listMyOrders` with `toOrderSummary`; `getMyOrder` with `toCustomerOrder`, which `placeOrder` uses too.
5. `order.controller.js`, `order.me.routes.js` (new), and the mount in `routes.js`.

**Review (2026-12-29): "Ready"**
- No bug found. The mentor reviewed mostly the mentor's own code, so the Postman checks below matter.
- Improved: `order-state-machine.md` now names the two label maps, and the folder tree the new functions.

**Verification**
- Learner, in Postman: the list ("all fine", no cases listed).
- Mentor: ESLint and Prettier clean; both endpoints over HTTP and the result of `placeOrder`, on in-memory data only, **not** on Atlas.
- Learner still to confirm: customer B opening A's order -> `404`; the old price after a product's price changes; a new order returns the same shape as the detail; the new index in Atlas; `npm run check:race` again, because the last line of `placeOrder` changed.

**Concepts learned**
- Ownership in the query; summary and detail; `Promise.all` with one `await`; `map`; a compound index that matches the sort; one label map for the whole API.

**To study next:** "ownership in queries vs checking after loading". Then write `getMyOrder` again without looking.

**Impact on other tasks**
- P5-T05: find the order by `_id` and `userId` together again, and return it through `toCustomerOrder`.
- P6-T01: staff get their own shape, with the same labels.
- P6-T03: add `paidAt` to `toCustomerOrder`; `paymentConfirmedBy` stays out.

## 2026-12-29 - P5-T05 Customer cancellation

The learner wrote the delete guard (part 3) in small steps; the mentor wrote parts 1 and 2 at their request and explained them. Decisions: `docs/02-decisions.md`, "Customer cancellation (P5-T05)".

**The whole task in one story**
- Mona ordered two shoes with a coupon. The stock went from 10 to 8, and the coupon from 5 uses to 6. An hour later she changed her mind.
- Cancelling is not only the word `cancelled`. It must **give back** what the order took: stock 10, coupon 5.
- And it must give it back **once**, even if she presses the button twice.

| | When the order is placed | When it is cancelled |
|---|---|---|
| Stock | `takeOrderedStock`: 10 to 8 | `returnOrderedStock`: 8 to 10 |
| Coupon | `countCouponUse`: 5 to 6 | `releaseCouponUse`: 6 to 5 |

**What `cancelOrder` does, step by step**
1. "This order, **if** it is Mona's and **if** it is still `pending` or `accepted`: make it `cancelled`." One step in the database. This is the doorman.
2. Nothing matched? `throw`, and nothing below runs.
3. Gives the stock back, line by line, then the coupon use.
4. Writes two audit entries: the order's status and the payment's status.
5. Reads the order again, for the answer.

**Why the last unit needs a guard on delete**
- One shoe is left and Mona buys it: stock 0, order `pending`. A staff member sees 0 and deletes the product. Mona cancels, and the shoe has nowhere to go back to.
- 0 does not always mean "sold for good". So before deleting we ask: is it in an order that can still be cancelled?

**Questions the learner asked**

| Question | Answer |
|---|---|
| What is the last `findById` in `cancelOrder` for? It is already cancelled, and the log is written | Right, it has nothing to do with either. `oldOrder` is a photo taken **before** the change, and it still says `pending`. Mona's page needs the new one, so we take a second photo |
| What does `exists` return? | `{ _id }` if it found one, `null` if not. Not `true` / `false` |
| Why only the `_id`? We gave it the conditions of an order | The conditions say **what to look for**; the function says **what to bring back**. `find` brings all of them, `findOne` one, `countDocuments` a number, `exists` only "yes, this one" |

**Mistakes in the first `hasCancellableOrder`, and what each one teaches**

| Mistake | What would happen | Remember |
|---|---|---|
| No `return` | The answer is always `undefined`, so every delete passes | A function with `{ }` gives back nothing unless you write `return` |
| `find` for a yes or no question | `[]` is **truthy** in JavaScript, so every delete is refused, even without orders | "Is there one?" is `exists` |
| `'items.$.variantId'` in a filter | The path is wrong. `$` marks the matched line in an **update** | To search: `'items.variantId'`, "in any line" |
| `$in: { variantIds }` | `CastError`: this is an object with an array inside | `$in` takes the array itself |
| `{ session }` as the second argument of `find` | Mongoose takes it as a list of fields; the read runs outside the transaction, **with no error** | `.session(session)` after the call |

- Done well: the two conditions in one filter, sending only the ids, and in `deleteProduct` the right place, `await` and `throw` on the first try.

**Two traps**
- An update that matches nothing is not an error. It returns `null` quietly, so we must throw.
- `min: 0` in the schema does not protect a number changed with `$inc`. The condition must be in the filter.

**How it is built, file by file**
1. `auditLog.constants.js`: `order_cancelled`, two order actions, the `Order` type.
2. `stockAdjustment.service.js`: `returnOrderedStock`. `coupon.service.js`: `releaseCouponUse`.
3. `order.constants.js`: who may cancel from where. `order.validation.js`: `cancelMyOrderSchema`.
4. `order.service.js`: `cancelOrder` (shared), `cancelMyOrder` (the customer's rules), `explainRefusedCancel` (`404` or `409`), `hasCancellableOrder`.
5. `order.controller.js`, `order.me.routes.js`.
6. `product.service.js`: the new check in `deleteProduct`.

**Review (`/review-task`, 2026-12-29): "Ready"**
- No bug found. Parts 1 and 2 are the mentor's own code, so the Postman checks matter more than usual.
- Fixed: a comment said that without the `throw` the stock would come back twice. It would not: the next line would fail on `null`, and Mona would get a `500` instead of the reason.

**Verification**
- Learner, in Postman: parts 1 and 2 ("all fine", no cases listed).
- Mentor: ESLint and Prettier clean; 39 cases over HTTP on in-memory data only, **not** on Atlas.
- Learner still to confirm: the delete guard (`pending` and `packing` -> `409`, after the cancel -> `409` for the stock, `shipped` -> deleted).

**Concepts learned**
- Conditional update on a status; idempotency (the second cancel changes nothing); a shared service with the rules passed in; truthy and falsy; filter or function: what to look for, what to bring back.

**To study next:** "Query an Array of Embedded Documents" (MongoDB Manual). Then write `releaseCouponUse` again without looking.

**Impact on other tasks**
- P6-T04: staff cancel through the same `cancelOrder`, from `packing` too, with a required reason.
- P6-T02: every status change uses the same "change it **if** it is still X".
- P7-T01: the email goes out after the transaction, not inside it.
