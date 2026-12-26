import { randomBytes } from 'node:crypto';

// The number people read and say on the phone: ORD-20261227-9F3A61C2.
// The date is the day in Cairo, not in UTC, because a person reads it (en-CA
// writes it as 2026-12-27). The code is 4 random bytes in hex, so it never has
// the letters O or I, which look like 0 and 1.
// The database is not asked whether the number is free: a repeat is very
// unlikely, and the unique index on orderNumber refuses it if it happens.
export const createOrderNumber = () => {
  const date = new Date()
    .toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' })
    .replaceAll('-', '');
  const code = randomBytes(4).toString('hex').toUpperCase();

  return `ORD-${date}-${code}`;
};
