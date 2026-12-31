import { buildPaginationMeta } from '../../common/http/buildPaginationMeta.js';
import { sendSuccess } from '../../common/http/sendSuccess.js';
import { getSalesReport, listLowStockVariants } from './report.service.js';

// GET /admin/reports/sales. One report, not a list, so there is no meta.
export const getSalesReportController = async (req, res) => {
  const report = await getSalesReport(req.validated.query);

  sendSuccess(res, 200, { report });
};

// GET /admin/reports/low-stock. A list, so it is paginated like every other one.
export const listLowStockVariantsController = async (req, res) => {
  const { page, limit } = req.validated.query;
  const { variants, total } = await listLowStockVariants(req.validated.query);

  sendSuccess(
    res,
    200,
    { variants },
    buildPaginationMeta({ page, limit, total }),
  );
};
