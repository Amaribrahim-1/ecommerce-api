import { buildPaginationMeta } from '../../common/http/buildPaginationMeta.js';
import { sendSuccess } from '../../common/http/sendSuccess.js';
import {
  listMyReturnRequests,
  listReturnRequests,
  requestReturn,
  updateReturnRequest,
} from './returnRequest.service.js';

// HTTP in and out only. The rules live in returnRequest.service.js.

// POST /users/me/orders/:id/return-requests. The whole user is passed, not only
// its id: the history also stores the role.
export const requestReturnController = async (req, res) => {
  const returnRequest = await requestReturn(
    req.currentUser,
    req.validated.params.id,
    req.validated.body,
  );
  sendSuccess(res, 201, { returnRequest });
};

// GET /users/me/return-requests. The id comes from the verified token, never from
// the request.
export const listMyReturnRequestsController = async (req, res) => {
  const { returnRequests, total } = await listMyReturnRequests(
    req.currentUser._id,
    req.validated.query,
  );
  const meta = buildPaginationMeta({ ...req.validated.query, total });

  sendSuccess(res, 200, { returnRequests }, meta);
};

// GET /admin/return-requests. Staff only (returnRequest.admin.routes.js).
export const listReturnRequestsController = async (req, res) => {
  const { returnRequests, total } = await listReturnRequests(
    req.validated.query,
  );
  const meta = buildPaginationMeta({ ...req.validated.query, total });

  sendSuccess(res, 200, { returnRequests }, meta);
};

// PATCH /admin/return-requests/:id. Who made the change comes from the token.
export const updateReturnRequestController = async (req, res) => {
  const returnRequest = await updateReturnRequest(
    req.currentUser,
    req.validated.params.id,
    req.validated.body,
  );
  sendSuccess(res, 200, { returnRequest });
};
