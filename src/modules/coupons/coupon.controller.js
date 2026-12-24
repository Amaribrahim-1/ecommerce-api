import { buildPaginationMeta } from '../../common/http/buildPaginationMeta.js';
import { sendSuccess } from '../../common/http/sendSuccess.js';
import {
  createCoupon,
  getCoupon,
  listCoupons,
  updateCoupon,
} from './coupon.service.js';

// HTTP in and out only: read the validated request, call the service, send
// the response. The rules live in coupon.service.js.

// The actor (req.currentUser, loaded by authenticate) is passed for the audit
// entry; it is never taken from the request body.
export const createCouponController = async (req, res) => {
  const coupon = await createCoupon(req.currentUser, req.validated.body);
  sendSuccess(res, 201, { coupon });
};

export const listCouponsController = async (req, res) => {
  const { coupons, total } = await listCoupons(req.validated.query);
  const meta = buildPaginationMeta({ ...req.validated.query, total });

  sendSuccess(res, 200, { coupons }, meta);
};

export const getCouponController = async (req, res) => {
  const coupon = await getCoupon(req.validated.params.id);
  sendSuccess(res, 200, { coupon });
};

export const updateCouponController = async (req, res) => {
  const coupon = await updateCoupon(
    req.currentUser,
    req.validated.params.id,
    req.validated.body,
  );
  sendSuccess(res, 200, { coupon });
};
