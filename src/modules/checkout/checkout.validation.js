import { z } from 'zod';
import { objectIdSchema } from '../../common/validators/objectIdSchema.js';

// POST /checkout/quote. The address is the only thing the client chooses.
// Unknown keys (total, shippingFee, userId, ...) are stripped by z.object:
// every amount is computed on the server and the user comes from the token.
// Whether the address belongs to this customer is checked in the service.
export const quoteSchema = z.object({ addressId: objectIdSchema });
