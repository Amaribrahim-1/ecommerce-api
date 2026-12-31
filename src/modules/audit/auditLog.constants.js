// The only place where audit action names and entity types are written. The
// AuditLog schema (enum), the list filter (z.enum) and every module that
// records a change read them from here, so a typo becomes an undefined
// property instead of a silently wrong string stored forever.
//
// Naming: "<entity>.<what happened>", so the name says what it is about
// (user.status_changed and order.status_changed never mix).
// Each later task adds its own actions here: only what is used today, like the
// User fields.
export const AUDIT_ACTIONS = Object.freeze({
  USER_ROLE_CHANGED: 'user.role_changed',
  USER_STATUS_CHANGED: 'user.status_changed',
  PRODUCT_CREATED: 'product.created',
  PRODUCT_DELETED: 'product.deleted',
  VARIANT_CREATED: 'variant.created',
  VARIANT_PRICE_CHANGED: 'variant.price_changed',
  VARIANT_STOCK_ADJUSTED: 'variant.stock_adjusted',
  SHIPPING_ZONE_CREATED: 'shipping_zone.created',
  SHIPPING_ZONE_FEE_CHANGED: 'shipping_zone.fee_changed',
  SHIPPING_ZONE_DELETED: 'shipping_zone.deleted',
  COUPON_CREATED: 'coupon.created',
  COUPON_CHANGED: 'coupon.changed',
  ORDER_STATUS_CHANGED: 'order.status_changed',
  ORDER_PAYMENT_STATUS_CHANGED: 'order.payment_status_changed',
  RETURN_REQUEST_STATUS_CHANGED: 'return_request.status_changed',
  RETURN_REQUEST_REFUND_STATUS_CHANGED: 'return_request.refund_status_changed',
});

// The model name of the changed document. entityType + entityId together point
// to one document in any collection (a polymorphic reference).
export const AUDIT_ENTITY_TYPES = Object.freeze({
  USER: 'User',
  PRODUCT: 'Product',
  VARIANT: 'Variant',
  SHIPPING_ZONE: 'ShippingZone',
  COUPON: 'Coupon',
  ORDER: 'Order',
  RETURN_REQUEST: 'ReturnRequest',
});

// Why a stock change happened. The audit log is the stock ledger (P1-T08), so
// every stock entry carries one of the STOCK_REASONS. They live here, not in
// catalog, because the AuditLog schema needs them for its enum and audit imports
// no business module.

// The reasons a staff member may send in a stock adjustment.
export const MANUAL_STOCK_REASONS = Object.freeze({
  INITIAL_STOCK: 'initial_stock',
  RESTOCK: 'restock',
  DAMAGED: 'damaged',
  LOST: 'lost',
  CORRECTION: 'correction',
});

// Every reason, with the ones only the order code writes. A request body must
// never accept those: staff could write a sale, or a cancellation, that has no
// order.
export const STOCK_REASONS = Object.freeze({
  ...MANUAL_STOCK_REASONS,
  ORDER_PLACED: 'order_placed',
  ORDER_CANCELLED: 'order_cancelled',
  RETURN_RECEIVED: 'return_received',
});

// Longest free-text note a staff member can attach to an entry. Shared by the
// AuditLog schema and the Zod schemas. A practical limit, not a documented
// rule.
export const AUDIT_NOTE_MAX = 500;
