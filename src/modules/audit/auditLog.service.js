// The audit module's public door. Other modules call recordAudit to write an
// entry and never touch the AuditLog model, so the rules of the log (which
// fields, never edited) live in one place. Dependencies go one way: users,
// catalog, orders... import this file; this module imports none of them.
import mongoose from 'mongoose';
import { AUDIT_ENTITY_TYPES } from './auditLog.constants.js';
import { AuditLog } from './auditLog.model.js';

// The field that names a document of each entity type, for the list.
const ENTITY_NAME_FIELDS = Object.freeze({
  [AUDIT_ENTITY_TYPES.USER]: 'name',
  [AUDIT_ENTITY_TYPES.PRODUCT]: 'title',
  [AUDIT_ENTITY_TYPES.VARIANT]: 'sku',
  [AUDIT_ENTITY_TYPES.SHIPPING_ZONE]: 'name',
  [AUDIT_ENTITY_TYPES.COUPON]: 'code',
  [AUDIT_ENTITY_TYPES.ORDER]: 'orderNumber',
  [AUDIT_ENTITY_TYPES.RETURN_REQUEST]: 'orderNumber',
});

// Writes one entry. There is no update or delete function on purpose: the log
// is append-only.
//
// actor: the user who made the change (req.currentUser, loaded from the
// database), so the role saved is the real current role, never a value
// from the client.
//
// before/after hold only the changed business fields. Never a password
// hash, a token or any secret: admins read this log, and it is never deleted.
// reason (stock entries only, from STOCK_REASONS), note (staff free text) and
// meta (small context such as { change }) are optional.
//
// A failure is NOT swallowed: the error goes up to the caller, so a change
// that cannot be recorded is never reported as a success. Callers that change
// prices, stock, coupons, delivery fees or orders (catalog, coupons, shipping,
// orders) pass { session }, so the main change and this entry are saved
// together or not at all. The role and status changes of P2-T05 still write
// without a transaction (the gap accepted in docs/02-decisions.md, P2-T10).
export const recordAudit = async (entry, { session } = {}) => {
  const {
    actor,
    action,
    entityType,
    entityId,
    before,
    after,
    reason,
    note,
    meta,
  } = entry;

  const auditLog = new AuditLog({
    actorId: actor._id,
    actorRole: actor.role,
    action,
    entityType,
    entityId,
    before,
    after,
    reason,
    note,
    meta,
  });

  // save() takes the session option, so the same call works inside and
  // outside a transaction (session undefined = a normal write).
  return auditLog.save({ session });
};

// The names of the documents of one entity type, as a Map of id -> name.
// An entity type is the name of its model, so the model is taken from Mongoose's
// registry: this module still imports no business module. Names are read now,
// not stored in the entry, so a renamed product shows its new title.
const findNames = async (entityType, ids) => {
  const field = ENTITY_NAME_FIELDS[entityType];
  const documents = await mongoose
    .model(entityType)
    .find({ _id: { $in: ids } })
    .select(field)
    .lean();

  return new Map(
    documents.map((document) => [String(document._id), document[field]]),
  );
};

// Adds actorName and entityName to the entries of one page. One query for each
// entity type on the page (users include the actors), never one for each entry.
// null: the document no longer exists.
const addNames = async (auditLogs) => {
  const idsByType = new Map();
  const want = (entityType, id) => {
    if (!idsByType.has(entityType)) idsByType.set(entityType, []);
    idsByType.get(entityType).push(id);
  };
  for (const { actorId, entityType, entityId } of auditLogs) {
    want(AUDIT_ENTITY_TYPES.USER, actorId);
    want(entityType, entityId);
  }

  const namesByType = new Map(
    await Promise.all(
      [...idsByType].map(async ([entityType, ids]) => [
        entityType,
        await findNames(entityType, ids),
      ]),
    ),
  );
  const getName = (entityType, id) =>
    namesByType.get(entityType).get(String(id)) ?? null;

  return auditLogs.map((auditLog) => ({
    ...auditLog.toJSON(),
    actorName: getName(AUDIT_ENTITY_TYPES.USER, auditLog.actorId),
    entityName: getName(auditLog.entityType, auditLog.entityId),
  }));
};

// One page of entries plus the total for the same filter (same convention as
// listUsers). Returns data only; the controller builds the HTTP "meta".
export const listAuditLogs = async (query) => {
  const { entityType, entityId, actorId, action, from, to, page, limit } =
    query;

  // Keys are added only when the filter is used.
  const filter = {};
  if (entityType) filter.entityType = entityType;
  if (entityId) filter.entityId = entityId;
  if (actorId) filter.actorId = actorId;
  if (action) filter.action = action;

  // Date range on createdAt, both ends inclusive. Zod already turned them
  // into Date objects and checked that from is not after to.
  if (from || to) {
    filter.createdAt = {};
    if (from) filter.createdAt.$gte = from;
    if (to) filter.createdAt.$lte = to;
  }

  const skip = (page - 1) * limit;

  // Newest first; _id breaks ties so pages never repeat or skip an entry.
  const [auditLogs, total] = await Promise.all([
    AuditLog.find(filter).sort('-createdAt -_id').skip(skip).limit(limit),
    AuditLog.countDocuments(filter),
  ]);

  return { auditLogs: await addNames(auditLogs), total };
};
