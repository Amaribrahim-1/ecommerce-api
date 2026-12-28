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
