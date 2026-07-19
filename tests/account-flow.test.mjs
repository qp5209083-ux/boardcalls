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

test("signup creates an account and session without email verification", async t => {
  const app = await startTestApp();
  t.after(() => app.close());

  const tooShort = await request(app, "/api/auth/signup", { method: "POST", body: { email: "mia@example.com", password: "short" } });
  assert.equal(tooShort.response.status, 400);
  assert.equal(tooShort.payload.error, "Password must be at least 8 characters.");

  const missing = await request(app, "/api/auth/login", { method: "POST", body: { email: "nobody@example.com", password: "anything123" } });
  assert.equal(missing.response.status, 404);
  assert.equal(missing.payload.error, "No account found with this email. Please create an account first.");

  const signup = await request(app, "/api/auth/signup", { method: "POST", body: { email: "Mia@Example.com", password: "correct-horse" } });
  assert.equal(signup.response.status, 201);
  assert.equal(signup.payload.user.email, "mia@example.com");
  assert.equal(app.messages.length, 0);
  assert.match(signup.setCookie, /bc_session=/);
  const signupCookie = sessionFrom(signup.setCookie);

  const session = await request(app, "/api/auth/session", { cookie: signupCookie });
  assert.equal(session.payload.authenticated, true);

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
});

test("signup succeeds even when no email provider is configured", async t => {
  const app = await startTestApp({ sendEmail: async () => { throw new Error("Email should not be used during signup."); } });
  t.after(() => app.close());

  const signup = await request(app, "/api/auth/signup", { method: "POST", body: { email: "direct@example.com", password: "long-enough-password" } });
  assert.equal(signup.response.status, 201);
  const session = await request(app, "/api/auth/session", { cookie: sessionFrom(signup.setCookie) });
  assert.equal(session.payload.authenticated, true);
});

test("password reset and signed-in password change still use email codes", async t => {
  const app = await startTestApp();
  t.after(() => app.close());

  const signup = await request(app, "/api/auth/signup", { method: "POST", body: { email: "passwords@example.com", password: "original-password" } });
  const initialCookie = sessionFrom(signup.setCookie);

  const resetRequested = await request(app, "/api/auth/password-reset/request", { method: "POST", body: { email: "passwords@example.com" } });
  assert.equal(resetRequested.response.status, 202);
  const resetMessage = app.messages.at(-1);
  assert.equal(resetMessage.purpose, "reset-password");

  const wrongReset = await request(app, "/api/auth/password-reset/confirm", { method: "POST", body: { email: "passwords@example.com", code: "222222", password: "new-password-123" } });
  assert.equal(wrongReset.response.status, 400);
  assert.equal(wrongReset.payload.error, "Verification code is incorrect.");

  const reset = await request(app, "/api/auth/password-reset/confirm", { method: "POST", body: { email: "passwords@example.com", code: resetMessage.code, password: "new-password-123" } });
  assert.equal(reset.response.status, 200);

  const invalidatedSession = await request(app, "/api/auth/session", { cookie: initialCookie });
  assert.equal(invalidatedSession.payload.authenticated, false);
  const login = await request(app, "/api/auth/login", { method: "POST", body: { email: "passwords@example.com", password: "new-password-123" } });
  assert.equal(login.response.status, 200);
  const loginCookie = sessionFrom(login.setCookie);

  const changeRequested = await request(app, "/api/account/password/request", { method: "POST", cookie: loginCookie, body: {} });
  assert.equal(changeRequested.response.status, 202);
  const changeMessage = app.messages.at(-1);
  assert.equal(changeMessage.purpose, "change-password");
  const changed = await request(app, "/api/account/password/confirm", { method: "POST", cookie: loginCookie, body: { code: changeMessage.code, password: "final-password-456" } });
  assert.equal(changed.response.status, 200);
  const finalLogin = await request(app, "/api/auth/login", { method: "POST", body: { email: "passwords@example.com", password: "final-password-456" } });
  assert.equal(finalLogin.response.status, 200);
});

test("password reset requests do not reveal whether an email exists", async t => {
  const app = await startTestApp();
  t.after(() => app.close());
  const result = await request(app, "/api/auth/password-reset/request", { method: "POST", body: { email: "missing@example.com" } });
  assert.equal(result.response.status, 202);
  assert.equal(result.payload.message, "If an account uses that email, a verification code has been sent.");
  assert.equal(app.messages.length, 0);
});

test("expired password reset codes are rejected server-side", async t => {
  const app = await startTestApp();
  t.after(() => app.close());
  await request(app, "/api/auth/signup", { method: "POST", body: { email: "late@example.com", password: "long-enough-password" } });
  await request(app, "/api/auth/password-reset/request", { method: "POST", body: { email: "late@example.com" } });
  const code = app.messages.at(-1).code;
  app.advance(11 * 60 * 1000);
  const expired = await request(app, "/api/auth/password-reset/confirm", { method: "POST", body: { email: "late@example.com", code, password: "replacement-password" } });
  assert.equal(expired.response.status, 410);
  assert.equal(expired.payload.error, "Verification code expired. Please request a new code.");
});
