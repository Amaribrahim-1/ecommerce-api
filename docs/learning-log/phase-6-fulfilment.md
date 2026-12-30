# Learning log: Phase 6 (Fulfilment and admin operations)

One entry per task that reached "Ready" in `/review-task`: date, task ID, the most important feedback, concepts learned. Phase 5 is in `phase-5-orders-and-stock.md`.

<!-- entries are appended below -->

## 2026-12-29 - P6-T01 Admin order queue

The learner accepted the four decisions of part 1, then asked the mentor to write the whole task and explain it. Decisions: `docs/02-decisions.md`, "Admin order queue (P6-T01)".

**The whole task in one story**
- Karim works on the orders. 40 came in during the night, and he had no place to see them.
- He asks three questions, and each one is a part of the task:

| Karim asks | The answer |
|---|---|
| Where do I start? | `GET /admin/orders?status=pending`, the one waiting longest first |
| Mona is on the phone. Where is her order? | The same list with `orderNumber` or `email` |
| What can I do with this one? | `GET /admin/orders/:id`, with `allowedActions` |

**What is different from the customer's list**
- No `userId` in the filter, so everybody's orders come back. The **role** is the only protection.
- Thousands of orders instead of five, so the index really matters.

**Questions the learner asked**

| Question | Answer |
|---|---|
| What is `ORDER_NUMBER_LENGTH` for? | An order number always has 21 characters. A longer search can never match, so it is refused without asking the database. It has a name because `.max(21)` alone makes the reader ask "why 21?" |
| Why refuse `email` and `customerId` together? | Both answer "whose orders?" and write the same `filter.userId`. Mona's email with Ali's id would show Mona's orders and ignore Ali without a word. `!email \|\| !customerId` reads "at least one of them is missing" |
| What is `getAllowedActions` for? | The page must know which buttons to show. Three questions: is there a next step? is there cash to confirm? can it still be cancelled? Each yes adds one action. It only tells; it changes nothing |

Example: an `accepted` order gives `["packing", "cancelled"]`: the first from question 1, the second from question 3.

**Three ideas**

| Idea | In one sentence |
|---|---|
| The order of the fields in an index | First what you ask for exactly (`status`), then what you sort by (`createdAt`, `_id`) |
| Turn both sort keys | An index is read from its start or from its end, never one key up and the other down |
| `allowedActions` is advice, not a guard | It was true when the page was opened; the order may have changed since |

**Traps**
- `+` in a URL is a space: `...+02:00` arrives broken. Send `%2B` or a time with `Z`.
- After `populate`, `order.userId` is the customer, not an id; and it is `null` if the account is gone.
- Text from a user inside `$regex` must be escaped, or `.*` matches everything.

**How it is built, file by file**
1. `order.constants.js`: `NEXT_ORDER_STATUS`, `ORDER_NUMBER_LENGTH`, `ORDER_QUEUE_SORTS`.
2. `order.validation.js`: `listOrdersQuerySchema`.
3. `order.service.js`: `listOrders` with `toStaffOrderSummary`; `getOrder` with `toStaffOrder` and `getAllowedActions`.
4. `order.controller.js`, `order.admin.routes.js` (new), and the mount in `routes.js`.
5. `order.model.js`: two indexes.
6. `user.service.js`: `findUserIdByEmail`. `common/utils/escapeRegex.js`: moved from the users module.

**Review (`/review-task`, 2026-12-29): "Ready"**
- No bug found. The mentor reviewed the mentor's own code, so the Postman checks below matter more than usual.
- Improved: one `toHistoryEntry` instead of the same lines for the customer and for staff; clearer names in `listOrders`; better comments on the three points the learner asked about.

**Verification**
- Mentor: ESLint and Prettier clean; 56 checks over HTTP on in-memory data only, **not** on Atlas.
- Learner still to confirm: everything in Postman (filters, search, one order, `401` and `403`); the two new indexes in Atlas; `explain("executionStats")` on `status=pending` shows `IXSCAN` and no `SORT` or `COLLSCAN`.

**Concepts to study:** compound indexes and the ESR guideline; `explain()`. Then write `getAllowedActions` again without looking.

**Open question for the learner:** two operators see the "ship" button on the same order and press it together. Why does `allowedActions` not protect you? (The answer is the heart of P6-T02.)

**Impact on other tasks**
- P6-T02: use `NEXT_ORDER_STATUS`, and check again inside the update.
- P6-T02 to P6-T04: answer with `toStaffOrder`.

## 2026-12-29 - P6-T02 Order status transitions

The learner accepted the five decisions, then asked the mentor to write the code and explain every piece. Decisions: `docs/02-decisions.md`, "Order status transitions (P6-T02)".

**The whole task in one story**
- Karim could see Mona's order, but had no button to press: it would stay `pending` for ever.
- Now he moves it one step at a time:

| Karim presses | Endpoint | From -> to | Also saved |
|---|---|---|---|
| Confirm | `/accept` | `pending` -> `accepted` | |
| Prepare | `/pack` | `accepted` -> `packing` | |
| Ship | `/ship` | `packing` -> `shipped` | carrier, tracking note, `shippedAt` |
| Delivered | `/deliver` | `shipped` -> `delivered` | `deliveredAt` |

- Every step also adds one line to the history and one to the audit log.

**The heart of the task: read the update as a sentence**
- "Find Mona's order **if it is still `pending`**, make it `accepted`, and add a line to its history."
- Two people press together: the first makes it `accepted`; the second finds no `pending` order and gets `409`. This answers the open question of P6-T01: `allowedActions` was true when the page opened, but only the filter knows what is true now.
- Without the status in the filter, Mona's **cancelled** order would come back to life as `accepted`, after its units went back to the stock and maybe to somebody else.

**Questions**

| Question | Answer |
|---|---|
| What does a request to `acceptOrder` do, in one line? | If the order is still `pending`, it becomes `accepted`, with who and when; the whole order comes back. Otherwise `409` or `404`, and nothing changes |
| Why does `cancelOrder` need `returnDocument: 'before'` and `moveOrder` not? | Cancelling is allowed from several statuses, so we must ask which one it was. A step starts from exactly one, and we already have it |
| Why `= {}` after the fourth parameter? | `acceptOrder` does not send it, so it arrives as `undefined`, and reading a field from `undefined` crashes |

**Traps**
- An update that matches nothing gives `null`, not an error. Throw before writing the audit entry.
- `$set: { shipment: { deliveredAt } }` replaces the whole object: the carrier and `shippedAt` are gone. `'shipment.deliveredAt'` changes one field. The quotes are needed because of the dot.
- A read without the session, inside a transaction, still sees the old data.
- Pressing Send twice in Postman is "one after the other", not "at the same moment".

**How it is built, file by file**
1. `order.service.js`: `moveOrder` (the only dangerous code), then `acceptOrder`, `packOrder`, `shipOrder`, `deliverOrder`; `explainRefusedChange` (was `explainRefusedCancel`).
2. `order.constants.js`, `order.validation.js`: the two limits and `shipOrderSchema`.
3. `order.controller.js`, `order.admin.routes.js`: four of each.
4. `scripts/check-race.js`: Scenario C.

**Review (`/review-task`, 2026-12-29): "Ready"**
- No bug found. The mentor reviewed the mentor's own code, so the checks below matter more than usual.
- Improved: a clearer comment and spacing in the race script; the state machine document and the P5-T03 decision now say what was built.

**Verification**
- Mentor: ESLint and Prettier clean; 55 checks over HTTP on in-memory data only, **not** on Atlas.
- Learner confirmed accept and pack in Postman (no cases listed). Still to confirm: ship and deliver (above all, that the carrier and `shippedAt` are still there after deliver), the history with 5 entries, `401` and `403`, and `npm run check:race` with all of Scenario C as `PASS`.

**Concepts to study:** state machines in code; optimistic concurrency; `$set` with a path against `$set` with an object. Then write `moveOrder` again without looking.

**Open question for the learner:** in Scenario C five requests arrive together. Which line lets only one of them win?

**Impact on other tasks**
- P6-T03: the same "change it **if** it is still X", with three conditions.
- P6-T04: only a small function next to `cancelMyOrder` is left.
- P7-T04: the return window starts at `shipment.deliveredAt`.

## 2026-12-30 - P6-T03 COD payment confirmation

The learner accepted the two decisions, then asked the mentor to write the code and explain every piece. Decisions: `docs/02-decisions.md`, "COD payment confirmation (P6-T03)".

**The whole task in one story**
- Mona paid the courier in cash. The order is `delivered`, but the money is still in the courier's pocket, so `paymentStatus` is `pending`.
- In the evening the courier hands over the cash, and Karim presses "confirm payment": `POST /admin/orders/:id/mark-paid`.
- The order has two separate states: the **journey** (`status`) and the **money** (`paymentStatus`). This is the first time the money moves alone.

**The heart of the task: read the update as a sentence**
- "Find this order **only if** it is delivered, is cash, and is not paid yet, and make it paid, with when and by whom."

**Questions the learner asked**

| Question | Answer |
|---|---|
| Where in the code is it decided who sees `paidAt` and `paymentConfirmedBy`? | In `toCustomerOrder` (`paidAt`) and `toStaffOrder` (`paymentConfirmedBy`). They choose what leaves the server; a field that is in neither is saved but never shown |
| Where are those two inside `markOrderPaid`? | Not directly. Its last line calls `getOrder`, which calls `toStaffOrder`, which calls `toCustomerOrder`. `markOrderPaid` saves; the other two choose what to show |

**The question from the explanation:** why repeat the three conditions of `getAllowedActions` in the filter? Because `allowedActions` only tells the screen which buttons to show. Two people can both see the button; only the filter lets one of them win.

**Traps**
- An update that matches nothing gives `null`, not an error. Without the `throw`, a second click writes an audit entry for a payment that did not happen.
- `moveOrder` is the wrong tool here: it changes `status` and adds a line to the history.
- A shared error message can be true and still not help: "Delivered" does not tell Karim that the order is already paid.

**How it is built, file by file**
1. `order.model.js`: `paidAt`, `paymentConfirmedBy`.
2. `order.service.js`: `markOrderPaid`, `explainRefusedPayment`, and one field in each of `toCustomerOrder` and `toStaffOrder`.
3. `order.controller.js`, `order.admin.routes.js`: one of each.

**Review (`/review-task`, 2026-12-30): "Ready"**
- No bug found. The mentor reviewed the mentor's own code, so the checks below matter more than usual.
- Improved: `paidAt` now stands next to the other payment fields in the answer; the state machine document says what was built and names the new known gap.

**Verification**
- Mentor: ESLint and Prettier clean; 19 checks over HTTP on in-memory data only, **not** on Atlas.
- Learner still to confirm in Postman: a `shipped` order -> `409`; a `delivered` one -> `200` with `paidAt`; the same request again -> `409`, with `paidAt` unchanged and one payment entry in the audit log; the customer does not see `paymentConfirmedBy`; `401` and `403`.

**Concepts to study:** separating payment state from order state; idempotent operations. Then write `markOrderPaid` again without looking.

**Open question for the learner:** a second click gets `409`, not `200`. The data is safe either way. What does Karim learn from the `409` that a `200` would hide?

**Impact on other tasks**
- P7-T02: decide which date an order counts on.

## 2026-12-30 - P6-T04 Staff cancellation

The learner accepted the two decisions, then asked the mentor to write the code and explain every piece. Decisions: `docs/02-decisions.md`, "Staff cancellation (P6-T04)".

**The whole task in one story**
- Karim is preparing Mona's order (`packing`) when she calls: she is travelling. She cannot cancel any more, and Karim had a button with nothing behind it.
- Now he cancels it with a reason: the units and the coupon use come back, and Mona reads why.

**The heart of the task: one function, two sets of rules**

| | Customer (`cancelMyOrder`) | Staff (`cancelOrderAsStaff`) |
|---|---|---|
| Endpoint | `/users/me/orders/:id/cancel` | `/admin/orders/:id/cancel` |
| Which order | their own (`_id` + `userId`) | any (`_id`) |
| From | `pending`, `accepted` | also `packing` |
| Reason | optional | required |

- Both call `cancelOrder`, which knows nothing about roles. A new kind of actor cost one small function, and the risky transaction was not touched.

**Questions the learner asked**

| Question | Answer |
|---|---|
| So staff may cancel the same as the customer, plus a packed order, as long as it has not left? | Yes. `packing` means "being prepared", until Karim presses "ship" |
| Did we not already have a cancel route? | That one is the customer's (P5-T05). Two doors, each with its own guard, into the same room |

**Traps**
- `optionalText` turns `""` into "not sent" and lets it pass: wrong for a required reason.
- `trim()` must come before `min(1)`, or a reason of spaces passes.
- `getOrder` reads without the session, so it must run after the transaction has ended.

**How it is built, file by file**
1. `order.validation.js`: `cancelOrderSchema`.
2. `order.service.js`: `cancelOrderAsStaff`.
3. `order.controller.js`, `order.admin.routes.js`: one of each.

**Review (`/review-task`, 2026-12-30): "Ready"**
- No bug found, and no code changed in the review. The mentor reviewed the mentor's own code, so the checks below matter more than usual.
- Improved: the state machine document says what was built and names the new known gap.

**Verification**
- Mentor: ESLint and Prettier clean; 23 checks over HTTP on in-memory data only, **not** on Atlas.
- Learner still to confirm in Postman: no reason -> `400`; a `packing` order of 2 units with a coupon -> `200`, stock +2, `usedCount` -1; the same again -> `409`, stock unchanged; a `shipped` order -> `409`; the customer sees the reason but not `cancelledBy`; `401` and `403`.

**Concepts to study:** parameterizing a service by policy. Then write `cancelOrderAsStaff` again without looking.

**Open questions for the learner**
- Karim presses "ship" while a colleague presses "cancel". What stops the order from being shipped **and** its stock given back?
- Without the `await` before `cancelOrder`, what could Karim see in the answer?

**Impact on other tasks**
- P6-T05: one more endpoint for the table.
- P7-T01: the cancellation email is sent after `cancelOrder` returns, never inside.

## 2026-12-30 - P6-T05 Permissions matrix and role walkthrough

The learner accepted the first three proposals, then asked the mentor to do the whole task and explain it from zero. Decisions: `docs/02-decisions.md`, "Permissions matrix and role check (P6-T05)". The table: `docs/design/permissions-matrix.md`.

**The whole task in one story**
- Four kinds of people use the store: the admin, Sara (catalog manager), Karim (order operator) and Mona (customer).
- Sara does not see a "Coupons" button. But she can open Postman and send the request herself. The button is not the lock; the server is.
- We put a lock on every endpoint, one task at a time, during five phases. Nobody had ever checked all 59 doors in one go. This task does that. It adds no feature.

**The heart of the task: three questions, three answers**

| Question | Example | Refusal | Code |
|---|---|---|---|
| Who are you? | no token | `401` | `authenticate` |
| May your role do this? | Sara asks for the coupons | `403` | `authorize` |
| Is this thing yours? | Mona opens Ali's order | `404` | the service, in the query |

- The first two can be read in the routes file. The third cannot: Mona and Ali are both customers, so `authorize` lets both in. Only `userId` in the filter separates them.
- Why `404` and not `403` for the third: `403` would tell Mona "this order exists, but it is not yours".

**What was built**
1. **The table.** One row for each endpoint, one column for each caller, plus the ownership rule. It was filled from the decisions and then compared with the code. Copied from the code, it would agree with the code even where the code is wrong.
2. **The Postman collection** (`postman/`), in four folders:

| Folder | What it proves |
|---|---|
| 1. Setup | makes an account for each role, and a second customer |
| 2. Every endpoint, every role | the table is true: each request is sent five times, once for each caller |
| 3. Ownership | customer B cannot reach A's things, A can, and nothing of A changed |
| 4. Real work of every role | the allowed roles really do their job (`200` / `201`) |

**How one request is checked five times:** the request has no token. After the answer comes, a script on the folder sends the same request again with each token, and compares every status with the line `none=401 customer=403 ...` written in that request.

**Traps**
- In folder 2 a `404` or `400` can mean "allowed": the caller passed the guard, and then the id did not exist or the body was empty. It is done like this so that the check changes no data.
- The admin is not allowed everywhere: `403` on the cart, the addresses and the checkout is correct.
- `user.routes.js` and `auth.routes.js` put the guard on every route by hand; the other files set it once with `router.use`. A forgotten guard is most likely in those two.
- Some ids are in the body, not in the URL: `addressId` in the quote and in the order. They need an ownership check too.

**Review (`/review-task`, 2026-12-30): "Ready" after two fixes**
- **A test that only expects a refusal can pass for the wrong reason.** B got `404` on A's address, as expected. But nothing showed that A herself can change it. With an update that answers `404` to everybody, the collection still passed, 494 of 494. The same was true for changing and removing a cart item. Folder 3d now sends the same requests as their owner.
- **The table said the token is always checked first.** Broken JSON (`400`) and a body that is too large (`413`) are refused before it, because `express.json()` runs before every route. That is safe; only the text was wrong.
- No mismatch between the decisions and the code, so no application code changed.

**Verification**
- Mentor: on a temporary local MongoDB with real transactions, 502 checks pass, also on a second run and when Cairo already has a zone. Six faults put in on purpose were all caught. **Not** on Atlas, and not in the Postman app.
- Learner still to confirm: import the two files, fill in the three values, run the whole collection. The steps are in the matrix, "How to check it".

**Concepts to study**
- **RBAC** (role-based access control): permissions are given to a role, not to a person.
- **Defense in depth:** several locks one after the other, so one mistake does not open everything.
- **IDOR** (insecure direct object reference): the name of the hole when question 3 is forgotten. Changing an id in the URL shows someone else's data.
- **Positive and negative tests:** "the wrong one is refused" means little without "the right one gets in".

**Open questions for the learner**
- Someone removes `userId` from the filter in `getMyOrder`. Which of the three questions is gone? Does `authorize` help?
- Someone removes `authorize` from the coupons file. What can Mona do now, and which folder shows it?

**Impact on other tasks**
- Phases 7 and 8: a new endpoint adds its row to the table and its request to the collection, in the same task.
