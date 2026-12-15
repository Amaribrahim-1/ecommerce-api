// The only place where audit action names and entity types are written. The
// AuditLog schema (enum), the list filter (z.enum) and every module that
// records a change read them from here, so a typo becomes an undefined
// property instead of a silently wrong string stored forever.
//
// Naming: "<entity>.<what happened>", so the name says what it is about
// (user.status_changed and a later order.status_changed never mix).
// Each later task adds its own actions here (P3-T05: variant.stock_adjusted,
// ...):
// only what is used today, like the User fields.
export const AUDIT_ACTIONS = Object.freeze({
  USER_ROLE_CHANGED: 'user.role_changed',
  USER_STATUS_CHANGED: 'user.status_changed',
  PRODUCT_CREATED: 'product.created',
  PRODUCT_DELETED: 'product.deleted',
  VARIANT_CREATED: 'variant.created',
  VARIANT_PRICE_CHANGED: 'variant.price_changed',
});

// The model name of the changed document. entityType + entityId together point
// to one document in any collection (a polymorphic reference).
export const AUDIT_ENTITY_TYPES = Object.freeze({
  USER: 'User',
  PRODUCT: 'Product',
  VARIANT: 'Variant',
});
