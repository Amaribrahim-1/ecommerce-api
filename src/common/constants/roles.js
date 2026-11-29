// The only place where role names are written. The User schema (enum and
// default) and the authorization middleware read them from here, so a typo
// becomes an undefined property instead of a silently wrong string.
export const ROLES = Object.freeze({
  ADMIN: 'admin',
  CATALOG_MANAGER: 'catalog_manager',
  ORDER_OPERATOR: 'order_operator',
  CUSTOMER: 'customer',
});

// "Staff" means every role except customer (docs/02-decisions.md). Built from
// ROLES, so a new role needs one edit. An array (for .includes and z.enum),
// frozen so no code can push a role into it by mistake.
export const STAFF_ROLES = Object.freeze(
  Object.values(ROLES).filter((role) => role !== ROLES.CUSTOMER),
);
