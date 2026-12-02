import { sendSuccess } from '../../common/http/sendSuccess.js';
import { addAddress, deleteAddress, updateAddress } from './address.service.js';

// GET /users/me/addresses. No service call: authenticate has already loaded
// the user with its addresses, and there is no rule left to apply (same
// reasoning as getMe). No pagination: at most ADDRESSES_MAX items.
export const listMyAddressesController = (req, res) => {
  sendSuccess(res, 200, { addresses: req.currentUser.addresses });
};

// POST /users/me/addresses. The user comes from the verified token.
export const addMyAddressController = async (req, res) => {
  const address = await addAddress(req.currentUser, req.validated.body);
  sendSuccess(res, 201, { address });
};

// PATCH /users/me/addresses/:addressId.
export const updateMyAddressController = async (req, res) => {
  const address = await updateAddress(
    req.currentUser,
    req.validated.params.addressId,
    req.validated.body,
  );
  sendSuccess(res, 200, { address });
};

// DELETE /users/me/addresses/:addressId. 200 with the remaining addresses,
// not 204: deleting the default moves it to another address, and the client
// needs to see that.
export const deleteMyAddressController = async (req, res) => {
  const addresses = await deleteAddress(
    req.currentUser,
    req.validated.params.addressId,
  );
  sendSuccess(res, 200, { addresses });
};
