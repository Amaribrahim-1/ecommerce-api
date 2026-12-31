# ERD (Entity Relationship Diagram)

Status: final for the MVP (P1-T08, reviewed 2026-11-24). The details of each entity are in `data-model.md`. Order, payment, return and refund states are drawn in `order-state-machine.md`. Compared field by field with the Mongoose schemas in P7-T06 (2026-12-31).

Tool: Mermaid (plain text in git, renders in VS Code and GitHub).

## Rules used to choose embed vs reference
Sources: MongoDB Manual (Embedded Data, Reference Data, Atomicity, Data Modeling Best Practices).

Ask these questions for every relationship:
1. Is the child always read together with the parent? Leans to **embed**.
2. Is the child count bounded and small? If it can grow without limit, **reference**.
3. Is the child queried on its own? **Reference**.
4. Does the child change often and must stay one single truth? **Reference**.
5. Must the child change atomically with the parent? **Embed**.
6. Is the child a snapshot of a moment in time (for example an order line)? **Embed**, as a frozen copy.

## Diagram
Legend: `PK` primary key, `UK` unique, `FK` reference to another collection. Embedded children are marked in the relationship label. Solid line = stored link (embedded or `ObjectId` reference). Dashed line = no stored foreign key (matched by value, or a polymorphic link). `optional` = the field may be absent; the others always have a value. `__v`, which Mongoose adds to every collection except the audit log, is not drawn.

MongoDB does not check references. A product and its variants can be deleted for good, so a cart line, an order item, a returned item or an audit entry may point to one that no longer exists (`o|` in the diagram). That is why orders and return requests keep copies of the texts.

```mermaid
erDiagram
    USER ||--o{ ADDRESS : "embeds (max 10)"
    USER ||--o{ AUDIT_LOG : "acts (ref actorId)"
    CATEGORY ||--o{ PRODUCT : "has (ref categoryId)"
    PRODUCT ||--|{ VARIANT : "has (ref productId)"
    PRODUCT ||--o{ PRODUCT_ATTRIBUTE : "embeds (max 20)"
    USER ||--o| CART : "owns (unique userId)"
    CART ||--o{ CART_ITEM : "embeds (max 50)"
    CART_ITEM }o--o| VARIANT : "refs variantId"
    USER ||--o{ ORDER : "places (ref userId)"
    USER |o--o{ ORDER : "staff refs (statusHistory.by, cancelledBy, paymentConfirmedBy)"
    ORDER ||--|{ ORDER_ITEM : "embeds (snapshots, max 50)"
    ORDER_ITEM }o--o| VARIANT : "refs variantId (for restock)"
    ORDER_ITEM }o--o| PRODUCT : "refs productId (trace only)"
    ORDER }o--o| COUPON : "refs couponId + snapshot"
    ORDER ||--o{ RETURN_REQUEST : "has (ref orderId, one open at a time)"
    USER ||--o{ RETURN_REQUEST : "requests (ref userId)"
    USER |o--o{ RETURN_REQUEST : "staff refs (statusHistory.by)"
    RETURN_REQUEST ||--|{ RETURN_ITEM : "embeds (snapshots)"
    RETURN_ITEM }o--o| VARIANT : "refs variantId"
    SHIPPING_ZONE |o..o{ ADDRESS : "matches by governorate, one active zone (no FK)"
    AUDIT_LOG }o..o| VARIANT : "entityType + entityId (also User, Product, ShippingZone, Coupon, Order, ReturnRequest)"

    USER {
        ObjectId _id PK
        string name
        string email UK
        string phone
        string passwordHash "never returned"
        string role "admin | catalog_manager | order_operator | customer"
        boolean isActive
        date passwordChangedAt "optional"
        string resetTokenHash "optional, sparse index"
        date resetTokenExpiresAt "optional"
        date createdAt
        date updatedAt
    }
    ADDRESS {
        ObjectId _id PK
        string label
        string recipientName
        string phone
        string governorate "one of 27 codes"
        string city
        string street
        string building
        string apartment "optional"
        string notes "optional"
        boolean isDefault
    }
    AUDIT_LOG {
        ObjectId _id PK
        ObjectId actorId FK
        string actorRole "snapshot"
        string action "entity.what_happened, 16 values"
        string entityType "User | Product | Variant | ShippingZone | Coupon | Order | ReturnRequest"
        ObjectId entityId "any of the collections above"
        mixed before "optional"
        mixed after "optional"
        string reason "stock entries only: initial_stock | restock | damaged | lost | correction | order_placed | order_cancelled"
        string note "optional"
        mixed meta "optional, for example change, orderId"
        date createdAt
    }
    CATEGORY {
        ObjectId _id PK
        string name UK "case-insensitive"
        string slug UK
        string description "optional"
        boolean isActive
        date createdAt
        date updatedAt
    }
    PRODUCT {
        ObjectId _id PK
        string title "search index"
        string slug UK
        string description "optional"
        ObjectId categoryId FK
        string[] images "URLs, max 10"
        boolean isActive
        date createdAt
        date updatedAt
    }
    PRODUCT_ATTRIBUTE {
        string name
        string value
    }
    VARIANT {
        ObjectId _id PK
        ObjectId productId FK "unique together with size and color"
        string sku UK
        string size "optional"
        string color "optional"
        int price "piasters, > 0"
        int stock "min 0, default 0"
        boolean initialStockSet
        boolean isActive
        date createdAt
        date updatedAt
    }
    CART {
        ObjectId _id PK
        ObjectId userId FK, UK
        date createdAt
        date updatedAt
    }
    CART_ITEM {
        ObjectId variantId FK
        int quantity "1 to 10, no price stored"
    }
    COUPON {
        ObjectId _id PK
        string code UK "uppercase"
        string type "percent | fixed"
        int value "1 to 100, or piasters"
        int maxDiscount "optional, percent only"
        int minSubtotal "piasters, default 0"
        date startsAt
        date expiresAt
        int usageLimit "optional, absent = unlimited"
        int usedCount "server managed"
        boolean isActive
        date createdAt
        date updatedAt
    }
    SHIPPING_ZONE {
        ObjectId _id PK
        string name UK "case-insensitive"
        string[] governorates "unique among active zones"
        int fee "piasters, 0 = free"
        boolean isActive
        date createdAt
        date updatedAt
    }
    ORDER {
        ObjectId _id PK
        string orderNumber UK
        ObjectId userId FK
        object shippingAddress "snapshot: recipientName, phone, governorate, city, street, building, apartment, notes"
        int subtotal "snapshot"
        int discount "snapshot, not above the subtotal"
        int shippingFee "snapshot"
        int total "snapshot"
        string currency "EGP"
        object coupon "null, or couponId ref + code, type, value snapshot"
        string status "pending | accepted | packing | shipped | delivered | cancelled"
        string paymentMethod "cod"
        string paymentStatus "pending | paid | voided"
        date paidAt "optional"
        ObjectId paymentConfirmedBy FK "optional"
        array statusHistory "embedded: status, at, by, byRole, note"
        object shipment "optional: carrier, trackingNote, shippedAt, deliveredAt"
        object cancellation "optional: cancelledAt, cancelledBy, cancelledByRole, reason"
        date createdAt
        date updatedAt
    }
    ORDER_ITEM {
        ObjectId productId FK "trace only"
        ObjectId variantId FK "needed to restock"
        string sku "snapshot"
        string title "snapshot"
        string size "snapshot, optional"
        string color "snapshot, optional"
        int unitPrice "snapshot"
        int quantity
        int lineTotal "snapshot"
    }
    RETURN_REQUEST {
        ObjectId _id PK
        ObjectId orderId FK
        string orderNumber "snapshot"
        int numberInOrder "1, 2, ... unique together with orderId"
        ObjectId userId FK
        string reason "written by the customer"
        string status "requested | approved | rejected | received"
        string rejectionReason "optional, written by staff"
        string refundStatus "not_required | pending | refunded_manually"
        array statusHistory "embedded: status, at, by, byRole"
        date createdAt
        date updatedAt
    }
    RETURN_ITEM {
        ObjectId variantId FK
        string sku "snapshot"
        string title "snapshot"
        string size "snapshot, optional"
        string color "snapshot, optional"
        int quantity
    }
```
