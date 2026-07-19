import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createBoardCallServer } from "../server.mjs";

async function startTestApp(options = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), "boardcall-test-"));
  const messages = [];
  let currentTime = Date.now();
  const server = await createBoardCallServer({
    dataDir,
    environment: { NODE_ENV: "test" },
    sendEmail: options.sendEmail || (async message => { messages.push(message); }),
    now: () => currentTime
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  return {
    baseURL: `http://127.0.0.1:${address.port}`,
    messages,
    advance(milliseconds) { currentTime += milliseconds; },
    async close() {
      await new Promise(resolve => server.close(resolve));
      await rm(dataDir, { recursive: true, force: true });
    }
  };
}

async function request(app, path, { method = "GET", body, cookie } = {}) {
  const response = await fetch(`${app.baseURL}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(cookie ? { Cookie: cookie } : {})
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const payload = await response.json();
  return { response, payload, setCookie: response.headers.get("set-cookie") || "" };
}

function sessionFrom(setCookie) {
  return setCookie.split(";")[0];
}

test("secure account, session, avatar, and password flows", async t => {
  const app = await startTestApp();
  t.after(() => app.close());

  const tooShort = await request(app, "/api/auth/signup", { method: "POST", body: { email: "mia@example.com", password: "short" } });
  assert.equal(tooShort.response.status, 400);
  assert.equal(tooShort.payload.error, "Password must be at least 8 characters.");

  const missing = await request(app, "/api/auth/login", { method: "POST", body: { email: "nobody@example.com", password: "anything123" } });
  assert.equal(missing.response.status, 404);
  assert.equal(missing.payload.error, "No account found with this email. Please create an account first.");

  const signup = await request(app, "/api/auth/signup", { method: "POST", body: { email: "Mia@Example.com", password: "correct-horse" } });
  assert.equal(signup.response.status, 202);
  assert.equal(app.messages.length, 1);
  assert.match(app.messages[0].code, /^\d{6}$/);
  const originalCode = app.messages[0].code;

  const earlyResend = await request(app, "/api/auth/signup/resend", { method: "POST", body: { pendingId: signup.payload.pendingId } });
  assert.equal(earlyResend.response.status, 429);

  app.advance(61_000);
  const resent = await request(app, "/api/auth/signup/resend", { method: "POST", body: { pendingId: signup.payload.pendingId } });
  assert.equal(resent.response.status, 200);
  assert.equal(app.messages.length, 2);
  assert.equal(resent.payload.message, "A new verification code has been sent.");
  assert.notEqual(app.messages[1].code, originalCode);

  const invalidatedCode = await request(app, "/api/auth/signup/verify", { method: "POST", body: { pendingId: signup.payload.pendingId, code: originalCode } });
  assert.equal(invalidatedCode.response.status, 400);
  assert.equal(invalidatedCode.payload.error, "Verification code is incorrect.");

  const wrongCode = await request(app, "/api/auth/signup/verify", { method: "POST", body: { pendingId: signup.payload.pendingId, code: "111111" } });
  assert.equal(wrongCode.response.status, 400);
  assert.equal(wrongCode.payload.error, "Verification code is incorrect.");

  const verified = await request(app, "/api/auth/signup/verify", { method: "POST", body: { pendingId: signup.payload.pendingId, code: app.messages[1].code } });
  assert.equal(verified.response.status, 200);
  assert.match(verified.setCookie, /bc_session=/);
  assert.doesNotMatch(verified.setCookie, /Max-Age=2592000/);
  const signupCookie = sessionFrom(verified.setCookie);

  const username = await request(app, "/api/profile/username", { method: "PUT", cookie: signupCookie, body: { username: "rookie_mia" } });
  assert.equal(username.response.status, 200);
  assert.equal(username.payload.user.username, "rookie_mia");

  const duplicate = await request(app, "/api/auth/signup", { method: "POST", body: { email: "mia@example.com", password: "another-pass" } });
  assert.equal(duplicate.response.status, 409);
  assert.equal(duplicate.payload.error, "An account with this email already exists. Please log in instead.");

  const avatarData = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB";
  const avatar = await request(app, "/api/profile/avatar", { method: "POST", cookie: signupCookie, body: { dataUrl: avatarData } });
  assert.equal(avatar.response.status, 200);
  assert.equal(avatar.payload.user.avatar, avatarData);

  const logout = await request(app, "/api/auth/logout", { method: "POST", cookie: signupCookie, body: {} });
  assert.equal(logout.response.status, 200);
  assert.match(logout.setCookie, /Max-Age=0/);
  const loggedOutSession = await request(app, "/api/auth/session", { cookie: signupCookie });
  assert.equal(loggedOutSession.payload.authenticated, false);

  const remembered = await request(app, "/api/auth/login", { method: "POST", body: { email: "mia@example.com", password: "correct-horse", remember: true } });
  assert.equal(remembered.response.status, 200);
  assert.match(remembered.setCookie, /HttpOnly/);
  assert.match(remembered.setCookie, /SameSite=Lax/);
  assert.match(remembered.setCookie, /Max-Age=2592000/);
  const rememberedCookie = sessionFrom(remembered.setCookie);
  const rememberedSession = await request(app, "/api/auth/session", { cookie: rememberedCookie });
  assert.equal(rememberedSession.payload.authenticated, true);

  const resetRequested = await request(app, "/api/auth/password-reset/request", { method: "POST", body: { email: "mia@example.com" } });
  assert.equal(resetRequested.response.status, 202);
  const resetMessage = app.messages.at(-1);
  assert.equal(resetMessage.purpose, "reset-password");
  const wrongReset = await request(app, "/api/auth/password-reset/confirm", { method: "POST", body: { email: "mia@example.com", code: "222222", password: "new-password-123" } });
  assert.equal(wrongReset.response.status, 400);
  const reset = await request(app, "/api/auth/password-reset/confirm", { method: "POST", body: { email: "mia@example.com", code: resetMessage.code, password: "new-password-123" } });
  assert.equal(reset.response.status, 200);

  const oldPassword = await request(app, "/api/auth/login", { method: "POST", body: { email: "mia@example.com", password: "correct-horse" } });
  assert.equal(oldPassword.response.status, 401);
  const newPassword = await request(app, "/api/auth/login", { method: "POST", body: { email: "mia@example.com", password: "new-password-123" } });
  assert.equal(newPassword.response.status, 200);
  const newPasswordCookie = sessionFrom(newPassword.setCookie);

  const changeRequested = await request(app, "/api/account/password/request", { method: "POST", cookie: newPasswordCookie, body: {} });
  assert.equal(changeRequested.response.status, 202);
  const changeMessage = app.messages.at(-1);
  assert.equal(changeMessage.purpose, "change-password");
  const shortChange = await request(app, "/api/account/password/confirm", { method: "POST", cookie: newPasswordCookie, body: { code: changeMessage.code, password: "short" } });
  assert.equal(shortChange.response.status, 400);
  assert.equal(shortChange.payload.error, "Password must be at least 8 characters.");
  const changed = await request(app, "/api/account/password/confirm", { method: "POST", cookie: newPasswordCookie, body: { code: changeMessage.code, password: "final-password-456" } });
  assert.equal(changed.response.status, 200);
  const finalLogin = await request(app, "/api/auth/login", { method: "POST", body: { email: "mia@example.com", password: "final-password-456" } });
  assert.equal(finalLogin.response.status, 200);
});

test("reset requests do not reveal whether an email exists", async t => {
  const app = await startTestApp();
  t.after(() => app.close());
  const result = await request(app, "/api/auth/password-reset/request", { method: "POST", body: { email: "missing@example.com" } });
  assert.equal(result.response.status, 202);
  assert.equal(result.payload.message, "If an account uses that email, a verification code has been sent.");
  assert.equal(app.messages.length, 0);
});

test("expired verification codes are rejected server-side", async t => {
  const app = await startTestApp();
  t.after(() => app.close());
  const signup = await request(app, "/api/auth/signup", { method: "POST", body: { email: "late@example.com", password: "long-enough-password" } });
  assert.equal(signup.response.status, 202);
  const code = app.messages.at(-1).code;
  app.advance(11 * 60 * 1000);
  const expired = await request(app, "/api/auth/signup/verify", { method: "POST", body: { pendingId: signup.payload.pendingId, code } });
  assert.equal(expired.response.status, 410);
  assert.equal(expired.payload.error, "Verification code expired. Please request a new code.");
});

test("verification delivery failures are clear and do not create a pending account", async t => {
  let attempts = 0;
  const app = await startTestApp({
    sendEmail: async () => {
      attempts += 1;
      throw new Error("provider unavailable");
    }
  });
  t.after(() => app.close());

  const first = await request(app, "/api/auth/signup", { method: "POST", body: { email: "delivery@example.com", password: "long-enough-password" } });
  assert.equal(first.response.status, 503);
  assert.equal(first.payload.error, "Verification email could not be sent. Please check your email address or try again later.");

  const second = await request(app, "/api/auth/signup", { method: "POST", body: { email: "delivery@example.com", password: "long-enough-password" } });
  assert.equal(second.response.status, 503);
  assert.equal(attempts, 2);
});

test("failed resend keeps the previous code valid and returns the requested error", async t => {
  const delivered = [];
  const app = await startTestApp({
    sendEmail: async message => {
      if (delivered.length) throw new Error("provider unavailable");
      delivered.push(message);
    }
  });
  t.after(() => app.close());

  const signup = await request(app, "/api/auth/signup", { method: "POST", body: { email: "resend@example.com", password: "long-enough-password" } });
  assert.equal(signup.response.status, 202);
  app.advance(61_000);

  const resend = await request(app, "/api/auth/signup/resend", { method: "POST", body: { pendingId: signup.payload.pendingId } });
  assert.equal(resend.response.status, 503);
  assert.equal(resend.payload.error, "Could not send verification email. Please try again.");

  const verified = await request(app, "/api/auth/signup/verify", { method: "POST", body: { pendingId: signup.payload.pendingId, code: delivered[0].code } });
  assert.equal(verified.response.status, 200);
});

test("verification attempts are limited with the requested error", async t => {
  const app = await startTestApp();
  t.after(() => app.close());
  const signup = await request(app, "/api/auth/signup", { method: "POST", body: { email: "attempts@example.com", password: "long-enough-password" } });

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const incorrect = await request(app, "/api/auth/signup/verify", { method: "POST", body: { pendingId: signup.payload.pendingId, code: "999999" } });
    assert.equal(incorrect.response.status, 400);
  }

  const blocked = await request(app, "/api/auth/signup/verify", { method: "POST", body: { pendingId: signup.payload.pendingId, code: app.messages[0].code } });
  assert.equal(blocked.response.status, 429);
  assert.equal(blocked.payload.error, "Too many attempts. Please request a new code.");
});
