import mongoose from 'mongoose';
import { AppError } from '../../common/errors/AppError.js';
import { recordAudit } from '../audit/auditLog.service.js';
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
} from '../audit/auditLog.constants.js';
import { ShippingZone } from './shippingZone.model.js';

// Both duplicates are 11000. A duplicate name keeps the global message ("A
// record with this name already exists."). A governorate that another active
// zone already has comes from the governorates index: the global message would
// not say which one, so the admin gets its name here. The index holds one
// entry per governorate, so keyValue holds the one that collided. Used by
// create and update, outside their transactions (already aborted there).
// Returns the error to throw.
const translateDuplicateGovernorate = (err) => {
  const governorate = err.keyValue?.governorates;
  if (err.code === 11000 && governorate !== undefined) {
    return new AppError(
      `${governorate} is already in another active shipping zone`,
      409,
    );
  }
  return err;
};

// POST /admin/shipping-zones. data = { name, governorates, fee } from
// createShippingZoneSchema; the zone is active (schema default).
// No "is this governorate taken?" query first: two requests at the same moment
// would both see it free. The unique partial index refuses the second one.
// actor: req.currentUser, written to the audit log.
export const createShippingZone = async (actor, data) => {
  try {
    // The zone and its audit entry are saved together or not at all. Same
    // rules as createVariant: { session } on every write, one after the other,
    // no catch inside the callback (the throw is what aborts).
    return await mongoose.connection.transaction(async (session) => {
      // create() needs the array form to accept options.
      const [shippingZone] = await ShippingZone.create([data], { session });

      // No "before": the zone did not exist.
      await recordAudit(
        {
          actor,
          action: AUDIT_ACTIONS.SHIPPING_ZONE_CREATED,
          entityType: AUDIT_ENTITY_TYPES.SHIPPING_ZONE,
          entityId: shippingZone._id,
          after: {
            name: shippingZone.name,
            // A plain copy of the Mongoose array.
            governorates: [...shippingZone.governorates],
            fee: shippingZone.fee,
          },
        },
        { session },
      );

      return shippingZone;
    });
  } catch (err) {
    throw translateDuplicateGovernorate(err);
  }
};

// GET /admin/shipping-zones/:id. An inactive zone is returned too: the admin
// needs to see it to turn it on again.
export const getShippingZone = async (id) => {
  const shippingZone = await ShippingZone.findById(id);
  if (!shippingZone) throw new AppError('Shipping zone not found', 404);

  return shippingZone;
};

// One page of zones, active and inactive, plus the total. Newest first, with
// _id as the tie-breaker (the convention of every staff list). Returns data
// only; the controller builds the "meta".
export const listShippingZones = async ({ page, limit }) => {
  const skip = (page - 1) * limit;

  const [shippingZones, total] = await Promise.all([
    ShippingZone.find().sort('-createdAt -_id').skip(skip).limit(limit),
    ShippingZone.countDocuments(),
  ]);

  return { shippingZones, total };
};

// PATCH /admin/shipping-zones/:id: name, governorates, fee, isActive. `changes`
// holds only the fields the admin sent (updateShippingZoneSchema).
// - A fee change writes one shipping_zone.fee_changed entry (before/after).
//   The same fee again, or a change of other fields only, writes none.
// - The governorates index also guards this update: taking a governorate of
//   another active zone, or turning a zone on again after one of its
//   governorates was taken, is refused (409).
// - Old orders keep the fee they were placed with (a snapshot, P5-T01).
// actor: req.currentUser, written to the audit log.
export const updateShippingZone = async (actor, id, changes) => {
  try {
    // Read, update and audit in one transaction, so "before" is always the fee
    // that was really replaced: if another request changes this zone after our
    // read, our update gets a write conflict and transaction() runs the
    // callback again with fresh data (same as updateVariant).
    return await mongoose.connection.transaction(async (session) => {
      const shippingZone = await ShippingZone.findById(id).session(session);
      if (!shippingZone) throw new AppError('Shipping zone not found', 404);

      // $set only: no field of a zone can be removed. runValidators: update
      // queries skip the schema validators by default.
      const updatedShippingZone = await ShippingZone.findByIdAndUpdate(
        id,
        { $set: changes },
        { returnDocument: 'after', runValidators: true, session },
      );

      if (changes.fee !== undefined && changes.fee !== shippingZone.fee) {
        await recordAudit(
          {
            actor,
            action: AUDIT_ACTIONS.SHIPPING_ZONE_FEE_CHANGED,
            entityType: AUDIT_ENTITY_TYPES.SHIPPING_ZONE,
            entityId: shippingZone._id,
            before: { fee: shippingZone.fee },
            after: { fee: updatedShippingZone.fee },
          },
          { session },
        );
      }

      return updatedShippingZone;
    });
  } catch (err) {
    throw translateDuplicateGovernorate(err);
  }
};

// DELETE /admin/shipping-zones/:id removes the zone for good (made by
// mistake). Stopping delivery is PATCH { isActive: false }. No "is it used?"
// guard: nothing points to a zone. Addresses match it by governorate code, and
// orders keep a copy of the fee.
// actor: req.currentUser, written to the audit log.
export const deleteShippingZone = async (actor, id) => {
  await mongoose.connection.transaction(async (session) => {
    // Returns the deleted document, or null when nothing matched.
    const shippingZone = await ShippingZone.findByIdAndDelete(id, { session });
    if (!shippingZone) throw new AppError('Shipping zone not found', 404);

    // The only trace left of the zone and its fee, in the same shape as
    // shipping_zone.created. No "after": the zone no longer exists.
    await recordAudit(
      {
        actor,
        action: AUDIT_ACTIONS.SHIPPING_ZONE_DELETED,
        entityType: AUDIT_ENTITY_TYPES.SHIPPING_ZONE,
        entityId: shippingZone._id,
        before: {
          name: shippingZone.name,
          governorates: [...shippingZone.governorates],
          fee: shippingZone.fee,
        },
      },
      { session },
    );
  });
};

// GET /delivery-governorates: every governorate the store delivers to now, with
// its fee in piasters, A -> Z. Only these two fields: the zones and their names
// are staff data. No pagination, an exception to the list rule: there can never
// be more entries than GOVERNORATES, and a client needs all of them.
// A governorate is in one active zone at most (unique index), so none repeats.
export const listDeliveryGovernorates = async () => {
  const shippingZones = await ShippingZone.find({ isActive: true }).select(
    'governorates fee',
  );

  return shippingZones
    .flatMap(({ governorates, fee }) =>
      governorates.map((governorate) => ({ governorate, fee })),
    )
    .sort((a, b) => a.governorate.localeCompare(b.governorate));
};

// The active zone that delivers to a governorate (a code from GOVERNORATES).
// Used by checkout. At most one can match: the unique partial index on
// governorates guarantees it, and isActive: true is also what lets this query
// use that index. 409, not 404: the address is fine, we just do not deliver
// there now.
// session: given by placeOrder (through priceCart), so the read is part of its
// transaction.
export const findShippingZoneOrThrow = async (
  governorate,
  { session } = {},
) => {
  const shippingZone = await ShippingZone.findOne(
    { governorates: governorate, isActive: true },
    null,
    { session },
  );
  if (!shippingZone) {
    throw new AppError(`We do not deliver to ${governorate} yet`, 409);
  }

  return shippingZone;
};
