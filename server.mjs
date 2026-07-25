import { createServer } from "node:http";
import { createHmac } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ACCOUNT_ERRORS,
  AccountError,
  AccountService,
  AccountStore,
  clearSessionCookie,
  sessionCookie,
  verifyGoogleIdToken,
  getGoogleJwks
} from "./account-service.mjs";
import { createGame, playMove } from "./chess-engine.js";
import { createEmailSender } from "./email-service.mjs";
import { countryOptions } from "./country-codes.mjs";
import { MatchService } from "./match-service.mjs";
import { createPostgresStore } from "./postgres-store.mjs";
import { createRealtimeService } from "./realtime-service.mjs";
import { SocialService } from "./social-service.mjs";
import { MessagingService } from "./messaging-service.mjs";
import { ModerationService } from "./moderation-service.mjs";
import { createRateLimiter } from "./rate-limit-service.mjs";
import {
  applySecurityHeaders,
  clientAddress,
  createProxyTrustConfig,
  requestIsSecure,
  sameOriginRequest
} from "./request-security.mjs";

const root = resolve(fileURLToPath(new URL(".", import.meta.url)));
const assetsRoot = join(root, "assets");
const publicFiles = new Set([
  "index.html",
  "styles.css",
  "theme-init.js",
  "i18n.js",
  "board-themes.js",
  "boot.js",
  "app.js",
  "board-drawing.js",
  "chess-engine.js",
  "analysis-worker.js",
  "practice-worker.js"
].map(file => join(root, file)));
const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8"
};

async function readJSON(req, limit = 250_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new AccountError(413, "Request body is too large.", "BODY_TOO_LARGE");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    throw new AccountError(400, "Request body must be valid JSON.", "INVALID_JSON");
  }
}
function sendJSON(res, status, payload, headers = {}) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
  res.end(JSON.stringify(payload));
}

function sendText(res, status, message) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
  res.end(message);
}

function parseCookies(header = "") {
  return Object.fromEntries(header.split(";").map(value => value.trim()).filter(Boolean).map(value => {
    const index = value.indexOf("=");
    const key = index >= 0 ? value.slice(0, index) : value;
    const encoded = index >= 0 ? value.slice(index + 1) : "";
    try { return [key, decodeURIComponent(encoded)]; } catch { return [key, ""]; }
  }));
}

function apiError(res, error) {
  if (error instanceof AccountError || Number.isInteger(error.status)) {
    return sendJSON(res, error.status || 500, {
      error: error.message,
      code: error.code || "REQUEST_FAILED",
      ...(error.details || {})
    });
  }
  const pg = error?.pg || error;
  const pgCode = String(pg?.code || error?.cause?.code || "");
  const pgTable = String(pg?.table ?? error?.cause?.table ?? "");
  const pgColumn = String(pg?.column ?? error?.cause?.column ?? "");
  const pgConstraint = String(pg?.constraint ?? error?.cause?.constraint ?? "");
  const pgRoutine = String(pg?.routine ?? error?.cause?.routine ?? "");
  const pgSchema = String(pg?.schema ?? error?.cause?.schema ?? "");
  const logEntry = { code: pgCode || "SERVER_ERROR" };
  if (pgTable) logEntry.table = pgTable;
  if (pgColumn) logEntry.column = pgColumn;
  if (pgConstraint) logEntry.constraint = pgConstraint;
  if (pgRoutine) logEntry.routine = pgRoutine;
  if (pgSchema) logEntry.schema = pgSchema;
  logEntry.message = String(error?.message || "").slice(0, 200);
  console.error("BoardCalls request failed.", logEntry);
  return sendJSON(res, 500, { error: "BoardCalls server error", code: "SERVER_ERROR" });
}

function environmentURLs(value, fallback = []) {
  const urls = String(value || "").split(",").map(entry => entry.trim()).filter(Boolean);
  return urls.length ? urls : fallback;
}

function environmentOrigins(value, fallback = []) {
  return environmentURLs(value, fallback).flatMap(entry => {
    try {
      const url = new URL(entry);
      return url.protocol === "https:" && url.origin === entry.replace(/\/$/, "") ? [url.origin] : [];
    } catch {
      return [];
    }
  });
}

function unavailableStore() {
  const unavailable = () => {
    throw new AccountError(503, "BoardCalls account storage is temporarily unavailable.", "AUTH_STORAGE_UNAVAILABLE");
  };
  return { kind: "unavailable", read: unavailable, mutate: unavailable, close: async () => {} };
}

function createRTCConfig(environment, userId = "player") {
  const stunURLs = environmentURLs(environment.STUN_URLS, ["stun:stun.l.google.com:19302"]);
  const turnURLs = environmentURLs(environment.TURN_URLS);
  const sharedSecret = String(environment.TURN_SHARED_SECRET || "").trim();
  let turnUsername = String(environment.TURN_USERNAME || "").trim();
  let turnCredential = String(environment.TURN_CREDENTIAL || "").trim();
  if (turnURLs.length && sharedSecret) {
    const configuredTTL = Number(environment.TURN_CREDENTIAL_TTL_SECONDS) || 3600;
    const ttl = Math.max(300, Math.min(86_400, configuredTTL));
    const expiresAt = Math.floor(Date.now() / 1000) + ttl;
    turnUsername = `${expiresAt}:${String(userId).replace(/[^a-zA-Z0-9-]/g, "").slice(0, 64) || "player"}`;
    turnCredential = createHmac("sha1", sharedSecret).update(turnUsername).digest("base64");
  }
  const turnAvailable = Boolean(turnURLs.length && turnUsername && turnCredential);
  return {
    iceServers: [
      { urls: stunURLs },
      ...(turnAvailable ? [{ urls: turnURLs, username: turnUsername, credential: turnCredential }] : [])
    ],
    turnAvailable
  };
}

export async function createBoardCallServer(options = {}) {
  const startupStartedAt = Date.now();
  const environment = options.environment || process.env;
  const nativeAppOrigins = new Set(environmentOrigins(
    environment.NATIVE_APP_ORIGINS,
    ["https://app.boardcalls.com"]
  ));
  const androidAppLinkCertificates = String(environment.ANDROID_APP_LINK_SHA256_CERTS || "")
    .split(",")
    .map(value => value.trim().toUpperCase())
    .filter(value => /^(?:[A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(value));
  const configuredPrivacyEmail = String(environment.PRIVACY_CONTACT_EMAIL || "privacy@boardcalls.com").trim();
  const privacyContactEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(configuredPrivacyEmail) ? configuredPrivacyEmail : "privacy@boardcalls.com";
  const logRuntimeEvent = options.logRuntimeEvent || (environment.NODE_ENV === "test" ? () => {} : details => console.info("BoardCalls runtime configuration.", details));
  const logAuthEvent = options.logAuthEvent || (environment.NODE_ENV === "test" ? () => {} : details => console.info("BoardCalls authentication.", details));
  const logEmailEvent = options.logEmailEvent || (environment.NODE_ENV === "test" ? () => {} : details => console.info("BoardCalls email delivery.", details));
  const logDatabaseEvent = options.logDatabaseEvent || (environment.NODE_ENV === "test" ? () => {} : details => console.info("BoardCalls database.", details));
  const production = environment.NODE_ENV === "production";
  const proxyTrust = createProxyTrustConfig(environment);
  const countries = countryOptions("en");
  const databaseURLConfigured = Boolean(String(environment.DATABASE_URL || "").trim());
  const ownsStore = !options.store;
  let store = options.store || null;
  if (!store && databaseURLConfigured) {
    try {
      store = await createPostgresStore(environment, { logDatabaseEvent, ...(options.postgres || {}) });
    } catch (error) {
      logDatabaseEvent({ event: "database.initialization", ready: false, code: String(error?.code || "DATABASE_INITIALIZATION_FAILED") });
      throw Object.assign(new Error("BoardCalls PostgreSQL initialization failed. No file fallback was used."), { code: "DATABASE_INITIALIZATION_FAILED", cause: error });
    }
  }
  if (!store && production) store = unavailableStore();
  if (!store) store = await new AccountStore(resolve(options.dataDir || join(root, ".data"))).initialize();
  const databaseReady = store.kind === "postgresql" || Boolean(options.store);
  const authAvailable = !production || databaseReady;
  const persistenceMode = store.kind === "postgresql" ? "postgresql" : production ? "unavailable" : "local-development";
  const sendEmail = options.sendEmail || createEmailSender(environment, globalThis.fetch, logEmailEvent);
  logRuntimeEvent({
    event: "startup.configuration",
    production,
    databaseURLConfigured,
    databaseReady,
    persistenceMode,
    authAvailable,
    resendConfigured: sendEmail.configured === true,
    emailFromNameConfigured: Boolean(String(environment.EMAIL_FROM_NAME || "").trim()),
    emailFromAddressConfigured: Boolean(String(environment.EMAIL_FROM_ADDRESS || environment.EMAIL_FROM || "").trim()),
    appURLConfigured: Boolean(String(environment.APP_URL || "").trim()),
    trustedProxyMode: proxyTrust.mode,
    trustedProxyHops: proxyTrust.hops
  });
  const logEmailError = options.logEmailError || (environment.NODE_ENV === "test" ? () => {} : details => {
    console.error("BoardCalls email delivery failed.", {
      purpose: details?.purpose || "account-email",
      code: details?.code || "EMAIL_SEND_FAILED"
    });
  });
  const accounts = options.accounts || new AccountService({
    store,
    sendEmail,
    logEmailError,
    logAuthEvent,
    now: options.now
  });
  const matches = options.matches || new MatchService({ now: options.now });
  const rtcConfigForUser = userId => createRTCConfig(environment, userId);
  const callRelayConfigured = createRTCConfig(environment, "health-check").turnAvailable;
  const databaseHealthTimeoutMs = Number(options.databaseHealthTimeoutMs) > 0 ? Number(options.databaseHealthTimeoutMs) : 1_500;
  let databaseHealth = { available: databaseReady, checkedAt: 0 };
  let databaseHealthInFlight = null;
  const checkDatabaseHealth = async () => {
    if (store.kind !== "postgresql" || typeof store.healthCheck !== "function") return authAvailable;
    const checkedAt = Date.now();
    if (checkedAt - databaseHealth.checkedAt < 5_000) return databaseHealth.available;
    if (!databaseHealthInFlight) {
      const check = Promise.resolve()
        .then(() => store.healthCheck())
        .then(available => {
          databaseHealth = { available: Boolean(available), checkedAt: Date.now() };
          return databaseHealth.available;
        })
        .catch(error => {
          databaseHealth = { available: false, checkedAt: Date.now() };
          logDatabaseEvent({ event: "database.health", ready: false, code: String(error?.code || "DATABASE_HEALTH_FAILED") });
          return false;
        })
        .finally(() => {
          if (databaseHealthInFlight === check) databaseHealthInFlight = null;
        });
      databaseHealthInFlight = check;
    }
    const timeout = new Promise(resolve => {
      const timer = setTimeout(() => resolve(false), databaseHealthTimeoutMs);
      timer.unref?.();
    });
    const available = await Promise.race([databaseHealthInFlight, timeout]);
    if (!available && checkedAt - databaseHealth.checkedAt >= 5_000) databaseHealth = { available: false, checkedAt };
    return available;
  };
  const rateLimiter = options.rateLimiter || createRateLimiter({
    environment,
    store,
    now: options.now || (() => Date.now()),
    log: details => logRuntimeEvent(details)
  });
  const requireAccountStorage = action => {
    if (authAvailable) return;
    logAuthEvent({ event: `${action}.blocked`, storageAvailable: false, code: "AUTH_STORAGE_UNAVAILABLE" });
    const message = action === "login"
      ? ACCOUNT_ERRORS.signInUnavailable
      : action === "signup"
        ? "Unable to create an account right now. Please try again."
        : action === "google-auth"
          ? ACCOUNT_ERRORS.signInUnavailable
          : "Unable to reset your password right now. Please try again.";
    throw new AccountError(503, message, "AUTH_STORAGE_UNAVAILABLE");
  };
  let realtime;
  const moderation = options.moderation || new ModerationService({
    store,
    now: options.now,
    logError: details => logDatabaseEvent(details)
  });
  const social = options.social || new SocialService({
    store,
    now: options.now,
    isOnline: userId => realtime?.isOnline(userId) || false,
    activeMatchFor: userId => matches.activeMatchFor(userId),
    createPrivateMatch: (challenger, receiver, settings) => matches.createPrivateMatch(challenger, receiver, settings)
  });
  const messaging = options.messaging || new MessagingService({
    store,
    now: options.now,
    isOnline: userId => realtime?.isOnline(userId) || false
  });
  const persistCompletedMatch = async match => {
    if (!match || match.game.status === "active" || match.historyRecorded) return;
    if (match.historyRecording) return match.historyRecording;
    match.historyRecording = (async () => {
      try {
        const record = await accounts.recordGame({
          id: match.id,
          players: match.players,
          minutes: match.minutes,
          mode: match.mode,
          rated: match.rated !== false,
          source: match.source || "matchmaking",
          status: match.game.status,
          winner: match.game.winner,
          moves: match.game.history.map(move => ({ from: move.from, to: move.to, promotion: move.promotion || null })),
          clocks: match.game.clocks,
          createdAt: match.createdAt,
          completedAt: match.updatedAt
        });
        match.ratingResults = record.ratingResults || null;
        match.historyRecorded = true;
      } finally {
        match.historyRecording = null;
      }
    })();
    return match.historyRecording;
  };

  let firstResponseLogged = false;
  const server = createServer(async (req, res) => {
    const requestStartedAt = Date.now();
    const requestPath = String(req.url || "/").split("?", 1)[0];
    res.once("finish", () => {
      const durationMs = Date.now() - requestStartedAt;
      if (!firstResponseLogged) {
        firstResponseLogged = true;
        logRuntimeEvent({
          event: "http.first-response",
          kind: requestPath.startsWith("/api/") ? "api" : requestPath.includes(".") ? "asset" : "page",
          durationMs,
          status: res.statusCode
        });
      }
      if (requestPath === "/api/auth/session") {
        logAuthEvent({ event: "session.performance", durationMs, status: res.statusCode });
      }
    });
    const secureRequest = requestIsSecure(req, proxyTrust);
    applySecurityHeaders(res, { production, secure: secureRequest });

    try {
      const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
      const requestOrigin = String(req.headers.origin || "");
      if (nativeAppOrigins.has(requestOrigin)) {
        res.setHeader("Access-Control-Allow-Origin", requestOrigin);
        res.setHeader("Access-Control-Allow-Credentials", "true");
        res.setHeader("Vary", "Origin");
      }
      if (req.method === "OPTIONS") {
        if (!sameOriginRequest(req, nativeAppOrigins, proxyTrust)) {
          throw new AccountError(403, "Cross-origin request blocked.", "ORIGIN_BLOCKED");
        }
        res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-BoardCalls-Token");
        res.setHeader("Access-Control-Max-Age", "600");
        res.writeHead(204);
        return res.end();
      }
      const cookies = parseCookies(req.headers.cookie);
      const rawToken = cookies.bc_session || String(req.headers["x-boardcalls-token"] || "").trim() || "";
      const secureCookie = secureRequest;
      const requestAddress = clientAddress(req, proxyTrust);
      const takeRateLimit = (scope, maximum, windowMs, subject = requestAddress) => rateLimiter.take(scope, subject, maximum, windowMs);

      if (!["GET", "HEAD"].includes(req.method || "GET") && !sameOriginRequest(req, nativeAppOrigins, proxyTrust)) {
        throw new AccountError(403, "Cross-origin request blocked.", "ORIGIN_BLOCKED");
      }

      const authenticated = async ({ allowSuspended = false, staff = false } = {}) => {
        const user = await accounts.session(rawToken);
        if (!user) throw new AccountError(401, "Please log in to continue.", "AUTH_REQUIRED");
        if (staff) return moderation.assertStaff(user);
        return allowSuspended ? moderation.sessionState(user) : moderation.assertActive(user);
      };

      if (req.method === "GET" && url.pathname === "/api/health") {
        const databaseConnectionReady = await checkDatabaseHealth();
        return sendJSON(res, 200, {
          status: authAvailable && databaseConnectionReady ? "ok" : "degraded",
          emailDelivery: sendEmail.configured === true ? "configured" : "unconfigured",
          database: persistenceMode,
          databaseConnection: databaseConnectionReady ? "ok" : "unavailable",
          accountStorage: persistenceMode,
          authAvailable,
          callRelay: callRelayConfigured ? "configured" : "stun-only"
        });
      }

      if (req.method === "GET" && url.pathname === "/api/config") {
        return sendJSON(res, 200, { privacyContactEmail, countries });
      }

      if (req.method === "GET" && url.pathname === "/api/presence/count") {
        return sendJSON(res, 200, { count: realtime?.onlineCount?.() ?? 0 });
      }

      if (req.method === "GET" && url.pathname === "/.well-known/assetlinks.json") {
        if (!androidAppLinkCertificates.length) {
          return sendJSON(res, 404, { error: "Android App Links are not configured.", code: "APP_LINKS_NOT_CONFIGURED" });
        }
        return sendJSON(res, 200, [{
          relation: ["delegate_permission/common.handle_all_urls"],
          target: {
            namespace: "android_app",
            package_name: "com.boardcall.app",
            sha256_cert_fingerprints: androidAppLinkCertificates
          }
        }], { "Cache-Control": "public, max-age=3600" });
      }

      const publicProfileRoute = /^\/api\/public-profiles\/([^/]+)$/.exec(url.pathname);
      if (req.method === "GET" && publicProfileRoute) {
        const viewer = await accounts.session(rawToken);
        return sendJSON(res, 200, { profile: await social.publicProfile(viewer?.id || null, decodeURIComponent(publicProfileRoute[1])) });
      }

      if (req.method === "GET" && url.pathname === "/api/rtc-config") {
        const user = await authenticated();
        const match = matches.activeMatchFor(user.id);
        if (!match || match.mode !== "call" || match.game.status !== "active") {
          throw new AccountError(403, "Call configuration is available only inside an active Call Mode match.", "CALL_MATCH_REQUIRED");
        }
        return sendJSON(res, 200, rtcConfigForUser(user.id));
      }

      if (req.method === "POST" && url.pathname === "/api/auth/signup") {
        requireAccountStorage("signup");
        await takeRateLimit("auth:signup", 8, 15 * 60 * 1000);
        const result = await accounts.signup(await readJSON(req));
        const nativeSession = nativeAppOrigins.has(requestOrigin);
        return sendJSON(res, 201, { user: await moderation.sessionState(result.user), ...(nativeSession ? { sessionToken: result.session.token } : {}) }, { "Set-Cookie": sessionCookie(result.session.token, { maxAge: result.session.maxAge, secure: secureCookie }) });
      }

      if (req.method === "POST" && url.pathname === "/api/auth/login") {
        requireAccountStorage("login");
        await takeRateLimit("auth:login", 12, 15 * 60 * 1000);
        const result = await accounts.login(await readJSON(req));
        const nativeSession = nativeAppOrigins.has(requestOrigin);
        return sendJSON(res, 200, { user: await moderation.sessionState(result.user), ...(nativeSession ? { sessionToken: result.session.token } : {}) }, { "Set-Cookie": sessionCookie(result.session.token, { maxAge: result.session.maxAge, secure: secureCookie }) });
      }

      if (req.method === "GET" && url.pathname === "/api/auth/session") {
        const sessionUser = await accounts.session(rawToken);
        const user = sessionUser ? await moderation.sessionState(sessionUser) : null;
        return sendJSON(res, 200, {
          authenticated: Boolean(user),
          user,
          config: { privacyContactEmail, countries, googleClientId: process.env.GOOGLE_CLIENT_ID || null }
        });
      }

      if (req.method === "POST" && url.pathname === "/api/auth/logout") {
        await accounts.logout(rawToken);
        return sendJSON(res, 200, { success: true }, { "Set-Cookie": clearSessionCookie({ secure: secureCookie }) });
      }

      if (req.method === "POST" && url.pathname === "/api/auth/oauth/google") {
        requireAccountStorage("google-auth");
        await takeRateLimit("auth:login", 12, 15 * 60 * 1000);
        const { credential, remember } = await readJSON(req);
        if (!credential) throw new AccountError(400, "Missing Google credential.", "INVALID_CREDENTIALS");
        const clientId = process.env.GOOGLE_CLIENT_ID;
        if (!clientId) throw new AccountError(503, "Google authentication is not configured on this server.", "OAUTH_NOT_CONFIGURED");
        const verify = verifyGoogleIdToken(credential, clientId);
        const keys = await getGoogleJwks();
        const identity = verify(keys);

        const existingUser = await accounts.findUserByProvider("google", identity.sub);
        if (existingUser) {
          const session = await accounts.createSession(existingUser.id, Boolean(remember));
          const nativeSession = nativeAppOrigins.has(requestOrigin);
          return sendJSON(res, 200, { user: await moderation.sessionState(existingUser), ...(nativeSession ? { sessionToken: session.token } : {}) }, { "Set-Cookie": sessionCookie(session.token, { maxAge: session.maxAge, secure: secureCookie }) });
        }

        if (identity.email) {
          const emailUser = await accounts.findUserByEmail(identity.email);
          if (emailUser) {
            const pending = await accounts.storePendingOauth({ provider: "google", providerUserId: identity.sub, email: identity.email });
            return sendJSON(res, 200, { needsAccountLinking: true, onboardingToken: pending.token, email: identity.email, expiresAt: pending.expiresAt });
          }
        }

        const pending = await accounts.storePendingOauth({ provider: "google", providerUserId: identity.sub, email: identity.email });
        return sendJSON(res, 200, { needsOnboarding: true, onboardingToken: pending.token, expiresAt: pending.expiresAt });
      }

      if (req.method === "GET" && url.pathname === "/api/auth/oauth/providers") {
        const user = await authenticated(req);
        if (!user) return sendJSON(res, 401, { error: "Authentication required.", code: "UNAUTHORIZED" });
        return sendJSON(res, 200, { providers: await accounts.getLinkedProviders(user.id) });
      }

      if (req.method === "POST" && url.pathname === "/api/auth/oauth/unlink") {
        const user = await authenticated(req);
        if (!user) return sendJSON(res, 401, { error: "Authentication required.", code: "UNAUTHORIZED" });
        const { provider } = await readJSON(req);
        if (!["google"].includes(provider)) throw new AccountError(400, "Invalid provider.", "INVALID_PROVIDER");
        return sendJSON(res, 200, await accounts.unlinkProvider(user.id, provider));
      }

      if (req.method === "GET" && url.pathname === "/api/auth/oauth/google/start") {
        const clientId = process.env.GOOGLE_CLIENT_ID;
        if (!clientId) return sendText(res, 503, "Google authentication is not configured.");
        const appOrigin = (process.env.APP_URL || "").replace(/\/+$/, "") || `https://${req.headers.host || "boardcalls.com"}`;
        const platform = url.searchParams.get("platform") || "web";
        const redirectUri = `${appOrigin}/api/auth/oauth/google/callback`;
        const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
        authUrl.searchParams.set("client_id", clientId);
        authUrl.searchParams.set("redirect_uri", redirectUri);
        authUrl.searchParams.set("response_type", "code");
        authUrl.searchParams.set("scope", "openid email profile");
        authUrl.searchParams.set("access_type", "offline");
        authUrl.searchParams.set("prompt", "select_account");
        if (platform !== "web") authUrl.searchParams.set("state", `platform=${encodeURIComponent(platform)}`);
        res.writeHead(302, { Location: authUrl.toString() });
        return res.end();
      }

      if (req.method === "GET" && url.pathname === "/api/auth/oauth/google/callback") {
        requireAccountStorage("google-auth");
        const code = url.searchParams.get("code");
        const error = url.searchParams.get("error");
        if (error) return sendText(res, 400, `Google authentication failed: ${error}`);
        if (!code) return sendText(res, 400, "Missing authorization code.");
        const clientId = process.env.GOOGLE_CLIENT_ID;
        const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
        if (!clientId || !clientSecret) throw new AccountError(503, "Google authentication is not configured.", "OAUTH_NOT_CONFIGURED");
        const appOrigin = (process.env.APP_URL || "").replace(/\/+$/, "") || `https://${req.headers.host || "boardcalls.com"}`;
        const redirectUri = `${appOrigin}/api/auth/oauth/google/callback`;

        let idToken;
        try {
          const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" }).toString()
          });
          const tokens = await tokenResponse.json();
          if (!tokenResponse.ok || !tokens.id_token) {
            logAuthEvent({ event: "google-oauth.token-exchange-failed", status: tokenResponse.status, googleError: String(tokens.error || "unknown"), code: "OAUTH_TOKEN_EXCHANGE_FAILED" });
            return sendText(res, 400, "Google authentication failed. Please try again.");
          }
          idToken = tokens.id_token;
        } catch (err) {
          if (err instanceof AccountError) throw err;
          logAuthEvent({ event: "google-oauth.token-exchange-error", code: String(err?.code || "OAUTH_NETWORK_ERROR") });
          return sendText(res, 400, "Google authentication failed. Please try again.");
        }

        let identity;
        try {
          const verify = verifyGoogleIdToken(idToken, clientId);
          const keys = await getGoogleJwks();
          identity = verify(keys);
        } catch (err) {
          if (err instanceof AccountError) throw err;
          logAuthEvent({ event: "google-oauth.id-token-verification-failed", code: String(err?.code || "OAUTH_ID_TOKEN_INVALID") });
          return sendText(res, 400, "Google authentication failed. Please try again.");
        }

        const oauthState = url.searchParams.get("state") || "";
        const isNative = oauthState.includes("platform=android");
        const existingUser = await accounts.findUserByProvider("google", identity.sub);
        if (existingUser && !isNative) {
          const session = await accounts.createSession(existingUser.id, false);
          res.writeHead(302, { Location: appOrigin, "Set-Cookie": sessionCookie(session.token, { maxAge: session.maxAge, secure: secureCookie }) });
          return res.end();
        }

        const pending = await accounts.storePendingOauth({ provider: "google", providerUserId: identity.sub, email: identity.email });
        if (isNative) {
          const encodedToken = encodeURIComponent(pending.token);
          res.writeHead(302, { Location: `boardcalls://auth/callback?token=${encodedToken}` });
          return res.end();
        }

        if (existingUser) {
          const session = await accounts.createSession(existingUser.id, false);
          res.writeHead(302, { Location: appOrigin, "Set-Cookie": sessionCookie(session.token, { maxAge: session.maxAge, secure: secureCookie }) });
          return res.end();
        }

        if (identity.email) {
          const emailUser = await accounts.findUserByEmail(identity.email);
          if (emailUser) {
            const emailParam = identity.email ? `&email=${encodeURIComponent(identity.email)}` : "";
            res.writeHead(302, { Location: `${appOrigin}/oauth/link?token=${pending.token}${emailParam}` });
            return res.end();
          }
        }

        const emailParam = identity.email ? `&email=${encodeURIComponent(identity.email)}` : "";
        res.writeHead(302, { Location: `${appOrigin}/oauth/onboard?token=${pending.token}${emailParam}` });
        return res.end();
      }

      if (req.method === "POST" && url.pathname === "/api/auth/native/exchange") {
        requireAccountStorage("google-auth");
        const { token, remember } = await readJSON(req);
        if (!token) throw new AccountError(400, "Missing token.", "INVALID_REQUEST");
        const result = await accounts.exchangeNativeOauth({ token, remember: Boolean(remember) });
        if (result.user) {
          const nativeSession = nativeAppOrigins.has(requestOrigin);
          return sendJSON(res, 200, { user: await moderation.sessionState(result.user), sessionToken: result.session.token, ...(nativeSession ? { sessionToken: result.session.token } : {}) }, { "Set-Cookie": sessionCookie(result.session.token, { maxAge: result.session.maxAge, secure: secureCookie }) });
        }
        return sendJSON(res, 200, result);
      }

      if (req.method === "POST" && url.pathname === "/api/auth/oauth/complete") {
        requireAccountStorage("google-auth");
        const { token, username, gender, remember } = await readJSON(req);
        if (!token || !username) throw new AccountError(400, "Missing required fields.", "INVALID_REQUEST");
        const result = await accounts.completeOauthSignup({ token, username, gender, remember: Boolean(remember) });
        const nativeSession = nativeAppOrigins.has(requestOrigin);
        return sendJSON(res, 200, { user: await moderation.sessionState(result.user), ...(nativeSession ? { sessionToken: result.session.token } : {}) }, { "Set-Cookie": sessionCookie(result.session.token, { maxAge: result.session.maxAge, secure: secureCookie }) });
      }

      if (req.method === "POST" && url.pathname === "/api/auth/oauth/cancel") {
        requireAccountStorage("google-auth");
        const { token } = await readJSON(req);
        if (!token) throw new AccountError(400, "Missing token.", "INVALID_REQUEST");
        await accounts.deletePendingOauth(token);
        return sendJSON(res, 200, { success: true });
      }

      if (req.method === "GET" && url.pathname === "/api/auth/check-username") {
        const username = url.searchParams.get("username");
        return sendJSON(res, 200, await accounts.checkUsername(username));
      }

      if (req.method === "POST" && url.pathname === "/api/auth/password-reset/request") {
        requireAccountStorage("password-reset");
        await takeRateLimit("auth:password-reset-request", 6, 15 * 60 * 1000);
        const { email } = await readJSON(req);
        const result = await accounts.requestPasswordReset(email);
        return sendJSON(res, 202, {
          message: "If an account exists, we sent a password reset code to your email.",
          retryAfter: result.retryAfter || 60
        });
      }

      if (req.method === "POST" && url.pathname === "/api/auth/password-reset/verify") {
        requireAccountStorage("password-reset");
        await takeRateLimit("auth:password-reset-verify", 12, 15 * 60 * 1000);
        return sendJSON(res, 200, await accounts.verifyPasswordReset(await readJSON(req)));
      }

      if (req.method === "POST" && url.pathname === "/api/auth/password-reset/complete") {
        requireAccountStorage("password-reset");
        await takeRateLimit("auth:password-reset-complete", 10, 15 * 60 * 1000);
        await accounts.completePasswordReset(await readJSON(req));
        return sendJSON(res, 200, { success: true });
      }

      if (req.method === "POST" && url.pathname === "/api/auth/password-reset/confirm") {
        requireAccountStorage("password-reset");
        await takeRateLimit("auth:password-reset-confirm", 10, 15 * 60 * 1000);
        await accounts.resetPassword(await readJSON(req));
        return sendJSON(res, 200, { success: true }, { "Set-Cookie": clearSessionCookie({ secure: secureCookie }) });
      }

      if (req.method === "PUT" && url.pathname === "/api/profile/username") {
        const user = await authenticated();
        const { username } = await readJSON(req);
        return sendJSON(res, 200, { user: await accounts.updateUsername(user.id, username) });
      }

      if (req.method === "POST" && url.pathname === "/api/profile/avatar") {
        const user = await authenticated();
        const { dataUrl } = await readJSON(req, 700_000);
        return sendJSON(res, 200, { user: await accounts.updateAvatar(user.id, dataUrl) });
      }

      if (req.method === "POST" && url.pathname === "/api/account/password/request") {
        const user = await authenticated();
        await takeRateLimit("account:password-request", 6, 15 * 60 * 1000, `user:${user.id}`);
        const { currentPassword = null } = await readJSON(req);
        return sendJSON(res, 202, await accounts.requestPasswordChange(user.id, currentPassword));
      }

      if (req.method === "POST" && url.pathname === "/api/account/password/verify") {
        const user = await authenticated();
        await takeRateLimit("account:password-verify", 12, 15 * 60 * 1000, `user:${user.id}`);
        const { code } = await readJSON(req);
        return sendJSON(res, 200, await accounts.verifyPasswordChange({ userId: user.id, code }));
      }

      if (req.method === "POST" && url.pathname === "/api/account/password/complete") {
        const user = await authenticated();
        await takeRateLimit("account:password-complete", 10, 15 * 60 * 1000, `user:${user.id}`);
        const payload = await readJSON(req);
        await accounts.completePasswordChange({ userId: user.id, rawToken, ...payload });
        return sendJSON(res, 200, { success: true });
      }

      if (req.method === "POST" && url.pathname === "/api/account/password/confirm") {
        const user = await authenticated();
        await takeRateLimit("account:password-confirm", 10, 15 * 60 * 1000, `user:${user.id}`);
        const payload = await readJSON(req);
        await accounts.changePassword({ userId: user.id, rawToken, ...payload });
        return sendJSON(res, 200, { success: true });
      }

      if (req.method === "PATCH" && url.pathname === "/api/account/preferences") {
        const user = await authenticated();
        return sendJSON(res, 200, await accounts.updatePreferences(user.id, await readJSON(req)));
      }

      if (req.method === "PATCH" && url.pathname === "/api/account/country") {
        const user = await authenticated();
        const { countryCode = null } = await readJSON(req);
        return sendJSON(res, 200, await accounts.updateCountry(user.id, countryCode));
      }

      if (req.method === "PATCH" && url.pathname === "/api/account/gender") {
        const user = await authenticated();
        const { gender } = await readJSON(req);
        return sendJSON(res, 200, await accounts.updateGender(user.id, gender));
      }

      if (req.method === "POST" && url.pathname === "/api/reports") {
        const user = await authenticated();
        await takeRateLimit("safety:game-report", 8, 60 * 60 * 1000, `user:${user.id}`);
        const payload = await readJSON(req);
        const match = matches.activeMatchFor(user.id);
        if (!match || match.id !== payload.gameId) {
          throw new AccountError(404, "Game could not be reported.", "REPORT_GAME_NOT_FOUND");
        }
        const opponent = match.players.w.id === user.id ? match.players.b : match.players.w;
        return sendJSON(res, 201, await accounts.createReport(user.id, {
          targetUserId: opponent.id,
          gameId: match.id,
          category: payload.category,
          details: payload.details,
          metadata: { mode: match.mode, source: match.source || "matchmaking" }
        }));
      }

      if (req.method === "GET" && url.pathname === "/api/social") {
        return sendJSON(res, 200, await social.overview((await authenticated()).id));
      }

      if (req.method === "GET" && url.pathname === "/api/conversations") {
        return sendJSON(res, 200, await messaging.overview((await authenticated()).id));
      }

      if (req.method === "POST" && url.pathname === "/api/conversations") {
        const user = await authenticated();
        await takeRateLimit("messaging:open-conversation", 40, 15 * 60 * 1000, `user:${user.id}`);
        const { friendId } = await readJSON(req);
        return sendJSON(res, 201, await messaging.openConversation(user.id, String(friendId || "")));
      }

      const conversationRoute = /^\/api\/conversations\/([0-9a-f-]+)(?:\/(messages|read))?$/.exec(url.pathname);
      if (conversationRoute) {
        const user = await authenticated();
        const [, conversationId, action] = conversationRoute;
        if (req.method === "GET" && !action) return sendJSON(res, 200, await messaging.getConversation(user.id, conversationId));
        if (req.method === "POST" && action === "messages") {
          await takeRateLimit("messaging:direct-message", 60, 60 * 1000, `user:${user.id}`);
          const { text } = await readJSON(req);
          return sendJSON(res, 201, await messaging.sendMessage(user.id, conversationId, text));
        }
        if (req.method === "PATCH" && action === "read") return sendJSON(res, 200, await messaging.markRead(user.id, conversationId));
      }

      const reportMessageRoute = /^\/api\/direct-messages\/([0-9a-f-]+)\/report$/.exec(url.pathname);
      if (req.method === "POST" && reportMessageRoute) {
        const user = await authenticated();
        await takeRateLimit("safety:message-report", 8, 60 * 60 * 1000, `user:${user.id}`);
        const { details = "" } = await readJSON(req);
        return sendJSON(res, 201, await messaging.reportMessage(user.id, reportMessageRoute[1], details));
      }

      if (req.method === "GET" && url.pathname === "/api/admin") {
        const user = await authenticated({ staff: true });
        return sendJSON(res, 200, await moderation.dashboard(user.id, url.searchParams.get("query") || ""));
      }

      const adminUserRoute = /^\/api\/admin\/users\/([0-9a-f-]+)\/(warn|ban|unban)$/.exec(url.pathname);
      if (req.method === "POST" && adminUserRoute) {
        const user = await authenticated({ staff: true });
        await takeRateLimit("admin:user-action", 30, 15 * 60 * 1000, `staff:${user.id}`);
        const [, targetUserId, action] = adminUserRoute;
        const payload = await readJSON(req);
        const result = action === "warn"
          ? await moderation.warn(user.id, targetUserId, payload.reason)
          : action === "ban"
            ? await moderation.ban(user.id, targetUserId, payload)
            : await moderation.unban(user.id, targetUserId, payload.reason);
        if (action === "ban") realtime?.disconnectUser(targetUserId, "Account suspended");
        return sendJSON(res, 200, result);
      }

      const adminReportRoute = /^\/api\/admin\/reports\/([0-9a-f-]+)\/(resolve|dismiss)$/.exec(url.pathname);
      if (req.method === "POST" && adminReportRoute) {
        const user = await authenticated({ staff: true });
        await takeRateLimit("admin:report-action", 60, 15 * 60 * 1000, `staff:${user.id}`);
        return sendJSON(res, 200, await moderation.resolveReport(user.id, adminReportRoute[1], adminReportRoute[2]));
      }

      if (req.method === "GET" && url.pathname === "/api/friends") {
        const user = await authenticated();
        const overview = await social.overview(user.id);
        return sendJSON(res, 200, { friends: overview.friends, onlineCount: overview.onlineCount });
      }

      if (req.method === "POST" && url.pathname === "/api/friends") {
        const user = await authenticated();
        await takeRateLimit("social:friend-request", 30, 15 * 60 * 1000, `user:${user.id}`);
        const { username } = await readJSON(req);
        return sendJSON(res, 202, await social.sendFriendRequest(user.id, username));
      }

      const friendRoute = /^\/api\/friends\/([0-9a-f-]+)$/.exec(url.pathname);
      if (req.method === "DELETE" && friendRoute) {
        const user = await authenticated();
        return sendJSON(res, 200, await social.removeFriend(user.id, friendRoute[1]));
      }

      const friendRequestRoute = /^\/api\/friend-requests\/([0-9a-f-]+)\/(accept|decline|block)$/.exec(url.pathname);
      if (req.method === "POST" && friendRequestRoute) {
        const user = await authenticated();
        await takeRateLimit("social:friend-response", 60, 15 * 60 * 1000, `user:${user.id}`);
        return sendJSON(res, 200, await social.respondFriendRequest(user.id, friendRequestRoute[1], friendRequestRoute[2]));
      }

      const blockRoute = /^\/api\/users\/([0-9a-f-]+)\/block$/.exec(url.pathname);
      if (req.method === "POST" && blockRoute) {
        const user = await authenticated();
        await takeRateLimit("social:block", 30, 15 * 60 * 1000, `user:${user.id}`);
        return sendJSON(res, 200, await social.blockUser(user.id, blockRoute[1]));
      }

      const blockByUsernameRoute = /^\/api\/users\/by-username\/([^/]+)\/block$/.exec(url.pathname);
      if (req.method === "POST" && blockByUsernameRoute) {
        const user = await authenticated();
        await takeRateLimit("social:block", 30, 15 * 60 * 1000, `user:${user.id}`);
        return sendJSON(res, 200, await social.blockByUsername(user.id, decodeURIComponent(blockByUsernameRoute[1])));
      }

      const unblockRoute = /^\/api\/blocked-users\/([0-9a-f-]+)$/.exec(url.pathname);
      if (req.method === "DELETE" && unblockRoute) {
        return sendJSON(res, 200, await social.unblockUser((await authenticated()).id, unblockRoute[1]));
      }

      if (req.method === "PATCH" && url.pathname === "/api/notifications/read") {
        const user = await authenticated();
        const { id = null } = await readJSON(req);
        return sendJSON(res, 200, await social.markNotificationsRead(user.id, id));
      }

      if (req.method === "POST" && url.pathname === "/api/challenges") {
        const user = await authenticated();
        await takeRateLimit("social:challenge", 30, 15 * 60 * 1000, `user:${user.id}`);
        const { friendId, ...settings } = await readJSON(req);
        return sendJSON(res, 201, await social.createChallenge(user.id, friendId, settings));
      }

      const challengeRoute = /^\/api\/challenges\/([0-9a-f-]+)\/(accept|decline|cancel)$/.exec(url.pathname);
      if (req.method === "POST" && challengeRoute) {
        const user = await authenticated();
        await takeRateLimit("social:challenge-response", 60, 15 * 60 * 1000, `user:${user.id}`);
        const [, challengeId, action] = challengeRoute;
        const result = action === "cancel"
          ? await social.cancelChallenge(user.id, challengeId)
          : await social.respondChallenge(user.id, challengeId, action);
        return sendJSON(res, 200, result);
      }

      if (req.method === "GET" && url.pathname === "/api/games") {
        const user = await authenticated();
        return sendJSON(res, 200, await accounts.listGames(user.id, url.searchParams.get("limit")));
      }

      const savedGameRoute = /^\/api\/games\/([0-9a-f-]+)$/.exec(url.pathname);
      if (req.method === "GET" && savedGameRoute) {
        const user = await authenticated();
        return sendJSON(res, 200, { game: await accounts.getGame(user.id, savedGameRoute[1]) });
      }

      const gameReviewRoute = /^\/api\/games\/([0-9a-f-]+)\/review$/.exec(url.pathname);
      if (req.method === "GET" && gameReviewRoute) {
        const user = await authenticated();
        return sendJSON(res, 200, { game: await accounts.getGameForViewer(user.id, gameReviewRoute[1]) });
      }

      if (req.method === "GET" && url.pathname === "/api/practice-games") {
        const user = await authenticated();
        return sendJSON(res, 200, await accounts.listPracticeGames(user.id, url.searchParams.get("limit")));
      }

      if (req.method === "POST" && url.pathname === "/api/practice-games") {
        const user = await authenticated();
        return sendJSON(res, 201, await accounts.recordPracticeGame(user.id, await readJSON(req)));
      }

      const practiceGameRoute = /^\/api\/practice-games\/([0-9a-f-]+)$/.exec(url.pathname);
      if (req.method === "GET" && practiceGameRoute) {
        return sendJSON(res, 200, await accounts.getPracticeGame((await authenticated()).id, practiceGameRoute[1]));
      }

      if (req.method === "POST" && url.pathname === "/api/matchmaking/join") {
        const user = await authenticated();
        await takeRateLimit("matchmaking:join", 30, 15 * 60 * 1000, `user:${user.id}`);
        const previousMatch = matches.activeMatchFor(user.id);
        const result = matches.join(user, await readJSON(req));
        await persistCompletedMatch(previousMatch || matches.activeMatchFor(user.id));
        return sendJSON(res, 200, result);
      }

      if (req.method === "GET" && url.pathname === "/api/matchmaking/status") {
        const user = await authenticated();
        const currentMatch = matches.activeMatchFor(user.id);
        const result = matches.status(user);
        await persistCompletedMatch(currentMatch);
        return sendJSON(res, 200, result);
      }

      if (req.method === "DELETE" && url.pathname === "/api/matchmaking") {
        return sendJSON(res, 200, matches.cancel(await authenticated()));
      }

      const matchRoute = /^\/api\/matches\/([0-9a-f-]+)(?:\/(move|resign|draw|messages))?$/.exec(url.pathname);
      if (matchRoute) {
        const user = await authenticated();
        const [, matchId, action] = matchRoute;
        const match = matches.getForUser(matchId, user.id);
        let result;
        let payload = null;
        if (req.method === "GET" && !action) result = matches.snapshot(match, user.id);
        else if (req.method === "POST" && action === "move") {
          payload = await readJSON(req);
          result = matches.move(user, matchId, payload);
        }
        else if (req.method === "POST" && action === "resign") result = matches.resign(user, matchId);
        if (req.method === "POST" && action === "draw") {
          payload = await readJSON(req);
          const { action: drawAction } = payload;
          result = matches.draw(user, matchId, drawAction);
        }
        if (req.method === "POST" && action === "messages") {
          await takeRateLimit("messaging:match-chat", 45, 60 * 1000, `user:${user.id}`);
          payload = await readJSON(req);
          const { text } = payload;
          result = matches.sendMessage(user, matchId, text);
        }
        if (result) {
          await persistCompletedMatch(match);
          if (match.game.status !== "active") result = matches.snapshot(match, user.id);
          if (req.method === "POST") realtime?.broadcastMatch(match, action || "sync", payload?.clientMoveId || null, user.id);
          return sendJSON(res, 200, result);
        }
        return sendJSON(res, 405, { error: "Method not allowed", code: "METHOD_NOT_ALLOWED" });
      }

      if (req.method === "POST" && url.pathname === "/api/validate-move") {
        const payload = await readJSON(req);
        const game = createGame(Number(payload.minutes) || 5);
        for (const savedMove of payload.history || []) {
          if (!playMove(game, savedMove)) return sendJSON(res, 409, { legal: false, reason: "Saved game history is invalid" });
        }
        const record = playMove(game, payload.move || {});
        if (!record) return sendJSON(res, 409, { legal: false, reason: "Move is illegal or promotion choice is missing" });
        return sendJSON(res, 200, {
          legal: true,
          move: { from: record.from, to: record.to, promotion: record.promotion || null, notation: record.notation },
          status: game.status,
          winner: game.winner
        });
      }

      if (url.pathname.startsWith("/api/")) return sendJSON(res, 404, { error: "Not found", code: "NOT_FOUND" });

      if (req.method !== "GET" && req.method !== "HEAD") {
        res.setHeader("Allow", "GET, HEAD");
        return sendText(res, 405, "Method not allowed");
      }

      let requested;
      try {
        requested = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
      } catch {
        return sendText(res, 400, "Invalid URL");
      }

      let filePath = resolve(root, `.${requested}`);
      if (!filePath.startsWith(`${root}${sep}`)) return sendText(res, 403, "Forbidden");

      let isAsset = filePath.startsWith(`${assetsRoot}${sep}`);
      const isPublicFile = publicFiles.has(filePath);
      let info = isAsset || isPublicFile ? await stat(filePath).catch(() => null) : null;
      if (!info?.isFile()) {
        const acceptsHTML = req.headers.accept?.includes("text/html");
        if (!extname(requested) && acceptsHTML) {
          filePath = join(root, "index.html");
          isAsset = false;
          info = await stat(filePath).catch(() => null);
        } else {
          return sendText(res, 404, "Not found");
        }
      }

      const etag = `W/"${info?.size || 0}-${Math.trunc(info?.mtimeMs || 0)}"`;
      const responseHeaders = {
        "Content-Type": mime[extname(filePath)] || "application/octet-stream",
        "Cache-Control": isAsset ? "public, max-age=604800" : "no-cache",
        "ETag": etag,
        ...(info?.mtime ? { "Last-Modified": info.mtime.toUTCString() } : {})
      };
      if (req.headers["if-none-match"] === etag) {
        res.writeHead(304, responseHeaders);
        return res.end();
      }
      const body = await readFile(filePath);
      res.writeHead(200, responseHeaders);
      res.end(req.method === "HEAD" ? undefined : body);
    } catch (error) {
      apiError(res, error);
    }
  });

  realtime = createRealtimeService({
    server,
    accounts,
    matches,
    authenticateRequest: async request => {
      const user = await accounts.session(parseCookies(request.headers.cookie).bc_session || "");
      return user ? moderation.assertActive(user) : null;
    },
    authorizeUser: async userId => {
      return moderation.assertActive({ id: userId });
    },
    originAllowed: request => sameOriginRequest(request, nativeAppOrigins, proxyTrust),
    persistCompletedMatch,
    rtcConfigForUser,
    social
  });
  social.setPublisher(realtime.publishSocial);
  messaging.setPublisher(realtime.publishSocial);
  moderation.setPublisher(realtime.publishSocial);
  let challengeExpiryRunning = false;
  const runChallengeExpiry = async () => {
    if (challengeExpiryRunning) return;
    challengeExpiryRunning = true;
    try {
      await social.expireChallenges();
    } catch (error) {
      console.error("Challenge expiry failed", { code: String(error?.code || "CHALLENGE_EXPIRY_FAILED") });
    } finally {
      challengeExpiryRunning = false;
    }
  };
  const challengeExpiryIntervalMs = Number(options.challengeExpiryIntervalMs) > 0 ? Number(options.challengeExpiryIntervalMs) : 5_000;
  const challengeExpiryTimer = authAvailable ? setInterval(() => { void runChallengeExpiry(); }, challengeExpiryIntervalMs) : null;
  challengeExpiryTimer?.unref?.();
  server.once("close", () => {
    if (challengeExpiryTimer) clearInterval(challengeExpiryTimer);
    if (ownsStore) void store.close?.().catch(error => logDatabaseEvent({ event: "database.close", code: String(error?.code || "DATABASE_CLOSE_FAILED") }));
  });
  server.realtime = realtime;
  server.social = social;
  server.messaging = messaging;
  server.moderation = moderation;
  server.accountStore = store;
  logRuntimeEvent({ event: "server.startup", durationMs: Date.now() - startupStartedAt, ready: true, callRelayConfigured });

  return server;
}

const isMainModule = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  try {
    const configuredPort = Number(process.env.PORT ?? 4173);
    const host = process.env.HOST || "0.0.0.0";
    if (!Number.isInteger(configuredPort) || configuredPort < 1 || configuredPort > 65_535) {
      throw Object.assign(new Error("PORT must be an integer between 1 and 65535"), { code: "PORT_INVALID" });
    }
    const server = await createBoardCallServer();
    server.listen(configuredPort, host, () => {
      console.log(`BoardCalls is listening on http://${host}:${configuredPort}`);
    });
    for (const signal of ["SIGINT", "SIGTERM"]) {
      process.once(signal, () => server.close(() => process.exit(0)));
    }
  } catch (error) {
    console.error("BoardCalls could not start.", { code: String(error?.code || "STARTUP_FAILED") });
    process.exitCode = 1;
  }
}
