import { sendSuccess } from '../../common/http/sendSuccess.js';
import { getSalesReport } from './report.service.js';

// GET /admin/reports/sales. One report, not a list, so there is no meta.
export const getSalesReportController = async (req, res) => {
  const report = await getSalesReport(req.validated.query);

  sendSuccess(res, 200, { report });
};
