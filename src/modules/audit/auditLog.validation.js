import { z } from 'zod';
import { isoDateTime } from '../../common/validators/isoDateTime.js';
import { paginationSchema } from '../../common/validators/paginationSchema.js';
import { objectIdSchema } from '../../common/validators/objectIdSchema.js';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from './auditLog.constants.js';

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
    from: isoDateTime('from').optional(),
    to: isoDateTime('to').optional(),
  })
  // A range that ends before it starts is a client mistake, not an empty page.
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    error: 'from must not be after to',
    path: ['from'],
  });
