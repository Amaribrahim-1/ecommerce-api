import { z } from 'zod';
import { objectIdSchema } from '../../common/validators/objectIdSchema.js';
import { optionalText } from '../../common/validators/optionalText.js';
import {
  AUDIT_NOTE_MAX,
  MANUAL_STOCK_REASONS,
} from '../audit/auditLog.constants.js';

// /admin/variants/:variantId/stock-adjustments. The key matches the route
// param.
export const stockAdjustmentParamsSchema = z.object({
  variantId: objectIdSchema,
});

// POST /admin/variants/:variantId/stock-adjustments.
// - change: a whole number of units, positive (stock comes in) or negative
//   (stock goes out). z.int() refuses 1.5 and "20" (no coercion: JSON has a
//   number type). 0 changes nothing, so it is a client mistake, not a no-op.
//   JSON has no "+20" (RFC 8259, section 6): express.json() refuses such a
//   body before it reaches this schema.
// - reason: one of the manual stock reasons. order_placed and order_cancelled
//   are refused: only an order writes them.
// - note: optional free text; "" is not stored.
// - initial_stock brings the first units in, so its change must be positive.
//   A rule between two fields, so it is a .refine on the whole object, with
//   path pointing at change. Zod skips it while any field has a type error
//   (Zod docs, "Refinements", "when"), so a client may fix those first and
//   see this one on the next try. Accepted: it never lets a bad body through.
// Whether the stock is enough, and whether the initial stock was already set,
// is NOT checked here: only the database can answer that at the moment of the
// write (see stockAdjustment.service.js).
export const createStockAdjustmentSchema = z
  .object({
    change: z
      .int({
        error: (issue) =>
          issue.input === undefined
            ? 'Change is required'
            : 'Change must be a whole number of units',
      })
      .refine((value) => value !== 0, { error: 'Change cannot be 0' }),
    reason: z.enum(MANUAL_STOCK_REASONS, {
      error: (issue) =>
        issue.input === undefined
          ? 'Reason is required'
          : `Reason must be one of: ${Object.values(MANUAL_STOCK_REASONS).join(', ')}`,
    }),
    note: optionalText('Note', AUDIT_NOTE_MAX),
  })
  .refine(
    (data) =>
      data.reason !== MANUAL_STOCK_REASONS.INITIAL_STOCK || data.change > 0,
    { error: 'Initial stock must be a positive change', path: ['change'] },
  );
