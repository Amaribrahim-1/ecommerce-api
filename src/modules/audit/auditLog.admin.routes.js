import { Router } from 'express';
import { ROLES } from '../../common/constants/roles.js';
import { validation } from '../../common/middlewares/validation.js';
import { authenticate, authorize } from '../auth/auth.middleware.js';
import { listAuditLogsController } from './auditLog.controller.js';
import { listAuditLogsQuerySchema } from './auditLog.validation.js';

// The audit log, mounted at /api/v1/admin/audit-logs. Admin only.
// Read only: there is no POST, PATCH or DELETE. Entries are written by the
// services that make the changes (recordAudit), never through the API.
export const auditLogAdminRouter = Router();

// Set once for the whole router, like userAdminRouter.
auditLogAdminRouter.use(authenticate, authorize(ROLES.ADMIN));

auditLogAdminRouter.get(
  '/',
  validation({ query: listAuditLogsQuerySchema }),
  listAuditLogsController,
);
