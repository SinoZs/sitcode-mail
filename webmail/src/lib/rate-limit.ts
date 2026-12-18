type Bucket = {
  attempts: number[];
};

const buckets = new Map<string, Bucket>();

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
};

export function checkRateLimit(
  key: string,
  maxAttempts: number,
  windowMs: number,
  consume = true,
): RateLimitResult {
  const now = Date.now();
  const cutoff = now - windowMs;
  const bucket = buckets.get(key) ?? { attempts: [] };
  bucket.attempts = bucket.attempts.filter((ts) => ts > cutoff);

  if (bucket.attempts.length >= maxAttempts) {
    const oldest = bucket.attempts[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    buckets.set(key, bucket);
    return { allowed: false, remaining: 0, retryAfterSec };
  }

  if (consume) {
    bucket.attempts.push(now);
  }
  buckets.set(key, bucket);

  return {
    allowed: true,
    remaining: Math.max(0, maxAttempts - bucket.attempts.length),
    retryAfterSec: 0,
  };
}

export function resetRateLimit(key: string) {
  buckets.delete(key);
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0]?.trim() || "unknown";
  }
  const realIp = request.headers.get("x-real-ip");
  if (realIp) return realIp.trim();
  return "127.0.0.1";
}
