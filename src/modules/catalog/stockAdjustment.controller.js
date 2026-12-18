import { adjustStock } from './stockAdjustment.service.js';
import { sendSuccess } from '../../common/http/sendSuccess.js';

// HTTP in and out only. The rules live in stockAdjustment.service.js.
// The actor (req.currentUser, loaded by authenticate) is passed first for the
// audit entry; it is never taken from the request body.
// 200, not 201: no adjustment document is created (the entry lives in the
// audit log); the answer is the variant with its new stock.
export const createStockAdjustmentController = async (req, res) => {
  const variant = await adjustStock(
    req.currentUser,
    req.validated.params.variantId,
    req.validated.body,
  );

  sendSuccess(res, 200, { variant });
};
