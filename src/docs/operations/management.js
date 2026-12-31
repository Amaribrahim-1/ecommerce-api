import { ROLES } from '../../common/constants/roles.js';
import { idParamsSchema } from '../../common/validators/objectIdSchema.js';
import { listAuditLogsQuerySchema } from '../../modules/audit/auditLog.validation.js';
import {
  createCouponSchema,
  listCouponsQuerySchema,
  updateCouponSchema,
} from '../../modules/coupons/coupon.validation.js';
import {
  lowStockQuerySchema,
  salesReportQuerySchema,
} from '../../modules/reports/report.validation.js';
import {
  createShippingZoneSchema,
  listShippingZonesQuerySchema,
  updateShippingZoneSchema,
} from '../../modules/shipping/shippingZone.validation.js';
import {
  auditLog,
  coupon,
  lowStockRow,
  meta,
  salesReport,
  shippingZone,
} from '../examples.js';
import { operation } from '../operation.js';

const ADMIN = [ROLES.ADMIN];
const CATALOG_STAFF = [ROLES.ADMIN, ROLES.CATALOG_MANAGER];

const ZONE_CONFLICT =
  'The name is used, or a governorate is already in another active zone';

export const managementOperations = [
  operation('get', '/admin/shipping-zones', {
    tag: 'Admin: shipping',
    summary: 'List the shipping zones',
    roles: ADMIN,
    query: listShippingZonesQuerySchema,
    data: { shippingZones: [shippingZone] },
    meta,
  }),
  operation('post', '/admin/shipping-zones', {
    tag: 'Admin: shipping',
    summary: 'Create a shipping zone',
    description: 'fee is in piasters.',
    roles: ADMIN,
    body: createShippingZoneSchema,
    bodyExample: {
      name: 'Greater Cairo',
      governorates: ['cairo', 'giza', 'qalyubia'],
      fee: 5000,
    },
    status: 201,
    data: { shippingZone },
    errors: { 409: ZONE_CONFLICT },
  }),
  operation('get', '/admin/shipping-zones/:id', {
    tag: 'Admin: shipping',
    summary: 'Read one shipping zone',
    roles: ADMIN,
    params: idParamsSchema,
    data: { shippingZone },
    errors: { 404: 'Shipping zone not found' },
  }),
  operation('patch', '/admin/shipping-zones/:id', {
    tag: 'Admin: shipping',
    summary: 'Change, stop or restart a shipping zone',
    description: 'Send at least one field.',
    roles: ADMIN,
    params: idParamsSchema,
    body: updateShippingZoneSchema,
    bodyExample: { fee: 6000 },
    data: { shippingZone },
    errors: { 404: 'Shipping zone not found', 409: ZONE_CONFLICT },
  }),
  operation('delete', '/admin/shipping-zones/:id', {
    tag: 'Admin: shipping',
    summary: 'Delete a shipping zone',
    roles: ADMIN,
    params: idParamsSchema,
    data: null,
    errors: { 404: 'Shipping zone not found' },
  }),
  operation('get', '/admin/coupons', {
    tag: 'Admin: coupons',
    summary: 'List the coupons',
    roles: ADMIN,
    query: listCouponsQuerySchema,
    data: { coupons: [coupon] },
    meta,
  }),
  operation('post', '/admin/coupons', {
    tag: 'Admin: coupons',
    summary: 'Create a coupon',
    description:
      'percent: value is 1 to 100 and maxDiscount is optional. fixed: value is in piasters. expiresAt is after startsAt and in the future.',
    roles: ADMIN,
    body: createCouponSchema,
    bodyExample: {
      code: 'SAVE10',
      type: 'percent',
      value: 10,
      maxDiscount: 20000,
      minSubtotal: 50000,
      usageLimit: 100,
      startsAt: '2027-01-01T00:00:00Z',
      expiresAt: '2030-12-31T23:59:59Z',
    },
    status: 201,
    data: { coupon },
    errors: { 409: 'A record with this code already exists' },
  }),
  operation('get', '/admin/coupons/:id', {
    tag: 'Admin: coupons',
    summary: 'Read one coupon',
    roles: ADMIN,
    params: idParamsSchema,
    data: { coupon },
    errors: { 404: 'Coupon not found' },
  }),
  operation('patch', '/admin/coupons/:id', {
    tag: 'Admin: coupons',
    summary: 'Change, stop or restart a coupon',
    description:
      'Send at least one field. code and type cannot change. null removes maxDiscount or usageLimit.',
    roles: ADMIN,
    params: idParamsSchema,
    body: updateCouponSchema,
    bodyExample: { isActive: false },
    data: { coupon },
    errors: {
      404: 'Coupon not found',
      409: 'The coupon was already used, so this field or limit cannot change',
    },
  }),
  operation('get', '/admin/audit-logs', {
    tag: 'Admin: audit and reports',
    summary: 'Who changed what, newest first',
    roles: ADMIN,
    query: listAuditLogsQuerySchema,
    data: { auditLogs: [auditLog] },
    meta,
  }),
  operation('get', '/admin/reports/sales', {
    tag: 'Admin: audit and reports',
    summary: 'Sales of the orders placed in a period',
    description:
      'revenue counts delivered and paid orders, less the refunds made on them.',
    roles: ADMIN,
    query: salesReportQuerySchema,
    data: { report: salesReport },
  }),
  operation('get', '/admin/reports/low-stock', {
    tag: 'Admin: audit and reports',
    summary: 'Variants with little stock left',
    roles: CATALOG_STAFF,
    query: lowStockQuerySchema,
    data: { variants: [lowStockRow] },
    meta,
  }),
];
