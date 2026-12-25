// Business rules of delivery addresses (P2-T09). Addresses are embedded in the
// User document, so every function receives the user loaded by authenticate
// (req.currentUser), changes its addresses array in memory, and saves the
// user. save() runs every schema validator on the whole array (maximum count,
// one default); update operators such as $push/$pull would not (Mongoose
// docs, validation.md, "Update Validators Only Run For Some Operations").
//
// Known limitation (accepted): two requests from the same user at the same
// moment both read the same array (check-then-act), so the maximum or the
// "first address is default" rule can be broken. One user racing themselves,
// small harm; see docs/02-decisions.md.
import { AppError } from '../../common/errors/AppError.js';
import { ADDRESSES_MAX } from './user.constants.js';

// Ownership: the address is looked up only inside this user's own array, so
// another user's address id is simply not found. "Not found" and "not yours"
// give the same 404, which never reveals that the id exists. Also used by
// checkout, to find the address an order goes to.
export const findAddressOrThrow = (user, addressId) => {
  const address = user.addresses.id(addressId);
  if (!address) {
    throw new AppError('Address not found', 404);
  }
  return address;
};

export const addAddress = async (user, addressData) => {
  if (user.addresses.length >= ADDRESSES_MAX) {
    throw new AppError(`You can save at most ${ADDRESSES_MAX} addresses`, 409);
  }

  const newAddress = {
    ...addressData,
    isDefault: user.addresses.length === 0,
  };

  user.addresses.push(newAddress);
  await user.save();

  // push() stores a new subdocument (with its own _id), not newAddress
  // itself, so the saved one is read back from the array.
  return user.addresses.at(-1);
};

export const updateAddress = async (user, addressId, changes) => {
  const address = findAddressOrThrow(user, addressId);
  const { isDefault, ...fields } = changes;

  // Zod has already kept only the allowed keys. null means "remove this
  // field" (only apartment and notes accept it); setting a path to undefined
  // makes Mongoose remove it ($unset) on save.
  for (const [key, value] of Object.entries(fields)) {
    address.set(key, value === null ? undefined : value);
  }

  // isDefault can only be true (Zod). The chosen address becomes the default
  // and every other one stops being it, in the same save, so the
  // "one default" validator in the model always sees a valid array.
  // id() returns the same object that is in the array, so === finds it.
  if (isDefault) {
    for (const item of user.addresses) {
      item.isDefault = item === address;
    }
  }

  await user.save();
  return address;
};

export const deleteAddress = async (user, addressId) => {
  const address = findAddressOrThrow(user, addressId);
  const wasDefault = address.isDefault;

  // Removes the subdocument from the array in memory only (same as
  // user.addresses.pull(address._id)); the database changes on save().
  address.deleteOne();

  // Deleting the default promotes the oldest remaining address (the array is
  // in insertion order), so a user with addresses always has a default.
  if (wasDefault && user.addresses.length > 0) {
    user.addresses[0].isDefault = true;
  }

  await user.save();

  // The remaining addresses: the default may have moved, so the client gets
  // the new state without a second GET.
  return user.addresses;
};
