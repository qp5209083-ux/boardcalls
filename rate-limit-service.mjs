import { createHash } from "node:crypto";
import { AccountError } from "./account-service.mjs";

export class MemoryRateLimitStore {
  constructor({ maxEntries = 10_000 } = {}) {
    this.buckets = new Map();
    this.maxEntries = Math.max(100, Number(maxEntries) || 10_000);
    this.operations = 0;
  }

  prune(now = Date.now()) {
    for (const [key, bucket] of this.buckets) {
      if (bucket.expiresAt <= now) this.buckets.delete(key);
    }
    while (this.buckets.size >= this.maxEntries) this.buckets.delete(this.buckets.keys().next().value);
  }

  async consume({ key, windowMs, now = Date.now() }) {
    this.operations += 1;
    if (this.operations % 128 === 0 || this.buckets.size >= this.maxEntries) this.prune(now);
    const windowStartedAt = Math.floor(now / windowMs) * windowMs;
    const current = this.buckets.get(key);
    const bucket = current?.windowStartedAt === windowStartedAt
      ? current
      : { count: 0, windowStartedAt, expiresAt: windowStartedAt + windowMs };
    bucket.count += 1;
    this.buckets.delete(key);
    this.buckets.set(key, bucket);
    return { count: bucket.count, resetAt: bucket.expiresAt };
  }
}

export class PostgresRateLimitStore {
  constructor(store) {
    this.store = store;
  }

  consume(details) {
    return this.store.consumeRateLimit(details);
  }
}

function safeScope(value) {
  return String(value || "unknown").replace(/[^a-z0-9:_-]/gi, "-").slice(0, 80);
}

function subjectHash(subject) {
  return createHash("sha256").update(String(subject || "unknown")).digest("hex");
}

export function createRateLimiter({ environment = process.env, store, log = () => {}, now = () => Date.now() } = {}) {
  const configuredStore = String(environment.RATE_LIMIT_STORE || "memory").trim().toLowerCase();
  const sharedAvailable = configuredStore === "postgres" && typeof store?.consumeRateLimit === "function";
  const backend = sharedAvailable
    ? new PostgresRateLimitStore(store)
    : new MemoryRateLimitStore({ maxEntries: environment.RATE_LIMIT_MAX_ENTRIES });
  if (configuredStore === "postgres" && !sharedAvailable) {
    log({ event: "rate-limit.store-fallback", configuredStore, activeStore: "memory", code: "RATE_LIMIT_POSTGRES_UNAVAILABLE" });
  }
  log({ event: "rate-limit.store", activeStore: sharedAvailable ? "postgres" : "memory" });
  return {
    kind: sharedAvailable ? "postgres" : "memory",
    async take(scope, subject, maximum, windowMs) {
      const limit = Math.max(1, Number(maximum) || 1);
      const duration = Math.max(1_000, Number(windowMs) || 60_000);
      const normalizedScope = safeScope(scope);
      const keyHash = subjectHash(`${normalizedScope}\0${subject || "unknown"}`);
      const result = await backend.consume({
        key: keyHash,
        scope: normalizedScope,
        subjectHash: subjectHash(subject),
        windowMs: duration,
        now: now()
      });
      if (result.count > limit) {
        const retryAfter = Math.max(1, Math.ceil((result.resetAt - now()) / 1000));
        throw new AccountError(429, "Too many requests. Please try again later.", "RATE_LIMITED", { retryAfter });
      }
      return result;
    }
  };
}
