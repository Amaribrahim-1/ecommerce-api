import { ROLES } from '../../common/constants/roles.js';
import { idParamsSchema } from '../../common/validators/objectIdSchema.js';
import {
  addressIdParamsSchema,
  createAddressSchema,
  updateAddressSchema,
} from '../../modules/users/address.validation.js';
import {
  changeUserRoleSchema,
  changeUserStatusSchema,
  createStaffUserSchema,
  listUsersQuerySchema,
  updateMyProfileSchema,
} from '../../modules/users/user.validation.js';
import { address, meta, staffUser, user } from '../examples.js';
import { ANY_ACCOUNT, operation } from '../operation.js';

const CUSTOMER = [ROLES.CUSTOMER];
const ADMIN = [ROLES.ADMIN];

const newAddress = {
  label: 'Home',
  recipientName: 'Sara Ali',
  phone: '01012345678',
  governorate: 'cairo',
  city: 'Nasr City',
  street: '12 Abbas El Akkad',
  building: '4',
};

export const userOperations = [
  operation('get', '/users/me', {
    tag: 'My profile',
    summary: 'Read my profile',
    roles: ANY_ACCOUNT,
    data: { user: { ...user, addresses: [address] } },
  }),
  operation('patch', '/users/me', {
    tag: 'My profile',
    summary: 'Change my name or phone',
    description: 'Send at least one of the two.',
    roles: ANY_ACCOUNT,
    body: updateMyProfileSchema,
    bodyExample: { name: 'Sara A. Ali' },
    data: { user },
  }),
  operation('get', '/users/me/addresses', {
    tag: 'My addresses',
    summary: 'List my delivery addresses',
    roles: CUSTOMER,
    data: { addresses: [address] },
  }),
  operation('post', '/users/me/addresses', {
    tag: 'My addresses',
    summary: 'Add a delivery address',
    description: 'The first address becomes the default.',
    roles: CUSTOMER,
    body: createAddressSchema,
    bodyExample: newAddress,
    status: 201,
    data: { address },
    errors: { 409: 'The maximum number of addresses is reached' },
  }),
  operation('patch', '/users/me/addresses/:addressId', {
    tag: 'My addresses',
    summary: 'Change one of my addresses',
    description:
      'Send at least one field. null removes apartment or notes. isDefault: true moves the default here.',
    roles: CUSTOMER,
    params: addressIdParamsSchema,
    body: updateAddressSchema,
    bodyExample: { city: 'Heliopolis', isDefault: true },
    data: { address },
    errors: { 404: 'Address not found' },
  }),
  operation('delete', '/users/me/addresses/:addressId', {
    tag: 'My addresses',
    summary: 'Delete one of my addresses',
    description: 'Answers with the addresses that are left.',
    roles: CUSTOMER,
    params: addressIdParamsSchema,
    data: { addresses: [address] },
    errors: { 404: 'Address not found' },
  }),
  operation('post', '/admin/users', {
    tag: 'Admin: accounts',
    summary: 'Create a staff account',
    roles: ADMIN,
    body: createStaffUserSchema,
    bodyExample: {
      name: 'Omar Hassan',
      email: 'omar@example.com',
      phone: '01112345678',
      password: 'a-long-password',
      role: 'order_operator',
    },
    status: 201,
    data: { user: staffUser },
    errors: { 409: 'A record with this email already exists' },
  }),
  operation('get', '/admin/users', {
    tag: 'Admin: accounts',
    summary: 'List accounts',
    description:
      'email matches a part of the address. Send role or staff=true, not both.',
    roles: ADMIN,
    query: listUsersQuerySchema,
    data: { users: [staffUser] },
    meta,
  }),
  operation('patch', '/admin/users/:id/role', {
    tag: 'Admin: accounts',
    summary: 'Change the role of an account',
    roles: ADMIN,
    params: idParamsSchema,
    body: changeUserRoleSchema,
    bodyExample: { role: 'catalog_manager' },
    data: { user: staffUser },
    errors: {
      404: 'User not found',
      409: 'Your own account, the last active admin, a customer with orders, or the role is already set',
    },
  }),
  operation('patch', '/admin/users/:id/status', {
    tag: 'Admin: accounts',
    summary: 'Activate or deactivate an account',
    roles: ADMIN,
    params: idParamsSchema,
    body: changeUserStatusSchema,
    bodyExample: { isActive: false },
    data: { user: { ...staffUser, isActive: false } },
    errors: {
      404: 'User not found',
      409: 'Your own account, the last active admin, or the status is already set',
    },
  }),
];
