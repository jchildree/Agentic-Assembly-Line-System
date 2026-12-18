'use strict';

// Fixed-window in-memory limiter. Single-instance by design (see plan non-goals).
function createRateLimiter({ limit, windowMs, now = Date.now, maxKeys = 10000 } = {}) {
  const hits = new Map();

  function prune(t) {
    for (const [k, e] of hits) if (t >= e.resetAt) hits.delete(k);
  }

  function check(key) {
    const t = now();
    const e = hits.get(key);
    if (!e || t >= e.resetAt) {
      if (hits.size >= maxKeys) prune(t);
      hits.set(key, { count: 1, resetAt: t + windowMs });
      return { allowed: true, retryAfterSec: 0 };
    }
    e.count += 1;
    if (e.count > limit) {
      return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((e.resetAt - t) / 1000)) };
    }
    return { allowed: true, retryAfterSec: 0 };
  }

  return { check, size: () => hits.size };
}

module.exports = { createRateLimiter };
