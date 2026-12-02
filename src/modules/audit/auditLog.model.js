import mongoose from 'mongoose';
import { ROLES } from '../../common/constants/roles.js';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from './auditLog.constants.js';

// One entry = one change: who did what, to which document, from what to what,
// and when. Append-only: entries are created by recordAudit (auditLog.service.js)
// and never changed. Every field is immutable, so even a later update query
// cannot rewrite history (Mongoose ignores changes to immutable paths).
const auditLogSchema = new mongoose.Schema(
  {
    // Who made the change. A ref, so a report could populate the actor later.
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true,
    },
    // A copy of the actor's role at that moment: the role can change later,
    // and the log must still say "an order operator did this".
    actorRole: {
      type: String,
      required: true,
      enum: Object.values(ROLES),
      immutable: true,
    },
    action: {
      type: String,
      required: true,
      enum: Object.values(AUDIT_ACTIONS),
      immutable: true,
    },
    // Which collection entityId belongs to. Not a Mongoose ref: it can point
    // to a User, a Variant, an Order..., so it is never populated.
    entityType: {
      type: String,
      required: true,
      enum: Object.values(AUDIT_ENTITY_TYPES),
      immutable: true,
    },
    entityId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      immutable: true,
    },
    // Only the changed fields, for example { role: 'customer' } and
    // { role: 'order_operator' }. Mixed: the shape depends on the action.
    // Empty for actions that have no "before" (a creation, later).
    before: { type: mongoose.Schema.Types.Mixed, immutable: true },
    after: { type: mongoose.Schema.Types.Mixed, immutable: true },
    // Why the change was made. Optional free text for now; stock changes
    // (P3-T05) will make it a fixed list, required for them.
    reason: { type: String, trim: true, immutable: true },
  },
  {
    // createdAt only: an entry is never updated, so updatedAt has no meaning.
    // Mongoose sets createdAt itself and never lets it change.
    timestamps: { createdAt: true, updatedAt: false },
    // No __v: it only protects updates done with save(), and there are none.
    versionKey: false,
  },
);

// The lookups of GET /admin/audit-logs (docs/design/data-model.md):
// - the history of one document ("everything that happened to this user"),
// - the activity of one person ("everything this operator did"),
// - the newest entries with no filter, or by date range.
// Each one ends with createdAt: -1, _id: -1, exactly the list's sort
// (-createdAt -_id). MongoDB uses an index for a sort only when the sort keys
// appear in it in the same order (after equality filters on the keys before
// them); without _id here, every list would be sorted in memory, and the log
// only grows (MongoDB Manual, "Use Indexes to Sort Query Results").
// Filtering by action alone has no index of its own (accepted: it walks the
// createdAt index, and the admin usually adds an entity or a date range).
auditLogSchema.index({ entityType: 1, entityId: 1, createdAt: -1, _id: -1 });
auditLogSchema.index({ actorId: 1, createdAt: -1, _id: -1 });
auditLogSchema.index({ createdAt: -1, _id: -1 });

export const AuditLog = mongoose.model('AuditLog', auditLogSchema);
