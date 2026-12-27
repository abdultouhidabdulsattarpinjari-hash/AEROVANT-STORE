export function createRateLimiter({ windowMs = 60_000, max = 120 } = {}) {
  const buckets = new Map();

  // Periodic cleanup to avoid unbounded memory growth
  const timer = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, timestamps] of buckets) {
      const recent = timestamps.filter((t) => t > cutoff);
      if (recent.length === 0) buckets.delete(key);
      else buckets.set(key, recent);
    }
  }, Math.max(windowMs, 30_000));
  timer.unref?.();

  return {
    check(key, overrideMax) {
      const now = Date.now();
      const limit = overrideMax ?? max;
      const cutoff = now - windowMs;
      const list = (buckets.get(key) || []).filter((t) => t > cutoff);
      if (list.length >= limit) {
        const retryAfterSec = Math.max(1, Math.ceil((list[0] + windowMs - now) / 1000));
        return { allowed: false, remaining: 0, retryAfterSec };
      }
      list.push(now);
      buckets.set(key, list);
      return { allowed: true, remaining: limit - list.length, retryAfterSec: 0 };
    },
  };
}
