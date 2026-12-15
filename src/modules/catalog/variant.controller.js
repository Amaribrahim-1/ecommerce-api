import { createVariant, updateVariant } from './variant.service.js';
import { sendSuccess } from '../../common/http/sendSuccess.js';

// HTTP in and out only: read the validated request, call the service, send
// the response. The rules live in variant.service.js.
// The actor (req.currentUser, loaded by authenticate) is passed first for the
// audit entry; it is never taken from the request body. params.id is the
// product.

export const createVariantController = async (req, res) => {
  const createdVariant = await createVariant(
    req.currentUser,
    req.validated.params.id,
    req.validated.body,
  );

  sendSuccess(res, 201, { variant: createdVariant });
};

export const updateVariantController = async (req, res) => {
  const updatedVariant = await updateVariant(
    req.currentUser,
    req.validated.params.id,
    req.validated.params.variantId,
    req.validated.body,
  );

  sendSuccess(res, 200, { variant: updatedVariant });
};
