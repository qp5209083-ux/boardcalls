import { isIP } from "node:net";

function headerValues(value) {
  return String(value || "").split(",").map(entry => entry.trim()).filter(Boolean);
}

export function normalizeClientAddress(value) {
  let address = String(value || "").trim();
  if (!address) return "unknown";
  if (address.startsWith("[") && address.includes("]")) address = address.slice(1, address.indexOf("]"));
  if (address.toLowerCase().startsWith("::ffff:")) address = address.slice(7);
  const zoneIndex = address.indexOf("%");
  if (zoneIndex >= 0) address = address.slice(0, zoneIndex);
  return isIP(address) ? address.toLowerCase() : "unknown";
}

export function createProxyTrustConfig(environment = process.env) {
  const mode = String(environment.TRUST_PROXY || "").trim().toLowerCase();
  const configuredHops = Number.parseInt(String(environment.TRUST_PROXY_HOPS || ""), 10);
  const renderEnvironment = String(environment.RENDER || "").toLowerCase() === "true"
    || Boolean(String(environment.RENDER_SERVICE_ID || "").trim());
  let hops = Number.isInteger(configuredHops) && configuredHops > 0 ? configuredHops : 0;
  if (!hops && /^\d+$/.test(mode)) hops = Math.max(0, Number.parseInt(mode, 10));
  if (hops) return Object.freeze({ mode: "hops", hops: Math.min(hops, 10), trusted: true });
  if (mode === "render" && renderEnvironment) return Object.freeze({ mode: "render", hops: 0, trusted: true });
  return Object.freeze({ mode: "direct", hops: 0, trusted: false });
}

function trustedForwardedValue(req, proxyTrust, headerName) {
  if (!proxyTrust?.trusted) return "";
  const values = headerValues(req.headers?.[headerName]);
  return values.at(-1) || "";
}

export function clientAddress(req, proxyTrust = { trusted: false, hops: 0 }) {
  const remote = normalizeClientAddress(req.socket?.remoteAddress);
  if (!proxyTrust.trusted) return remote;
  const forwarded = headerValues(req.headers?.["x-forwarded-for"])
    .map(normalizeClientAddress)
    .filter(address => address !== "unknown");
  if (!forwarded.length) return remote;
  // Render documents the first X-Forwarded-For entry as the real external client.
  // This provider rule is enabled only inside a verified Render runtime.
  if (proxyTrust.mode === "render") return forwarded[0];
  if (proxyTrust.mode !== "hops" || proxyTrust.hops < 1) return remote;
  const chain = [...forwarded, remote].filter(address => address !== "unknown");
  const boundaryIndex = chain.length - 1 - proxyTrust.hops;
  return boundaryIndex >= 0 ? chain[boundaryIndex] : remote;
}

export function requestIsSecure(req, proxyTrust = { trusted: false }) {
  if (req.socket?.encrypted) return true;
  return trustedForwardedValue(req, proxyTrust, "x-forwarded-proto").toLowerCase() === "https";
}

export function sameOriginRequest(req, additionalOrigins = new Set(), proxyTrust = { trusted: false }) {
  const origin = req.headers?.origin;
  if (!origin) return true;
  try {
    const originURL = new URL(origin);
    const forwardedHost = trustedForwardedValue(req, proxyTrust, "x-forwarded-host");
    const host = forwardedHost || String(req.headers?.host || "").trim();
    const forwardedProtocol = trustedForwardedValue(req, proxyTrust, "x-forwarded-proto").toLowerCase();
    const protocol = forwardedProtocol || (req.socket?.encrypted ? "https" : "http");
    const expectedOrigin = `${protocol === "https" ? "https" : "http"}://${host}`;
    return originURL.origin === expectedOrigin || additionalOrigins.has(originURL.origin);
  } catch {
    return false;
  }
}

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "script-src 'self'",
  "style-src-elem 'self'",
  // Existing board/evaluation components use bounded inline style attributes for positions and percentages.
  "style-src-attr 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https://boardcalls.com wss://boardcalls.com https://*.onrender.com wss://*.onrender.com",
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "manifest-src 'self'"
].join("; ");

export function applySecurityHeaders(res, { production = false, secure = false } = {}) {
  res.setHeader("Content-Security-Policy", `${CONTENT_SECURITY_POLICY}${production && secure ? "; upgrade-insecure-requests" : ""}`);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(self), microphone=(self), geolocation=(), payment=(), usb=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-site");
  res.setHeader("X-DNS-Prefetch-Control", "off");
  res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
  res.setHeader("Origin-Agent-Cluster", "?1");
  if (production && secure) res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
}
