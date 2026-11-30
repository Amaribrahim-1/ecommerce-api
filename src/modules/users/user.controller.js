import { sendSuccess } from '../../common/http/sendSuccess.js';
import {
  changeUserRole,
  changeUserStatus,
  createStaffUser,
  listUsers,
  updateMyProfile,
} from './user.service.js';
import { buildPaginationMeta } from '../../common/http/buildPaginationMeta.js';

// GET /users/me. No service call: the authenticate middleware has already
// loaded the user and checked it, and there is no business rule left to apply.
// A service that only returned req.currentUser would be a layer with no job.
// The user is wrapped in { user } so the shape matches register and login.
export const getMe = (req, res) => {
  sendSuccess(res, 200, { user: req.currentUser });
};

// POST /admin/users.
export const createStaffUserController = async (req, res) => {
  const staffUser = await createStaffUser(req.validated.body);
  sendSuccess(res, 201, { user: staffUser });
};

// GET /admin/users. The service returns data (users, total); the HTTP "meta"
// is built here because it is part of the response shape. The list is wrapped
// in { users } like every other payload ({ user }), so data is always an object.
export const listUsersController = async (req, res) => {
  const { page, limit } = req.validated.query;
  const { users, total } = await listUsers(req.validated.query);

  const meta = buildPaginationMeta({ page, limit, total });
  sendSuccess(res, 200, { users }, meta);
};

// PATCH /admin/users/:id/role. The actor id is the string virtual "id" of the
// loaded user (not "_id", which is an ObjectId), so it compares with === to
// the :id param.
export const changeUserRoleController = async (req, res) => {
  const actorId = req.currentUser.id;
  const { id: targetId } = req.validated.params;
  const { role } = req.validated.body;

  const updatedUser = await changeUserRole(actorId, targetId, role);
  sendSuccess(res, 200, { user: updatedUser });
};

// PATCH /admin/users/:id/status.
export const changeUserStatusController = async (req, res) => {
  const actorId = req.currentUser.id;
  const { id: targetId } = req.validated.params;
  const { isActive } = req.validated.body;

  const updatedUser = await changeUserStatus(actorId, targetId, isActive);
  sendSuccess(res, 200, { user: updatedUser });
};

// PATCH /users/me. The id comes from the verified token, never from the
// request, so a user can only change their own profile.
export const updateMyProfileController = async (req, res) => {
  const updatedUser = await updateMyProfile(
    req.currentUser.id,
    req.validated.body,
  );

  sendSuccess(res, 200, { user: updatedUser });
};
