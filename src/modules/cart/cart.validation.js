import { z } from 'zod';
import { objectIdSchema } from '../../common/validators/objectIdSchema.js';
import { CART_ITEM_QUANTITY_MAX } from './cart.constants.js';

// The same rule for adding and for changing a quantity. z.int() refuses 1.5
// and "2" (no coercion: JSON has a number type). 0 is refused, not read as
// "remove the line": removing has its own endpoint.
const quantitySchema = z
  .int({
    error: (issue) =>
      issue.input === undefined
        ? 'Quantity is required'
        : 'Quantity must be a whole number',
  })
  .min(1, { error: 'Quantity must be at least 1' })
  .max(CART_ITEM_QUANTITY_MAX, {
    error: `Quantity must be at most ${CART_ITEM_QUANTITY_MAX}`,
  });

// POST /cart/items. Unknown keys (userId, price, ...) are stripped by
// z.object: the user comes from the token and the price from the catalog.
// - quantity: how many to add, not the final quantity of the line.
// Whether the variant can be bought, and whether the line's new total fits the
// stock and the maximum, is checked in the service: it needs the database.
export const addCartItemSchema = z.object({
  variantId: objectIdSchema,
  quantity: quantitySchema,
});

// PATCH /cart/items/:variantId. Here quantity is the final quantity of the
// line, so the maximum is fully checked by this schema; the stock is still
// checked in the service.
export const updateCartItemSchema = z.object({ quantity: quantitySchema });

// /cart/items/:variantId. The key must match the param name in the route. The
// variant id is enough to name a line: a cart has one line per variant.
export const cartItemParamsSchema = z.object({ variantId: objectIdSchema });
