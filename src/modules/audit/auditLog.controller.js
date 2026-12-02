import { sendSuccess } from '../../common/http/sendSuccess.js';
import { buildPaginationMeta } from '../../common/http/buildPaginationMeta.js';
import { listAuditLogs } from './auditLog.service.js';

// GET /admin/audit-logs. Same shape as every list: { auditLogs } in data and
// the pagination meta next to it.
export const listAuditLogsController = async (req, res) => {
  const { page, limit } = req.validated.query;
  const { auditLogs, total } = await listAuditLogs(req.validated.query);

  const meta = buildPaginationMeta({ page, limit, total });
  sendSuccess(res, 200, { auditLogs }, meta);
};
