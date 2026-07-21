import assert from "node:assert/strict";
import test from "node:test";
import { createRateLimiter, MemoryRateLimitStore } from "../rate-limit-service.mjs";
import {
  CONTENT_SECURITY_POLICY,
  applySecurityHeaders,
  clientAddress,
  createProxyTrustConfig,
  normalizeClientAddress,
  requestIsSecure,
  sameOriginRequest
} from "../request-security.mjs";

function request({ remoteAddress = "203.0.113.10", headers = {}, encrypted = false } = {}) {
  return { headers, socket: { remoteAddress, encrypted } };
}

test("untrusted forwarded headers cannot spoof the limiter client address or origin", () => {
  const trust = createProxyTrustConfig({ NODE_ENV: "production" });
  const req = request({
    headers: {
      host: "boardcalls.com",
      origin: "https://attacker.example",
      "x-forwarded-for": "198.51.100.77",
      "x-forwarded-host": "attacker.example",
      "x-forwarded-proto": "https"
    }
  });
  assert.equal(trust.trusted, false);
  assert.equal(clientAddress(req, trust), "203.0.113.10");
  assert.equal(requestIsSecure(req, trust), false);
  assert.equal(sameOriginRequest(req, new Set(), trust), false);
});

test("verified Render runtime uses the documented first X-Forwarded-For entry", () => {
  const trust = createProxyTrustConfig({ TRUST_PROXY: "render", RENDER: "true" });
  const req = request({
    remoteAddress: "::ffff:10.0.0.4",
    headers: {
      host: "internal-service",
      origin: "https://boardcalls.com",
      "x-forwarded-for": "192.0.2.55, 198.51.100.42",
      "x-forwarded-host": "boardcalls.com",
      "x-forwarded-proto": "https"
    }
  });
  assert.equal(trust.mode, "render");
  assert.equal(trust.hops, 0);
  assert.equal(clientAddress(req, trust), "192.0.2.55");
  assert.equal(normalizeClientAddress("::ffff:127.0.0.1"), "127.0.0.1");
  assert.equal(requestIsSecure(req, trust), true);
  assert.equal(sameOriginRequest(req, new Set(), trust), true);
});

test("Render trust is disabled outside Render and explicit hop trust remains separate", () => {
  const fakeRender = createProxyTrustConfig({ TRUST_PROXY: "render", NODE_ENV: "production" });
  const req = request({ remoteAddress: "203.0.113.9", headers: { "x-forwarded-for": "198.51.100.1, 192.0.2.2" } });
  assert.equal(fakeRender.mode, "direct");
  assert.equal(clientAddress(req, fakeRender), "203.0.113.9");

  const explicit = createProxyTrustConfig({ TRUST_PROXY_HOPS: "2" });
  assert.equal(explicit.mode, "hops");
  assert.equal(clientAddress(req, explicit), "198.51.100.1");
});

test("direct HTTPS and trusted Render HTTPS/origin checks cannot be spoofed by untrusted forwarding", () => {
  const direct = request({ encrypted: true, headers: { host: "boardcalls.com", origin: "https://boardcalls.com", "x-forwarded-host": "attacker.example" } });
  assert.equal(requestIsSecure(direct), true);
  assert.equal(sameOriginRequest(direct), true);

  const renderTrust = createProxyTrustConfig({ TRUST_PROXY: "render", RENDER_SERVICE_ID: "srv-boardcall" });
  const render = request({ headers: { host: "internal", origin: "https://boardcalls.com", "x-forwarded-host": "boardcalls.com", "x-forwarded-proto": "https", "x-forwarded-for": "198.51.100.4" } });
  assert.equal(requestIsSecure(render, renderTrust), true);
  assert.equal(sameOriginRequest(render, new Set(), renderTrust), true);
});

test("memory rate limits isolate scopes and subjects, expire, and remain bounded", async () => {
  let now = 10_000;
  const limiter = createRateLimiter({ environment: { RATE_LIMIT_MAX_ENTRIES: "100" }, now: () => now });
  await limiter.take("auth:login", "first", 1, 1_000);
  await limiter.take("auth:signup", "first", 1, 1_000);
  await limiter.take("auth:login", "second", 1, 1_000);
  await assert.rejects(() => limiter.take("auth:login", "first", 1, 1_000), error => error.code === "RATE_LIMITED");
  now += 1_001;
  await limiter.take("auth:login", "first", 1, 1_000);

  const store = new MemoryRateLimitStore({ maxEntries: 100 });
  for (let index = 0; index < 250; index += 1) {
    await store.consume({ key: `key-${index}`, windowMs: 60_000, now });
  }
  assert.ok(store.buckets.size <= 100);
});

test("security headers use a strict script policy and emit HSTS only for secure production", () => {
  const headers = new Map();
  const response = { setHeader: (name, value) => headers.set(name.toLowerCase(), value) };
  applySecurityHeaders(response, { production: true, secure: true });
  assert.equal(headers.get("content-security-policy"), `${CONTENT_SECURITY_POLICY}; upgrade-insecure-requests`);
  assert.doesNotMatch(CONTENT_SECURITY_POLICY, /unsafe-eval/);
  assert.doesNotMatch(CONTENT_SECURITY_POLICY, /script-src[^;]*unsafe-inline/);
  assert.equal(headers.get("strict-transport-security"), "max-age=31536000; includeSubDomains");
  assert.equal(headers.get("cross-origin-resource-policy"), "same-site");

  const insecureHeaders = new Map();
  applySecurityHeaders({ setHeader: (name, value) => insecureHeaders.set(name.toLowerCase(), value) }, { production: true, secure: false });
  assert.equal(insecureHeaders.has("strict-transport-security"), false);
});
