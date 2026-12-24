import { z } from 'zod';

// A full ISO 8601 date and time, for example 2026-12-02T10:00:00Z or
// 2026-12-02T12:00:00+02:00 (Cairo time with its offset). A plain date
// ("2026-12-02") is refused on purpose: as an end date it would mean midnight
// and silently drop the whole day. Turned into a Date, which is stored in UTC.
// abort: true, so an object with a bad date never reaches the checks that
// compare two dates (they would compare a Date with the raw text and add a
// second, misleading message).
// In common because the audit log filter and the coupon schemas both use it.
export const isoDateTime = (label) =>
  z.iso
    .datetime({
      offset: true,
      abort: true,
      error: (issue) =>
        issue.input === undefined
          ? `${label} is required`
          : `${label} must be an ISO date and time`,
    })
    .transform((value) => new Date(value));
