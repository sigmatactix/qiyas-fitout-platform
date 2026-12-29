import type { Context } from 'hono';
import type { ApiEnvelope, ApiErrorEnvelope } from '@qiyas/shared';

export function ok<T>(c: Context, data: T, meta?: { total?: number; requestId?: string }, status: 200 | 201 = 200) {
  const body: ApiEnvelope<T> = meta ? { ok: true, data, meta } : { ok: true, data };
  return c.json(body, status);
}

export function fail(
  c: Context,
  code: string,
  message: string,
  status: 400 | 401 | 403 | 404 | 409 | 413 | 422 | 429 | 500 = 400,
  details?: unknown,
) {
  const body: ApiErrorEnvelope = {
    ok: false,
    error: details === undefined ? { code, message } : { code, message, details },
  };
  return c.json(body, status);
}

const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= maxRequests) return false;
  bucket.count += 1;
  return true;
}
