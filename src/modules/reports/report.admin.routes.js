import { Router } from 'express';
import { ROLES } from '../../common/constants/roles.js';
import { validation } from '../../common/middlewares/validation.js';
import { authenticate, authorize } from '../auth/auth.middleware.js';
import { getSalesReportController } from './report.controller.js';
import { salesReportQuerySchema } from './report.validation.js';

// The reports, mounted at /api/v1/admin/reports. Read only.
export const reportAdminRouter = Router();

// The widest guard is set once for the whole router, so a report added later can
// never be open to customers by mistake. A report for fewer roles adds its own
// authorize on the route.
reportAdminRouter.use(
  authenticate,
  authorize(ROLES.ADMIN, ROLES.CATALOG_MANAGER),
);

reportAdminRouter.get(
  '/sales',
  authorize(ROLES.ADMIN),
  validation({ query: salesReportQuerySchema }),
  getSalesReportController,
);
