// The audit module's public door. Other modules call recordAudit to write an
// entry and never touch the AuditLog model, so the rules of the log (which
// fields, never edited) live in one place. Dependencies go one way: users,
// catalog, orders... import this file; this module imports none of them.
import { AuditLog } from './auditLog.model.js';

// Writes one entry. There is no update or delete function on purpose: the log
// is append-only.
//
// actor: the user who made the change (req.currentUser, loaded from the
// database), so the role saved is the real current role, never a value
// from the client.
//
// before/after hold only the changed business fields. Never a password
// hash, a token or any secret: admins read this log, and it is never deleted.
//
// A failure is NOT swallowed: the error goes up to the caller, so a change
// that cannot be recorded is never reported as a success. Without a
// transaction the main change has already been written when this fails
// (accepted, rare; see docs/02-decisions.md). From P5-T02 the caller passes
// { session } and the main change and this entry are saved together or not
// at all.
export const recordAudit = async (entry, { session } = {}) => {
  const { actor, action, entityType, entityId, before, after, reason } = entry;

  const auditLog = new AuditLog({
    actorId: actor._id,
    actorRole: actor.role,
    action,
    entityType,
    entityId,
    before,
    after,
    reason,
  });

  // save() takes the session option, so the same call works inside and
  // outside a transaction (session undefined = a normal write).
  return auditLog.save({ session });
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

  return { auditLogs, total };
};
