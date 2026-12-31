# State machines: order, payment, return, refund

Status: final for the MVP (P1-T09, reviewed 2026-11-25). The return and refund machines (section 3) were added in P7-T06, from the code of P7-T04. Built on `data-model.md` (Order, ReturnRequest) and `docs/02-decisions.md` ("Order flow").

Tool: Mermaid `stateDiagram-v2` (syntax checked in the Mermaid docs through Context7: `[*]` start/end, `A --> B : label`, notes).

## Core rule
**Whitelist.** Only the transitions in the tables below exist. Anything not listed (skipping a step, going back, leaving a final state, moving to the same state) is rejected with `409`. The server owns the state. For an order the client calls an action, never a target status. For a return request staff send the target (`PATCH`), and the server accepts it only from the one status before it.

There are **two separate machines** on one Order document:
- `status`: the fulfilment journey (logistics).
- `paymentStatus`: the money (COD now, a gateway later).

They are linked by guards (for example "payment can be confirmed only when the order is `delivered`"), not merged into one field. Reason: a future online payment changes the payment machine without touching fulfilment.

---

## 1. Order status

### Diagram
```mermaid
stateDiagram-v2
    [*] --> pending : customer places order
    pending --> accepted : accept (staff)
    accepted --> packing : start packing (staff)
    packing --> shipped : ship (staff)
    shipped --> delivered : deliver (staff)
    pending --> cancelled : cancel (customer or staff)
    accepted --> cancelled : cancel (customer or staff)
    packing --> cancelled : cancel (staff only)
    delivered --> [*]
    cancelled --> [*]

    note right of shipped
        No cancellation from here on.
        After delivery, problems go
        through a ReturnRequest.
    end note
```

"Staff" in this file means **admin and order operator** only. The catalog manager has no order permissions (decisions, "Permissions").

### Labels (brief section 08: human-readable status labels)
| Code | Label for customers and staff |
|---|---|
| `pending` | Awaiting confirmation |
| `accepted` | Confirmed |
| `packing` | Being prepared |
| `shipped` | Out for delivery |
| `delivered` | Delivered |
| `cancelled` | Cancelled |

The code is what is stored and what the API logic uses. The label is display text, kept in **one map on the server** (`ORDER_STATUS_LABELS` in `order.constants.js`; `PAYMENT_STATUS_LABELS` for section 2, both P5-T04) and returned next to the code (for example `status` and `statusLabel`). An Arabic label set can be added to the same map later without touching the stored data.

### Final states
`delivered` and `cancelled` are final. Nothing leaves them. A return after delivery is a separate entity (ReturnRequest, section 3) and never changes the order status or its payment history (brief section 06).

### Transition table
Every row also appends one `statusHistory` entry `{ status, at, by, byRole, note }` and sets `updatedAt`. Those two are not repeated in the side-effects column.

| # | From | To | Who | Guard (checked on the server) | Side effects |
|---|---|---|---|---|---|
| T0 | (none) | `pending` | customer | cart valid, stock and coupon available (P5) | `paymentStatus = pending`; stock deducted per item; coupon `usedCount + 1`; cart cleared; one stock audit entry per variant (reason `order_placed`). All in one transaction. No `order.status_changed` entry: the order itself says who placed it and when. |
| T1 | `pending` | `accepted` | admin, order operator | status is still `pending` | audit `order.status_changed` |
| T2 | `accepted` | `packing` | admin, order operator | status is still `accepted` | audit `order.status_changed` |
| T3 | `packing` | `shipped` | admin, order operator | status is still `packing` | `shipment.shippedAt = now`; optional `shipment.carrier`, `shipment.trackingNote`; audit `order.status_changed` |
| T4 | `shipped` | `delivered` | admin, order operator | status is still `shipped` | `shipment.deliveredAt = now` (this also starts the return window); audit `order.status_changed`. **Payment does not change here** (see section 2). |
| T5 | `pending` | `cancelled` | customer (own order), admin, order operator | status is still `pending` | see "Cancellation side effects" |
| T6 | `accepted` | `cancelled` | customer (own order), admin, order operator | status is still `accepted` | see "Cancellation side effects" |
| T7 | `packing` | `cancelled` | admin, order operator | status is still `packing` | see "Cancellation side effects" |

As built in P6-T02: T1 to T4 are `moveOrder` in `order.service.js`, called by `acceptOrder`, `packOrder`, `shipOrder` and `deliverOrder`. Each has its own endpoint (`POST /api/v1/admin/orders/:id/accept`, `/pack`, `/ship`, `/deliver`). `note` in the history is not written by any of them.

**Emails (P7-T01):** T0, T3, T4 and every cancellation send one email to the customer, after the transaction and without waiting for it. One try only; a failed email never changes the order. T1, T2, the payment and the returns send none.

### Cancellation side effects (T5, T6, T7)
All in **one transaction**, and the status update is the **first** step (it decides if the cancel is allowed at all):
1. Conditional update. The filter is `_id` **and** `status` in the states this actor may cancel from (customer: `pending`, `accepted`; staff: `pending`, `accepted`, `packing`), **and** for a customer also `userId` = the user from the token (ownership inside the write). The update sets `status = cancelled`; set `cancellation { cancelledAt, cancelledBy, cancelledByRole, reason }`; push the `statusHistory` entry.
2. `paymentStatus` from `pending` to `voided` (section 2, P2).
3. Stock restored: `$inc +quantity` on each `items.variantId`, with one stock audit entry per variant (reason `order_cancelled`, `meta.orderId`).
4. If the order has a coupon: `usedCount - 1` on `coupon.couponId`.
5. Audit `order.status_changed` and `order.payment_status_changed`.

As built in P5-T05 (`cancelOrder` in `order.service.js`): steps 1 and 2 are one update of the same document. A variant that no longer exists is skipped, and `usedCount` never goes below 0; neither stops the cancellation. A product cannot be deleted while an order in `pending`, `accepted` or `packing` holds one of its variants.

As built in P6-T04: staff cancel through `cancelOrderAsStaff` (`POST /api/v1/admin/orders/:id/cancel`), the customer through `cancelMyOrder`. Both only give `cancelOrder` their own rules.

If step 1 matches nothing, the transaction is aborted and **nothing** in steps 2 to 5 runs. This is what stops a double-click "cancel" from restoring the stock twice.

**Careful: "matches nothing" is not an error by itself.** A conditional update that matches no document just returns `null` (or `matchedCount: 0`); MongoDB does not abort anything on its own. The service must check the result and **throw** (`404` or `409`, see "Order of checks"). Throwing inside `connection.transaction()` / `session.withTransaction()` is what aborts the transaction (Mongoose docs, Transactions; `Connection.prototype.transaction()`, Mongoose 8.x). If the code forgets to throw, steps 2 to 5 run anyway and the stock is restored for an order that was never cancelled.

**Two cancels at the same time inside transactions:** the second transaction to touch the same order gets a write conflict, a `TransientTransactionError`. The helper retries it automatically; on the retry, the filter no longer matches (the order is already `cancelled`), so the service throws `409` and nothing is restored twice.

Reason field: **required for staff** (accountability: the customer must be told why), **optional for the customer**.

### Rejected examples (all `409`, the order is not changed)
- `pending -> shipped` (skipping steps).
- `shipped -> packing` (going back).
- `shipped -> cancelled` or `delivered -> cancelled` (too late; returns instead).
- `cancelled -> pending` (leaving a final state).
- `shipped -> shipped` (same state, for example a second "ship" click).
- A customer cancelling a `packing` order: the customer has the right to call cancel, but the state does not allow it, so it is `409`, not `403`.

### Order of checks on every transition endpoint
`401` no or bad token -> `403` wrong role (for example a customer on an admin route, or a catalog manager) -> `400` invalid input -> `404` order not found **or not the customer's own** -> `409` wrong state. Ownership comes before the state check so a customer never learns anything about another user's order.

---

## 2. Payment status (COD)

### Values
| Code | Label | Meaning |
|---|---|---|
| `pending` | Payment due on delivery | the order exists; money not collected yet |
| `paid` | Paid | cash was collected and confirmed by staff |
| `voided` | Not charged (order cancelled) | the order was cancelled before any money was collected; nothing is owed |

**Why `voided` and not "leave it `pending`" for a cancelled order:** `pending` means "money is still expected". Reports such as "cash still to collect" or the sales summary (P7-T02) would count a cancelled order as owed money. A cancelled COD order owes nothing, so it gets its own final value.

**Why no `refunded` value:** `paid` happens only after `delivered`, and an order can never be cancelled after `shipped`. So "paid and then cancelled" cannot happen in this machine. Money returned after a return request is tracked in `ReturnRequest.refundStatus` (`refunded_manually`), not on the order, so the order keeps its payment history untouched. A gateway (deferred) would add values like `failed` and `refunded` later.

### Diagram
```mermaid
stateDiagram-v2
    [*] --> pending : order created (COD)
    pending --> paid : confirm cash (staff, order must be delivered)
    pending --> voided : order cancelled (automatic)
    paid --> [*]
    voided --> [*]
```

### Transition table
| # | From | To | Who | Guard | Side effects |
|---|---|---|---|---|---|
| P0 | (none) | `pending` | system, inside T0 | `paymentMethod = cod` | none extra |
| P1 | `pending` | `paid` | admin, order operator | order `status = delivered` **and** `paymentMethod = cod` **and** `paymentStatus` is still `pending` (all three in the update filter) | `paidAt = now`, `paymentConfirmedBy = staff id`; audit `order.payment_status_changed` |
| P2 | `pending` | `voided` | system, only as step 2 of a cancellation | order is being cancelled in the same transaction | audit `order.payment_status_changed` (in the cancellation transaction) |

`paid` and `voided` are final. There is no endpoint that sets `voided` directly.

As built in P6-T03: P1 is `markOrderPaid` in `order.service.js`. The update and its audit entry are one transaction. P2 is part of `cancelOrder` (P5-T05).

### Decision: separate "confirm payment" action, not automatic on `delivered`
P6-T03 asked to choose. Chosen: **a separate action** (`POST /api/v1/admin/orders/:id/mark-paid`), allowed only after `delivered`.

| Option | For | Against |
|---|---|---|
| **A. Set `paid` inside T4 (deliver)** | one click, no "delivered but unpaid" orders | mixes a logistics fact with a money fact; assumes the cash reached the shop the moment the parcel arrived; `paymentConfirmedBy` is just whoever pressed "deliver" |
| **B. Separate action after `delivered` (chosen)** | two facts, two actors, two audit entries; staff can list "delivered but not yet paid" to chase the courier's cash; the same shape works for a gateway later | one more step for staff |

This matches the decision "COD becomes `paid` at `delivered`, set by an order operator or admin": it can only happen **from** the `delivered` point, by those roles.

**Where payment history lives:** `paidAt`, `paymentConfirmedBy` and the audit log. `statusHistory` stays for the order status only.

---

## 3. Return requests (P7-T04)

A return request belongs to a delivered order and has **two states of its own**, for the same reason as the order: where the goods are (`status`) and where the money is (`refundStatus`). Nothing here changes the order: it stays `delivered` and its `paymentStatus` stays as it was. The sales report takes a confirmed refund off the revenue.

### Return status: the goods
```mermaid
stateDiagram-v2
    [*] --> requested : customer asks
    requested --> approved : approve (staff)
    requested --> rejected : reject with a reason (staff)
    approved --> received : the items are back (staff)
    rejected --> [*]
    received --> [*]
```

| Code | Label |
|---|---|
| `requested` | Waiting for an answer |
| `approved` | Approved |
| `rejected` | Refused |
| `received` | Items received |

Every row also appends one `statusHistory` entry `{ status, at, by, byRole }`.

| # | From | To | Who | Guard (checked on the server) | Side effects |
|---|---|---|---|---|---|
| R0 | (none) | `requested` | customer (own order) | order `status = delivered`; not later than `shipment.deliveredAt` + `RETURN_WINDOW_DAYS`; no other request of this order in `requested` or `approved`; every item is in the order, and not more units than were bought, counting the earlier requests that were not rejected | `refundStatus = not_required`. No audit entry |
| R1 | `requested` | `approved` | admin, order operator | status is still `requested` | audit `return_request.status_changed` |
| R2 | `requested` | `rejected` | admin, order operator | status is still `requested`; `rejectionReason` is required | `rejectionReason` saved; audit `return_request.status_changed` |
| R3 | `approved` | `received` | admin, order operator | status is still `approved` | `refundStatus = pending` (M1 below); audit `return_request.status_changed` and `return_request.refund_status_changed` |

- `rejected` and `received` are final, but the customer may send a **new** request for the same order while the window is open. The units of a rejected request can be asked for again.
- R0 is one insert, so it has no transaction. Two unique indexes refuse the second of two requests sent together (`data-model.md`, ReturnRequest). R1 to R3 are one conditional update each, with their audit entries in the same transaction.
- **At `received` the items go back into stock** (one stock audit entry per variant, reason `return_received`), unless staff send `restock: false` for items that cannot be sold. No other step changes the stock.

### Refund status: the money
```mermaid
stateDiagram-v2
    [*] --> not_required : request created
    not_required --> pending : items received (automatic)
    pending --> refunded_manually : confirm the refund (staff)
    refunded_manually --> [*]
```

| Code | Label |
|---|---|
| `not_required` | No refund |
| `pending` | Refund due |
| `refunded_manually` | Refunded |

| # | From | To | Who | Guard | Side effects |
|---|---|---|---|---|---|
| M0 | (none) | `not_required` | system, inside R0 | none | none |
| M1 | `not_required` | `pending` | system, only as a part of R3 | the request moves to `received` in the same update | audit `return_request.refund_status_changed` |
| M2 | `pending` | `refunded_manually` | admin, order operator | `refundStatus` is still `pending`; the order is `paid` | audit `return_request.refund_status_changed`; no `statusHistory` entry |

A rejected request, or one that is still open, stays `not_required`. The API only records that staff gave the money back: it moves no money and stores no amount.

### Endpoints and refusals
- R0: `POST /api/v1/users/me/orders/:id/return-requests` (`requestReturn`). R1 to R3 and M2: `PATCH /api/v1/admin/return-requests/:id` with `{ status }` (and `rejectionReason`) **or** `{ refundStatus: "refunded_manually" }`, never both (`updateReturnRequest` in `returnRequest.service.js`).
- Same order of checks as above: `401` -> `403` -> `400` -> `404` -> `409`. `requested` and `pending` are not targets anybody can send, so they are `400`; a real target from the wrong status is `409`. In R0 an item that was not bought is `400`, after the `409` of a closed window.
- The moves are in code once: `PREVIOUS_RETURN_STATUS` in `returnRequest.constants.js`.

---

## 4. Concurrency: two operators press "ship" at the same time
**What must happen:** exactly one wins. The order is shipped once, with **one** `statusHistory` entry, **one** `shippedAt`, **one** audit entry. The other operator gets `409` ("the order is no longer in `packing`; current status: `shipped`").

**Why "read, check, then save" is wrong:** both requests read the order, both see `packing`, both pass the check in JavaScript, both save. Result: two history entries, two audit entries, and the second save silently overwrites the first `shippedAt`. This is a **race condition** (check-then-act).

**The fix: put the check inside the write.** One conditional update whose filter contains the expected state: "find the order with this `_id` **and** `status: packing`, then set `shipped`, set `shippedAt`, push the history entry". A single-document write in MongoDB is atomic (MongoDB Manual, Atomicity and Transactions), so only the first request matches. The second finds no document in that state and gets nothing back. Then the service reads the order once more only to choose the answer: not there (or not yours) -> `404`; there but in another state -> `409`.

The same pattern protects every move in this file (R0 creates a document, so there two unique indexes do the job):
- "Customer cancels while the operator ships": whichever write lands first wins; the other gets `409`. If the cancel loses, its transaction aborts and no stock is restored.
- "Two clicks on mark-paid": the filter is `status: delivered` and `paymentStatus: pending`; the second click gets `409`, `paidAt` is not overwritten.

This is the base for P6-T02 (transitions), P5-T05 / P6-T04 (cancellation) and P6-T03 (mark paid).

---

## 5. What this file leaves to later tasks
- Endpoint shape for transitions: decided in P6-T02, one route per action. The table above stays the single source of truth; its forward moves (T1 to T4) are in code once, `NEXT_ORDER_STATUS` in `order.constants.js`, used by `moveOrder` and by `allowedActions`.
- Whether a plain transition (T1 to T4) writes its audit entry in a transaction with the status update: decided in P6-T02, yes, so a status change never exists without its audit entry.
- Known gap, accepted for the MVP (P6-T02): a wrong carrier or tracking note cannot be corrected after `shipped`.
- Known gap, accepted for the MVP (P6-T03): a payment confirmed on the wrong order cannot be undone, because `paid` is final.
- Known gap, accepted for the MVP (P6-T04): cancelling puts every unit back on sale, a damaged one too, until an admin or a catalog manager takes it out with a stock adjustment.
- Known gap, accepted for the MVP: a COD customer who refuses the parcel at the door has no path (`shipped` cannot be cancelled). A future `delivery_failed` state (with restock) is the usual answer; it is not in the brief's status list, so it waits until after the MVP.
- Known gaps of the returns (P7-T04): an `approved` request can only become `received`, so if the customer keeps the items it stays open for ever, and it blocks a new request for that order; a refund confirmed by mistake cannot be undone. `refundStatus` becomes `pending` also when the cash of the order was not confirmed yet, but then the refund answers `409` until it is.
- Why an `approved` request cannot be rejected: with that move, when one staff member approves and another one rejects at the same moment, both would succeed one after the other, and the rejection would silently win. It needs a way to say "I saw it as approved" first.
