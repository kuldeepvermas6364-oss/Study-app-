/**
 * Configurable Rate Limiting Middleware with bounded memory & TTL pruning
 */

import type { NextFunction, Request, Response } from 'express';

interface RateRecord {
  count: number;
  resetAt: number;
}

export interface RateLimiterOptions {
  windowMs?: number;
  maxRequests?: number;
  keyPrefix?: string;
  maxStoreEntries?: number;
}

const DEFAULT_MAX_STORE_ENTRIES = 10_000;

export function createRateLimiter(options?: RateLimiterOptions) {
  const windowMs = Math.max(1_000, Number(options?.windowMs ?? process.env.RATE_LIMIT_WINDOW_MS ?? 60_000));
  const maxRequests = Math.max(1, Number(options?.maxRequests ?? process.env.RATE_LIMIT_MAX_REQUESTS ?? 120));
  const keyPrefix = (options?.keyPrefix || 'api').trim();
  const maxStoreEntries = Math.max(500, options?.maxStoreEntries ?? DEFAULT_MAX_STORE_ENTRIES);
  const requestStore = new Map<string, RateRecord>();
  let opsSincePrune = 0;

  function pruneExpired(now: number): void {
    for (const [k, v] of requestStore.entries()) {
      if (now > v.resetAt) {
        requestStore.delete(k);
      }
    }
    if (requestStore.size > maxStoreEntries) {
      const overflow = requestStore.size - maxStoreEntries;
      let removed = 0;
      for (const k of requestStore.keys()) {
        requestStore.delete(k);
        removed += 1;
        if (removed >= overflow) break;
      }
    }
  }

  return function rateLimitMiddleware(req: Request, res: Response, next: NextFunction): void {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const storeKey = `${keyPrefix}:${clientIp}`;
    const now = Date.now();

    opsSincePrune += 1;
    if (opsSincePrune >= 200 || requestStore.size > maxStoreEntries) {
      opsSincePrune = 0;
      pruneExpired(now);
    }

    const existing = requestStore.get(storeKey);

    if (!existing || now > existing.resetAt) {
      requestStore.set(storeKey, { count: 1, resetAt: now + windowMs });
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
        error: 'Rate limit exceeded. Please wait a moment and try again.',
        retryAfterMs: Math.max(0, existing.resetAt - now),
      });
      return;
    }

    next();
  };
}

