import { z } from 'zod';
import { paginationSchema } from '../../common/validators/paginationSchema.js';
import { objectIdSchema } from '../../common/validators/objectIdSchema.js';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from './auditLog.constants.js';

// A full ISO 8601 date and time, for example 2026-12-02T10:00:00Z or
// 2026-12-02T12:00:00+02:00 (Cairo time with its offset). A plain date
// ("2026-12-02") is refused on purpose: as an end date it would mean
// midnight and silently drop the whole day. Turned into a Date for the query.
const dateTimeFromQuery = (label) =>
  z.iso
    .datetime({
      offset: true,
      error: `${label} must be an ISO date and time`,
    })
    .transform((value) => new Date(value));

// GET /admin/audit-logs. Every filter is optional and they combine (AND).
// Query values arrive as strings; the ids are checked as ObjectIds (400, never
// a CastError), the names against the same lists as the schema.
export const listAuditLogsQuerySchema = z
  .object({
    ...paginationSchema.shape,
    entityType: z
      .enum(AUDIT_ENTITY_TYPES, { error: 'Invalid entity type' })
      .optional(),
    entityId: objectIdSchema.optional(),
    actorId: objectIdSchema.optional(),
    action: z.enum(AUDIT_ACTIONS, { error: 'Invalid action' }).optional(),
    from: dateTimeFromQuery('from').optional(),
    to: dateTimeFromQuery('to').optional(),
  })
  // A range that ends before it starts is a client mistake, not an empty page.
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    error: 'from must not be after to',
    path: ['from'],
  });
