// The demo accounts: one of each staff role, and a few customers with addresses.
import { register } from '../../src/modules/auth/auth.service.js';
import { registerSchema } from '../../src/modules/auth/auth.validation.js';
import { addAddress } from '../../src/modules/users/address.service.js';
import { createAddressSchema } from '../../src/modules/users/address.validation.js';
import { verifyPassword } from '../../src/modules/users/password.service.js';
import { User } from '../../src/modules/users/user.model.js';
import { createStaffUser } from '../../src/modules/users/user.service.js';
import { createStaffUserSchema } from '../../src/modules/users/user.validation.js';
import { runAt } from './clock.js';
import { CUSTOMERS, STAFF, STORE_OPENED_DAYS_AGO } from './data.js';

// Every add... function of the seed answers true when it added something, and
// false when everything was already there. The caller counts them.

const addStaffMember = async (data, password) => {
  if (await User.exists({ email: data.email })) return false;

  await createStaffUser(createStaffUserSchema.parse({ ...data, password }));
  return true;
};

// The account and its addresses are separate saves, so a run can stop between
// them. The label tells which addresses are still missing.
const addCustomer = async ({ addresses, ...data }, password) => {
  let user = await User.findOne({ email: data.email });
  const isNew = !user;
  if (isNew) {
    const input = { ...data, password, passwordConfirmation: password };
    ({ user } = await register(registerSchema.parse(input)));
  }

  const missingAddresses = addresses.filter(
    ({ label }) => !user.addresses.some((address) => address.label === label),
  );
  for (const address of missingAddresses) {
    const input = { recipientName: data.name, phone: data.phone, ...address };
    await addAddress(user, createAddressSchema.parse(input));
  }

  return isNew || missingAddresses.length > 0;
};

// The first staff member is saved before everything else of the seed: its date is
// how a later run finds out when the first one started (findSeededAt).
export const addAccounts = async (password, timeAgo) => {
  const added = [];
  for (const data of STAFF) {
    added.push(
      await runAt(timeAgo(STORE_OPENED_DAYS_AGO), () =>
        addStaffMember(data, password),
      ),
    );
  }
  for (const data of CUSTOMERS) {
    added.push(
      await runAt(timeAgo(data.joinedDaysAgo), () =>
        addCustomer(data, password),
      ),
    );
  }
  return added;
};

// Can this account log in with this password? The seed never changes the password
// of an account that exists, so the one in .env may be a different one.
export const hasPassword = async (email, password) => {
  const user = await User.findOne({ email }).select('+passwordHash');
  return verifyPassword(password, user.passwordHash);
};
