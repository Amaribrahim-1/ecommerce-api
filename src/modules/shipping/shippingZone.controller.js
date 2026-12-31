import { buildPaginationMeta } from '../../common/http/buildPaginationMeta.js';
import { sendSuccess } from '../../common/http/sendSuccess.js';
import {
  createShippingZone,
  deleteShippingZone,
  getShippingZone,
  listDeliveryGovernorates,
  listShippingZones,
  updateShippingZone,
} from './shippingZone.service.js';

// HTTP in and out only: read the validated request, call the service, send
// the response. The rules live in shippingZone.service.js.

// The actor (req.currentUser, loaded by authenticate) is passed for the audit
// entry; it is never taken from the request body.
export const createShippingZoneController = async (req, res) => {
  const shippingZone = await createShippingZone(
    req.currentUser,
    req.validated.body,
  );
  sendSuccess(res, 201, { shippingZone });
};

export const listShippingZonesController = async (req, res) => {
  const { shippingZones, total } = await listShippingZones(req.validated.query);
  const meta = buildPaginationMeta({ ...req.validated.query, total });

  sendSuccess(res, 200, { shippingZones }, meta);
};

// GET /delivery-governorates. Public (shippingZone.routes.js).
export const listDeliveryGovernoratesController = async (req, res) => {
  const governorates = await listDeliveryGovernorates();
  sendSuccess(res, 200, { governorates });
};

export const getShippingZoneController = async (req, res) => {
  const shippingZone = await getShippingZone(req.validated.params.id);
  sendSuccess(res, 200, { shippingZone });
};

export const updateShippingZoneController = async (req, res) => {
  const shippingZone = await updateShippingZone(
    req.currentUser,
    req.validated.params.id,
    req.validated.body,
  );
  sendSuccess(res, 200, { shippingZone });
};

// Nothing is left to return: 200 with data null, like the category delete.
export const deleteShippingZoneController = async (req, res) => {
  await deleteShippingZone(req.currentUser, req.validated.params.id);
  sendSuccess(res, 200, null);
};
