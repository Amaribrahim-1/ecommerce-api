# Data model (P1-T08)

Status: final for the MVP (P1-T08, reviewed 2026-11-24). Later tasks may refine a field, but a change to a relationship or an invariant goes back to `docs/02-decisions.md` first. Money is an integer in piasters (EGP x 100). Dates are UTC.

Sources: MongoDB Manual (Embedded Data, Atomicity and Transactions, Data Modeling Best Practices, Unbounded Arrays), Mongoose docs (`enum`, `unique` is an index and not a validator).

## User (collection `users`)
| Field | Type | Rules |
|---|---|---|
| name | String | required, trimmed |
| email | String | required, **unique index**, lowercase, trimmed |
| phone | String | required, Egyptian mobile format (validated at the edge with Zod) |
| passwordHash | String | required, `select: false` so it is never returned by default |
| role | String enum | required, default `customer`, one of `admin`, `catalog_manager`, `order_operator`, `customer` |
| isActive | Boolean | default `true` (deactivate instead of delete) |
| passwordChangedAt | Date | used to reject tokens issued before a password change |
| passwordResetTokenHash | String | `select: false`; hash of the reset token (the plain token is only emailed); cleared after use |
| passwordResetExpires | Date | `select: false`; short lifetime from config; cleared after use |
| addresses | [Address] | embedded, max 10 (see below) |
| createdAt, updatedAt | Date | `timestamps: true` |

Indexes: `email` unique; `passwordResetTokenHash` sparse (the reset flow looks the user up by the hash).
Careful: a sparse index skips only documents where the field is **missing**; a `null` value is still indexed (MongoDB Manual, Sparse Indexes). So "cleared after use" means `$unset` (or `undefined` in Mongoose), never `null`.

Reset token storage: two fields on the user (at most one pending reset; a new request replaces the old one, so the old link stops working). Chosen over a separate collection because it is bounded to one, it is read together with the user, and it is never queried alone. Revisit only if multiple active tokens or an attempts history is needed.

Decision: **role is a single enum field** (see `docs/02-decisions.md`).

### Address (embedded in User)
Fields: `label`, `recipientName`, `phone`, `governorate`, `city`, `street`, `building`, `apartment` (optional: floor and apartment, free text), `notes` (optional), `isDefault`. Each has its own `_id`. (P2-T09 replaced the single `details` field with `building` (required) and `apartment` (optional), so the building number can never be missing.)
- Bounded (max 10, `ADDRESSES_MAX`), always read with the user, never queried alone, ownership is implied by the parent.
- Exactly one address has `isDefault = true` while the user has any (enforced in the service; an array validator refuses more than one as a last line of defence).
- `governorate` is a code from the shared constant `GOVERNORATES` (27 codes such as `cairo`, `red_sea`) because shipping zones match on this exact string.
- An order keeps a **snapshot** of the address, not a reference (see Order).

Decision: **addresses are embedded** (see `docs/02-decisions.md`).

## AuditLog (collection `auditlogs`)
Append-only record of who changed what and when.
| Field | Type | Rules |
|---|---|---|
| actorId | ObjectId (ref User) | required |
| actorRole | String | role at the time of the action (it can change later) |
| action | String enum | `<entity>.<what happened>`. Built in P2-T10: `user.role_changed`, `user.status_changed`; P3-T02: `product.created`; P3-T03: `product.deleted`; P3-T04: `variant.created`, `variant.price_changed`; P3-T05: `variant.stock_adjusted`; P4-T01: `shipping_zone.created`, `shipping_zone.fee_changed`, `shipping_zone.deleted`; P4-T04: `coupon.created`, `coupon.changed`; P5-T05: `order.status_changed`, `order.payment_status_changed` |
| entityType | String enum | the model name: `User` (P2-T10), `Product` (P3-T02), `Variant` (P3-T04), `ShippingZone` (P4-T01), `Coupon` (P4-T04), `Order` (P5-T05) |
| entityId | ObjectId | required |
| before, after | Mixed | old and new values (only the changed fields) |
| reason | String enum | `STOCK_REASONS` (P3-T05): `initial_stock`, `restock`, `damaged`, `lost`, `correction` (staff may send these: `MANUAL_STOCK_REASONS`), `order_placed` (P5-T02) and `order_cancelled` (P5-T05) (written by order code only). Required when `action` is `variant.stock_adjusted`, absent otherwise |
| note | String | optional free text from staff, at most 500 (`AUDIT_NOTE_MAX`), added in P3-T05 |
| meta | Mixed | small extra context, for example `{ change: -2 }` (P3-T05), or `{ change, orderId }` for a stock change caused by an order (P5-T02) |
| createdAt | Date | automatic; no `updatedAt` (an entry is never updated) |

Every field is `immutable`, and there is no `__v` (`versionKey: false`).

Indexes (each ends with the list's sort, `createdAt: -1, _id: -1`): `{ entityType, entityId, createdAt: -1, _id: -1 }` (history of one entity), `{ actorId, createdAt: -1, _id: -1 }` (activity of one person) and `{ createdAt: -1, _id: -1 }` (newest entries, date range).
Why its own collection: it is unbounded, it is queried alone, and it is never edited.

**The audit log is also the stock ledger.** There is no separate `InventoryAdjustment` collection: every stock change (manual or by an order) writes one AuditLog entry with `entityType: "Variant"`, `before.stock`, `after.stock`, `reason` and `meta.change`. The current stock lives only on the Variant; the log explains how it got there. Why: one place to read history, and the brief asks for an audit of inventory changes anyway. Revisit (a dedicated ledger collection) only if stock history needs its own reports.

`entityType` + `entityId` is a **polymorphic** reference (it can point to a Variant, an Order, a Coupon, a User, ...), so it is not a Mongoose `ref` and is never populated automatically. `actorRole` is a snapshot of the role at that moment.

## Category (collection `categories`)
| Field | Type | Rules |
|---|---|---|
| name | String | required, 2-50 characters, unique ignoring case (unique index with collation `{ locale: 'en', strength: 2 }`, decided in P3-T01) |
| slug | String | required, unique, generated by the server, **immutable** (never changes after creation, even on rename: stable URLs) |
| description | String | optional |
| isActive | Boolean | default `true` |

Indexes: `name` unique with the case-insensitive collation; `slug` unique.
Hiding a category is `isActive: false`; DELETE removes it for good and is refused while it has products (P3-T02).

No subcategories in the MVP (optional extra in Phase 8; it would add a `parentId`).

## Product (collection `products`)
| Field | Type | Rules |
|---|---|---|
| title | String | required, 2-100 characters |
| slug | String | required, unique, generated by the server, **immutable** (same stable-URL rule as categories, P3-T02) |
| description | String | optional |
| categoryId | ObjectId (ref Category) | required, indexed (filter by category; "category has products" check) |
| images | [String] | http/https URLs (format checked by Zod), at most 10 (embedded: bounded, always read with the product) |
| attributes | [{ name, value }] | optional, strings, no `_id`, at most 20; facts shared by every variant ("Material": "Leather"), added in P3-T02 |
| isActive | Boolean | default `true` |

Indexes: `slug` unique; `categoryId`; the MongoDB Search index `product_title_search` on `title` (whole words by root, and word beginnings from 3 letters), used by `?q=` (P3-T07).
A product does not store its variants. Variants point to the product.
Hiding a product is `isActive: false` (its variants are not touched). DELETE removes the product and all its variants for good, in one transaction with a `product.deleted` audit entry, and is refused while any variant has stock (P3-T03).

## Variant (collection `variants`, one document per SKU)
| Field | Type | Rules |
|---|---|---|
| productId | ObjectId (ref Product) | required, immutable |
| sku | String | required, **unique index**, trimmed and uppercase, `SKU_REGEX` (letters and digits joined by hyphens), at most 40, **immutable** (P3-T04: it names the item in audit entries, order snapshots and reports) |
| size, color | String | optional, normalized to lowercase, never stored as `""` |
| price | Number | integer in piasters, `> 0` (a sellable SKU with price 0 is almost always a typing mistake); integer checked by a custom validator (Mongoose has none built in) |
| stock | Number | integer, `min: 0`, default `0` (changed only by inventory adjustments and orders) |
| initialStockSet | Boolean | default `false`; set by the same conditional update that adds the `initial_stock` (P3-T05), so "only once" is atomic; every other adjustment requires it. Queried with `{ $ne: true }` because variants saved before P3-T05 do not have the field |
| isActive | Boolean | default `true` |

Indexes: `sku` unique; `{ productId, size, color }` **unique** (no two variants of one product with the same size and color). This compound index also serves "all variants of a product" (`productId` is its prefix), so no separate `productId` index is needed. A missing `size` or `color` is indexed as `null`, so a product can have only one variant without a size (MongoDB Manual, Unique Indexes): that is the rule we want. `{ isActive, stock, sku }` serves the low-stock report (P7-T03).

Variants are added and edited one by one under their product (P3-T04): a new variant writes `variant.created` (initial price), a price change writes `variant.price_changed` (before/after); size, color and `isActive` changes are not audited.

**Purchasable** (used by the public list and product page, and later by cart, quote and order): `variant.isActive` **and** its `product.isActive` **and** the product's `category.isActive`. Deactivating a product or category does not touch its variants; the check reads all three. Never copy `isActive` down to the variants, or two flags can disagree.

Why a separate collection (full reasons go to `docs/02-decisions.md`):
- A unique index on an array field only prevents duplicates **between different documents**, not inside one document (MongoDB manual, Unique Indexes). Embedded variants could not enforce "unique SKU and unique size+color inside one product" in the database.
- Reducing stock is one conditional update on one document (`stock >= n`), which is atomic.
- The cart, order items, inventory adjustments and audit log all point to one `variantId`.
- Cost: the product list needs price range and in-stock info, so it uses an aggregation (P3-T06: computed at read time, no denormalized fields on Product). Creating a product with variants writes to two collections, so it uses a transaction.

## ShippingZone (collection `shippingzones`)
| Field | Type | Rules |
|---|---|---|
| name | String | required, 2-50 characters, unique ignoring case (collation, like Category) |
| governorates | [String] | non-empty, values from the shared governorate constant, no repeats (checked by Zod) |
| fee | Number | integer in piasters, `>= 0` (`0` = free delivery) |
| isActive | Boolean | default `true` |

Invariant: a governorate belongs to at most one **active** zone. Guarantee: a **unique partial index** on `governorates` with `partialFilterExpression: { isActive: true }`. Documented facts: a unique index applies across documents, and in a partial unique index the constraint applies only to documents that match the filter. The combination (multikey + unique + partial) is not shown in the docs; confirmed on Atlas in P4-T01. A query uses this index only if it includes `isActive: true`.
Stopping delivery is `isActive: false`; DELETE removes the zone for good (nothing points to it).
A governorate in no active zone means no delivery there. Orders and quotes match the zone by the governorate string in the address (no foreign key).

## Coupon (collection `coupons`)
| Field | Type | Rules |
|---|---|---|
| code | String | required, **unique**, trimmed, uppercase, 3 to 20 English letters and digits, `immutable` |
| type | String enum | required, `percent` or `fixed`, `immutable` |
| value | Number | percent: integer 1 to 100; fixed: integer piasters > 0 |
| maxDiscount | Number | optional, integer piasters > 0, percent coupons only; absent means no cap |
| minSubtotal | Number | integer piasters, default `0` |
| startsAt, expiresAt | Date | required, `expiresAt > startsAt` |
| usageLimit | Number | optional, integer >= 1; absent means unlimited |
| usedCount | Number | default `0`, changed only by the server |
| isActive | Boolean | default `true` |

A coupon works while `isActive` and `startsAt <= now < expiresAt`; "expired" is calculated, never stored. After the first use, `value`, `maxDiscount`, `minSubtotal` and `startsAt` are locked. Coupons are never deleted, only stopped (`isActive: false`).

Usage counting: the quote only **reads** `usedCount < usageLimit` (a friendly check). The guarantee is one conditional atomic update when the order is created (filter: `usedCount < usageLimit` or no `usageLimit` at all; update: `$inc usedCount`; active and the dates are checked just before, in the same transaction, P5-T02). Cancelling the order does `$inc -1` in the cancellation transaction, only while `usedCount > 0` (P5-T05). The order stores a **snapshot** of the coupon (see Order).

## Cart (collection `carts`)
| Field | Type | Rules |
|---|---|---|
| userId | ObjectId (ref User) | required, **unique** (one cart per user) |
| items | [{ variantId, quantity }] | embedded, no `_id`, at most 50 lines; quantity is an integer from 1 to 10 |

- **No price in the cart.** The cart is an intention, the price is read from the Variant when the cart is shown.
- Stale lines are computed when the cart is read, not stored (P4-T03): each shown line has an `issue` (`null`, `unavailable`, `insufficient_stock`) and only lines without one count in the subtotal. A changed price is not marked, because no old price is stored.
- One line per variant is **not** guaranteed by an index (a unique index does not apply inside one document). The service uses a conditional update (add the line only if the variant is not in the cart, otherwise increase the quantity). Accepted trade-off: a duplicate line is harmless, unlike overselling.
- The cart is cleared inside the order-creation transaction.

## Order (collection `orders`)
An order is a closed financial event: it must explain itself years later, even if the product, the address or the coupon changed or disappeared.

| Field | Type | Rules |
|---|---|---|
| orderNumber | String | required, **unique**, human readable, `ORD-20261227-9F3A61C2`: the day in Cairo plus 4 random bytes in hex (P5-T01) |
| userId | ObjectId (ref User) | required |
| items | [OrderItem] | embedded, non-empty, maximum count |
| shippingAddress | object | embedded **snapshot**: recipientName, phone, governorate, city, street, building, apartment, notes |
| subtotal, discount, shippingFee, total | Number | integers in piasters, `>= 0`; `discount <= subtotal` (the coupon applies to the subtotal only); `total = subtotal - discount + shippingFee` |
| currency | String | `EGP` |
| coupon | object or null | `{ couponId, code, type, value }` (couponId is a reference used to release usage on cancel; the rest is a snapshot) |
| status | String enum | `pending`, `accepted`, `packing`, `shipped`, `delivered`, `cancelled` |
| paymentMethod | String enum | `cod` only for now (extensible) |
| paymentStatus | String enum | `pending`, `paid`, `voided` (default `pending`); transitions in `order-state-machine.md` |
| paidAt, paymentConfirmedBy | Date, ObjectId | set when COD payment is confirmed |
| statusHistory | [{ status, at, by, byRole, note }] | embedded, append-only, bounded by the state machine; `by` refs User, `byRole` is a snapshot (customer or staff) |
| shipment | object | `{ carrier, trackingNote, shippedAt, deliveredAt }` (no separate Shipment entity) |
| cancellation | object | `{ cancelledAt, cancelledBy, cancelledByRole, reason }`, absent until then; `reason` is optional for the customer, at most 500 characters (`ORDER_CANCEL_REASON_MAX`, checked by Zod) |
| createdAt, updatedAt | Date | automatic |

### OrderItem (embedded in Order)
`productId` and `variantId` (references: trace and restock), `sku`, `title`, `size`, `color`, `unitPrice`, `quantity`, `lineTotal` (snapshots).

Indexes: `orderNumber` unique; `{ userId, createdAt: -1, _id: -1 }` (customer history, P5-T04); `{ status, createdAt, _id }` (staff queue) and `{ createdAt, _id }` (the same list without a status), both P6-T01. None on `items.variantId`: only the product delete guard searches by it, and that is rare (P5-T05).

Why items, statusHistory and shipment are embedded: bounded, always read with the order, snapshots, and a status change plus its history entry is one write on one document (atomic). That allows a conditional update such as "set `accepted` only if the status is still `pending`", so two staff members cannot both win.

Mongoose: mark snapshot fields `immutable: true` (documented: an immutable path cannot change after creation, and `updateOne` / `updateMany` strip updates to it by default). On an array or a sub-object it only refuses replacing the whole value, so the fields inside are immutable too (P5-T01).

## ReturnRequest (collection `returnrequests`, stretch phase)
| Field | Type | Rules |
|---|---|---|
| orderId | ObjectId (ref Order) | required |
| userId | ObjectId (ref User) | required |
| items | [{ variantId, sku, title, quantity }] | embedded; quantity not above what was bought |
| reason | String | required |
| status | String enum | `requested`, `approved`, `rejected`, `received` |
| refundStatus | String enum | `not_required`, `pending`, `refunded_manually`, **separate** from `status` |
| statusHistory | [{ status, at, by }] | embedded |

Indexes: `{ userId, createdAt: -1 }`, `{ status, createdAt: -1 }`. Option for "one open request per order": a unique **partial** index on `orderId` where `status` is in `[requested, approved]` (partial filters support `$in`); final choice in P7-T04.
Why its own collection: a different lifecycle (after delivery), queried alone by staff, and it must never overwrite the order or its payment history (brief section 06).

---

# Summary tables

## Snapshots on the Order (and why)
| Field | Reason |
|---|---|
| items: unitPrice, lineTotal | prices change; an old order keeps the price paid |
| items: title, sku, size, color | the product can be edited, deactivated or deleted |
| shippingAddress (all fields) | the user can edit or delete the saved address; we must know where it was sent |
| shippingFee | the zone fee can change |
| discount, coupon code / type / value | the coupon can be edited or deactivated |
| subtotal, total | computed from the prices of that moment (keeps "quote total = stored total") |

Kept as references on purpose (not snapshots): `userId` (owner), `items.variantId` (restock on cancel), `coupon.couponId` (release usage on cancel).
The cart is **not** a snapshot: it is an intention and always shows current prices.

## Invariants: where each one lives
**In the schema and indexes (the database is the last line of defence):**
- `users.email` unique; `variants.sku` unique; `variants { productId, size, color }` unique; `coupons.code` unique; `carts.userId` unique; `orders.orderNumber` unique.
- Active shipping zones never share a governorate: unique **partial** index (P4-T01).
- Enums: role, order status, payment method and status, coupon type, return status.
- Money fields are integers `>= 0` (variant price `> 0`); `variants.stock >= 0`; order item quantity is an integer `>= 1`; order items are non-empty.
- Snapshot fields are `immutable`.

**In services and transactions (rules a schema cannot express):**
- Stock deduction: one conditional atomic update per variant (`stock >= n`). Mongoose update validators are **off by default** (Mongoose docs, Validation), so the filter is the real guarantee, not `min: 0`.
- Order creation is one transaction: create the order, deduct stock, increase coupon `usedCount`, clear the cart.
- Coupon limit: conditional atomic update (`usedCount < usageLimit`); the quote only does a friendly read.
- Status transitions: conditional update on the current status plus a `statusHistory` entry.
- Ownership: the user id always comes from the verified token; foreign resources answer `404`.
- At least one active admin always exists; an admin cannot demote or deactivate themselves.
- One default address; maximum address count; one cart line per variant (conditional update).
- Totals are recomputed on the server; `expectedTotal` mismatch is rejected; `discount <= subtotal` so the total never goes negative.
- A line is purchasable only if variant, product and category are all active (checked in cart, quote and order).
- Every stock change writes one audit entry with a reason (the audit log is the stock ledger).
- `initial_stock` only once (the `initialStockSet` flag in the same atomic update), return window, return quantity not above what was bought.

## Brief entities that are not collections here
| Brief entity | Where it went |
|---|---|
| ProductImage | `products.images` array of URL strings (no upload in the MVP) |
| CartItem, OrderItem | embedded in Cart and Order |
| Shipment | embedded `shipment` object in Order (one shipment per order) |
| StockReservation, PaymentAttempt | **deferred** (no online payment); stock is deducted at order creation |
| ChatConversation | out of scope |
| Brand, Review, Wishlist, subcategory `parentId` | Phase 8 extras; added only if that phase is started |

## Scenario 01 on this model
> "Add 2 variants of a product with separate SKUs; buy one variant and verify only its stock changes."

1. Product "Sneaker" (one `products` document) with two `variants` documents: `SNK-42-BLK` and `SNK-43-WHT`, both with `stock: 0` at creation.
2. An inventory adjustment `initial_stock` sets `SNK-42-BLK` to 10 and `SNK-43-WHT` to 7 (one atomic update each, one audit entry each).
3. The customer adds `SNK-42-BLK` x1 to the cart (the cart stores only `variantId` and `quantity`).
4. Order creation, in one transaction: the order stores snapshots (sku, title, price, address); then **one** conditional update on the `SNK-42-BLK` document (`stock >= 1`, decrease by 1); the cart is cleared.
5. Result: `SNK-42-BLK` has 9; `SNK-43-WHT` is still 7 (its document was never touched); the Product document is unchanged.
