// The "meta" object of a list response, sent next to "data" by sendSuccess.
// Named arguments, so page, limit and total cannot be swapped by accident.
// total = 0 gives totalPages = 0 (there is no page with items).
export const buildPaginationMeta = ({ page, limit, total }) => {
  const totalPages = Math.ceil(total / limit);
  return { page, limit, total, totalPages };
};
