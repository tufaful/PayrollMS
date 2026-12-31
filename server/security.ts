import type {NextFunction, Request, Response} from 'express';

const AUTH_RATE_WINDOW_MS = 15 * 60 * 1000;
const AUTH_MAX_FAILED_PER_IP = 20;
const authFailureBuckets = new Map<string, {count: number; resetAt: number}>();

export function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com data:",
        "img-src 'self' data: blob:",
        "connect-src 'self'",
        "frame-src 'self' blob:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; ')
    );
  } else {
    res.setHeader(
      'Content-Security-Policy',
      "object-src 'none'; base-uri 'self'; form-action 'self'"
    );
  }
  next();
}

export function isAuthRateLimited(
  ipKey: string,
  nowMs: number = Date.now()
): {limited: boolean; remainingMins: number} {
  const entry = authFailureBuckets.get(ipKey);
  if (!entry || entry.resetAt <= nowMs) {
    if (entry) authFailureBuckets.delete(ipKey);
    return {limited: false, remainingMins: 0};
  }
  if (entry.count >= AUTH_MAX_FAILED_PER_IP) {
    return {limited: true, remainingMins: Math.max(1, Math.ceil((entry.resetAt - nowMs) / 60_000))};
  }
  return {limited: false, remainingMins: 0};
}

export function recordAuthFailure(ipKey: string, nowMs: number = Date.now()): void {
  if (authFailureBuckets.size > 2000) {
    for (const [k, v] of authFailureBuckets.entries()) {
      if (v.resetAt <= nowMs) authFailureBuckets.delete(k);
    }
  }
  const existing = authFailureBuckets.get(ipKey);
  if (!existing || existing.resetAt <= nowMs) {
    authFailureBuckets.set(ipKey, {count: 1, resetAt: nowMs + AUTH_RATE_WINDOW_MS});
    return;
  }
  existing.count += 1;
}

export function clearAuthFailures(ipKey: string): void {
  authFailureBuckets.delete(ipKey);
}
