import mongoose from 'mongoose';
import { AppError } from '../../common/errors/AppError.js';
import { buildMergePatchUpdate } from '../../common/utils/buildMergePatchUpdate.js';
import { recordAudit } from '../audit/auditLog.service.js';
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
} from '../audit/auditLog.constants.js';
import {
  COUPON_LOCKED_AFTER_USE,
  COUPON_PERCENT_MAX,
  COUPON_STATUS_FILTERS,
  COUPON_TYPES,
} from './coupon.constants.js';
import { Coupon } from './coupon.model.js';

// POST /admin/coupons. data comes from createCouponSchema; usedCount (0) and
// isActive (true) are set by the schema defaults.
// No "is this code taken?" query first: two requests at the same moment would
// both see it free. The unique index refuses the second one, and the global
// error handler answers 409 ("A record with this code already exists."), so
// no try/catch is needed here.
// actor: req.currentUser, written to the audit log.
export const createCoupon = async (actor, data) => {
  // The coupon and its audit entry are saved together or not at all. Same
  // rules as createShippingZone: { session } on every write, one after the
  // other, no catch inside the callback (the throw is what aborts).
  return mongoose.connection.transaction(async (session) => {
    // create() needs the array form to accept options.
    const [coupon] = await Coupon.create([data], { session });

    // No "before": the coupon did not exist.
    await recordAudit(
      {
        actor,
        action: AUDIT_ACTIONS.COUPON_CREATED,
        entityType: AUDIT_ENTITY_TYPES.COUPON,
        entityId: coupon._id,
        after: {
          code: coupon.code,
          type: coupon.type,
          value: coupon.value,
          maxDiscount: coupon.maxDiscount,
          minSubtotal: coupon.minSubtotal,
          usageLimit: coupon.usageLimit,
          startsAt: coupon.startsAt,
          expiresAt: coupon.expiresAt,
        },
      },
      { session },
    );

    return coupon;
  });
};

// Turns ?status= into a MongoDB filter. No status = every coupon.
// "now" is read here, on each request: at the top of the file it would be read
// once, when the server starts, and no coupon would ever expire.
// expiresAt is the moment the coupon stops, so at that exact moment it is
// expired, never both. ensureCouponUsable follows the same rule.
const buildStatusFilter = (status) => {
  const now = new Date();

  // Working right now: not stopped by the admin, started, and not over. A
  // coupon that reached its usage limit still counts as active: a cancelled
  // order can free a use, and the real check is at checkout.
  if (status === COUPON_STATUS_FILTERS.ACTIVE) {
    return { isActive: true, startsAt: { $lte: now }, expiresAt: { $gt: now } };
  }
  // The date only, whether the admin stopped the coupon or not.
  if (status === COUPON_STATUS_FILTERS.EXPIRED) {
    return { expiresAt: { $lte: now } };
  }
  return {};
};

// One page of coupons plus the total for the same filter. Newest first, with
// _id as the tie-breaker (the convention of every staff list). Returns data
// only; the controller builds the "meta".
export const listCoupons = async ({ status, page, limit }) => {
  const filter = buildStatusFilter(status);
  const skip = (page - 1) * limit;

  const [coupons, total] = await Promise.all([
    Coupon.find(filter).sort('-createdAt -_id').skip(skip).limit(limit),
    Coupon.countDocuments(filter),
  ]);

  return { coupons, total };
};

// GET /admin/coupons/:id. A stopped or expired coupon is returned too.
// session: given by updateCoupon, so the read is part of its transaction.
export const getCoupon = async (id, { session } = {}) => {
  const coupon = await Coupon.findById(id, null, { session });
  if (!coupon) throw new AppError('Coupon not found', 404);

  return coupon;
};

// The coupon a customer typed at checkout. Used by the pricing service.
// The code may come in any case: the uppercase and trim setters of the model
// run on query filters too, so "save10" finds SAVE10.
// session: given by placeOrder (through priceCart), so the read is part of its
// transaction.
export const findCouponByCodeOrThrow = async (code, { session } = {}) => {
  const coupon = await Coupon.findOne({ code }, null, { session });
  if (!coupon) throw new AppError('This coupon code does not exist', 404);

  return coupon;
};

// Can this coupon be used now, on this subtotal? Throws 409 with the first
// reason it cannot; returns nothing when it can. 409, not 400: the request is
// correct, and the same one may work later (the offer starts, the cart grows).
// subtotal: in piasters, before the discount and without shipping.
export const ensureCouponUsable = (coupon, subtotal) => {
  const now = new Date();

  if (!coupon.isActive) {
    throw new AppError('This coupon is not active', 409);
  }

  // The same date rule as buildStatusFilter: startsAt <= now < expiresAt.
  if (now < coupon.startsAt) {
    throw new AppError('This coupon has not started yet', 409);
  }
  if (now >= coupon.expiresAt) {
    throw new AppError('This coupon has expired', 409);
  }

  // An absent usageLimit means unlimited. This check only gives an early
  // answer: two customers can both see the last use free. countCouponUse
  // decides who gets it.
  if (coupon.usageLimit && coupon.usedCount >= coupon.usageLimit) {
    throw new AppError('This coupon has reached its usage limit', 409);
  }

  if (subtotal < coupon.minSubtotal) {
    // In EGP, because a person reads it. Amounts stay in piasters elsewhere.
    const minSubtotalInEgp = (coupon.minSubtotal / 100).toFixed(2);
    throw new AppError(
      `This coupon needs a subtotal of at least ${minSubtotalInEgp} EGP`,
      409,
    );
  }
};

// Counts one use of the coupon for an order, or throws 409 when none is left. The
// limit is a condition in the filter, so MongoDB checks it at the moment of the
// write: of two orders taking the last use, only one can match.
// Only the limit: ensureCouponUsable has just checked the rest in the same
// transaction, and an admin who changes the coupon after that read causes a
// write conflict, which runs the whole order again.
// session is required: the use and its order are saved together or not at all.
export const countCouponUse = async (couponId, { session }) => {
  const coupon = await Coupon.findOneAndUpdate(
    {
      _id: couponId,
      $or: [
        // No limit. null matches a missing field too (MongoDB Manual, "Query
        // for Null or Missing Fields").
        { usageLimit: null },
        // $expr: compares two fields of the same document.
        { $expr: { $lt: ['$usedCount', '$usageLimit'] } },
      ],
    },
    { $inc: { usedCount: 1 } },
    { session },
  );
  // No match does not throw by itself; without this throw the order would be
  // saved with a discount nobody counted.
  if (!coupon) {
    throw new AppError('This coupon has reached its usage limit', 409);
  }
};

// Gives back the use that a cancelled order had taken: the reverse of
// countCouponUse. A stopped or expired coupon gets it back too, so usedCount is
// always the number of orders that kept the discount.
// usedCount > 0 is in the filter because the schema's min: 0 does not check
// $inc (Mongoose docs, "Update Validators Only Run For Some Operations"). A
// negative count would allow more uses than usageLimit.
// No match is not an error here, unlike in countCouponUse: it means the count
// was already wrong, and that must not stop the customer from cancelling.
// session is required: the use and the order change together or not at all.
export const releaseCouponUse = async (couponId, { session }) => {
  await Coupon.updateOne(
    { _id: couponId, usedCount: { $gt: 0 } },
    { $inc: { usedCount: -1 } },
    { session },
  );
};

// Makes two values safe to compare with !==. Two Date objects with the same
// time are never ===, so a date becomes a number; a missing limit and null
// both mean "no limit".
const toComparable = (value) =>
  value instanceof Date ? value.getTime() : (value ?? null);

// Keeps only the fields whose value is really different. A client may send the
// whole form back after editing one field.
const pickRealChanges = (coupon, changes) =>
  Object.fromEntries(
    Object.entries(changes).filter(
      ([field, value]) =>
        value !== undefined &&
        toComparable(value) !== toComparable(coupon[field]),
    ),
  );

// The rules Zod cannot check in a PATCH, because they need the stored coupon.
// changes holds real changes only (pickRealChanges).
const ensureChangesAllowed = (coupon, changes) => {
  // The terms of an offer that customers already used do not change.
  if (coupon.usedCount > 0) {
    const locked = COUPON_LOCKED_AFTER_USE.filter((field) => field in changes);
    if (locked.length > 0) {
      throw new AppError(
        `This coupon has already been used; ${locked.join(', ')} cannot be changed. Stop it and create a new one`,
        409,
      );
    }
  }

  if (
    coupon.type === COUPON_TYPES.PERCENT &&
    changes.value > COUPON_PERCENT_MAX
  ) {
    throw new AppError(
      `Value of a percent coupon must be at most ${COUPON_PERCENT_MAX}`,
      400,
    );
  }

  if (coupon.type === COUPON_TYPES.FIXED && changes.maxDiscount) {
    throw new AppError('Max discount is allowed for percent coupons only', 400);
  }

  // Only when a date changes, so nothing here can stand in the way of
  // { isActive: false }. One date may be new and the other one stored.
  if (changes.startsAt || changes.expiresAt) {
    const startsAt = changes.startsAt ?? coupon.startsAt;
    const expiresAt = changes.expiresAt ?? coupon.expiresAt;
    if (expiresAt <= startsAt) {
      throw new AppError('expiresAt must be after startsAt', 400);
    }
  }

  // Same rule as on create: an end date in the past is a typing mistake (the
  // wrong year). To stop a coupon now, the admin sends isActive: false.
  if (changes.expiresAt && changes.expiresAt <= new Date()) {
    throw new AppError('expiresAt must be in the future', 400);
  }

  // The first condition skips null (remove the limit): null < 40 is true in
  // JavaScript, because null counts as 0. Equal is fine: "no more uses".
  if (changes.usageLimit && changes.usageLimit < coupon.usedCount) {
    throw new AppError(
      `This coupon has already been used ${coupon.usedCount} times; usage limit cannot be lower`,
      409,
    );
  }
};

// PATCH /admin/coupons/:id. changes holds only the fields the admin sent
// (updateCouponSchema). Stopping a coupon is { isActive: false }; there is no
// DELETE, because an order points to its coupon to give the use back when it
// is cancelled (P5-T05).
// - Every real change writes one coupon.changed entry with the changed fields
//   only. Nothing really changed -> the coupon as it is, and no entry.
// - Old orders keep a copy of the discount they got (P5-T01).
// actor: req.currentUser, written to the audit log.
export const updateCoupon = async (actor, id, changes) => {
  // Read, check, update and audit in one transaction. If an order uses the
  // coupon after our read, our update gets a write conflict and transaction()
  // runs the callback again with the new usedCount (same as updateVariant).
  return mongoose.connection.transaction(async (session) => {
    const coupon = await getCoupon(id, { session });

    const realChanges = pickRealChanges(coupon, changes);
    const changedFields = Object.keys(realChanges);
    if (changedFields.length === 0) return coupon;

    ensureChangesAllowed(coupon, realChanges);

    // null removes the field ($unset). runValidators: update queries skip the
    // schema validators by default.
    const updatedCoupon = await Coupon.findByIdAndUpdate(
      id,
      buildMergePatchUpdate(realChanges),
      { returnDocument: 'after', runValidators: true, session },
    );

    // The changed fields of one version of the coupon. null = no limit.
    const pickChangedFields = (source) =>
      Object.fromEntries(
        changedFields.map((field) => [field, source[field] ?? null]),
      );

    await recordAudit(
      {
        actor,
        action: AUDIT_ACTIONS.COUPON_CHANGED,
        entityType: AUDIT_ENTITY_TYPES.COUPON,
        entityId: coupon._id,
        before: pickChangedFields(coupon),
        after: pickChangedFields(updatedCoupon),
      },
      { session },
    );

    return updatedCoupon;
  });
};
