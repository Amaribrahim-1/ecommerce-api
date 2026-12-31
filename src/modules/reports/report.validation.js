import { z } from 'zod';
import {
  DATE_RANGE_ORDER_ERROR,
  isDateRangeInOrder,
} from '../../common/validators/dateRange.js';
import { isoDateTime } from '../../common/validators/isoDateTime.js';
import { SALES_REPORT_MAX_DAYS } from './report.constants.js';

const HOUR_MS = 60 * 60 * 1000;
// 366 days in Cairo are one hour longer than 366 * 24 hours when they start in
// summer time and end in winter time. Without this hour, the API would refuse a
// range that is allowed.
const SALES_REPORT_MAX_MS = (SALES_REPORT_MAX_DAYS * 24 + 1) * HOUR_MS;

// GET /admin/reports/sales. Both ends are required: a report always says which
// period it is about, and without them it would read every order.
// They are exact moments, not days, so the API has no opinion about when a day
// starts. The client that shows days sends the first and the last moment of them
// in Cairo time.
export const salesReportQuerySchema = z
  .object({
    from: isoDateTime('from'),
    to: isoDateTime('to'),
  })
  .refine(isDateRangeInOrder, DATE_RANGE_ORDER_ERROR)
  .refine(({ from, to }) => to - from <= SALES_REPORT_MAX_MS, {
    error: `The range can be at most ${SALES_REPORT_MAX_DAYS} days`,
    path: ['to'],
  });
