import { z } from 'zod';
import { objectIdSchema } from '../../common/validators/objectIdSchema.js';
import { CART_ITEM_QUANTITY_MAX } from './cart.constants.js';

// POST /cart/items. Unknown keys (userId, price, ...) are stripped by
// z.object: the user comes from the token and the price from the catalog.
// - quantity: how many to add, not the final quantity of the line. z.int()
//   refuses 1.5 and "2" (no coercion: JSON has a number type).
// Whether the variant can be bought, and whether the line's new total fits the
// stock and the maximum, is checked in the service: it needs the database.
export const addCartItemSchema = z.object({
  variantId: objectIdSchema,
  quantity: z
    .int({
      error: (issue) =>
        issue.input === undefined
          ? 'Quantity is required'
          : 'Quantity must be a whole number',
    })
    .min(1, { error: 'Quantity must be at least 1' })
    .max(CART_ITEM_QUANTITY_MAX, {
      error: `Quantity must be at most ${CART_ITEM_QUANTITY_MAX}`,
    }),
});
