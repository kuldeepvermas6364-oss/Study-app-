/**
 * Configurable Rate Limiting Middleware
 */

import type { NextFunction, Request, Response } from 'express';

interface RateRecord {
  count: number;
  resetAt: number;
}

const requestStore = new Map<string, RateRecord>();

export function createRateLimiter() {
  const windowMs = Number(process.env.RATE_LIMIT_WINDOW_MS || 60_000);
  const maxRequests = Number(process.env.RATE_LIMIT_MAX_REQUESTS || 120);

  return function rateLimitMiddleware(req: Request, res: Response, next: NextFunction): void {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const existing = requestStore.get(clientIp);

    if (!existing || now > existing.resetAt) {
      requestStore.set(clientIp, { count: 1, resetAt: now + windowMs });
      res.setHeader('X-RateLimit-Limit', String(maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, maxRequests - 1)));
      next();
      return;
    }

    existing.count += 1;
    const remaining = Math.max(0, maxRequests - existing.count);
    res.setHeader('X-RateLimit-Limit', String(maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (existing.count > maxRequests) {
      res.status(429).json({
        error: 'Rate limit exceeded',
        retryAfterMs: Math.max(0, existing.resetAt - now),
      });
      return;
    }

    next();
  };
}
