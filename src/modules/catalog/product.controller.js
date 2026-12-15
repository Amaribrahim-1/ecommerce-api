import { createProduct } from './product.service.js';
import { sendSuccess } from '../../common/http/sendSuccess.js';

// HTTP in and out only: read the validated request, call the service, send
// the response. The rules live in product.service.js.

// The actor (req.currentUser, loaded by authenticate) is passed for the audit
// entry; it is never taken from the request body.
export const createProductController = async (req, res) => {
  const { product, variants } = await createProduct(
    req.currentUser,
    req.validated.body,
  );
  sendSuccess(res, 201, { product, variants });
};
