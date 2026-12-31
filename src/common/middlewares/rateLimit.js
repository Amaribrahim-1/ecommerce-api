// The only file that imports express-rate-limit. Routes call createRateLimiter
// and never see the library, like sendEmail does for Resend.
import { rateLimit } from 'express-rate-limit';
import { AppError } from '../errors/AppError.js';

// Builds one rate limiter. Call it once per route, when the routes are
// defined, never inside a request: each call makes a limiter with its own
// counter (store), and the library refuses one store shared by two limiters.
//
// Clients are counted by req.ip, unless the route sends keyGenerator to count by
// something else (an account, for example). req.ip depends on the "trust proxy" setting
// in app.js (TRUST_PROXY_HOPS). Wrong there = wrong here: behind a proxy with
// 0, every user would share the proxy's IP and one counter.
//
// The counters live in this process's memory: they reset on restart, and
// each process has its own. Accepted for the MVP (a shared store such as
// Redis is the fix if the app ever runs as several processes).
export const createRateLimiter = ({ windowMs, limit, keyGenerator }) =>
  rateLimit({
    windowMs,
    limit,
    // undefined = the library's default, req.ip.
    keyGenerator,
    // The standard RateLimit and RateLimit-Policy headers (IETF draft 8), plus
    // Retry-After on a 429, so a client knows when it may try again. The old
    // X-RateLimit-* headers are off, as the library's docs recommend.
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    // Replaces the library's default response (a plain text body) so a 429
    // has the same shape as every other error: the AppError goes through the
    // global error handler like any other.
    handler: (req, res, next) => {
      next(new AppError('Too many requests. Please try again later.', 429));
    },
  });
