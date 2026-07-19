import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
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
    logEmailError: options.logEmailError,
    now: () => currentTime
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  return {
    baseURL: `http://127.0.0.1:${address.port}`,
    dataDir,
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

function differentCode(code) {
  return String((Number(code) + 1) % 10_000).padStart(4, "0");
}

test("signup sends a welcome email but creates the session without verification", async t => {
  const app = await startTestApp();
  t.after(() => app.close());

  const tooShort = await request(app, "/api/auth/signup", { method: "POST", body: { email: "mia@example.com", password: "short" } });
  assert.equal(tooShort.response.status, 400);
  assert.equal(tooShort.payload.error, "Password must be at least 8 characters.");

  const signup = await request(app, "/api/auth/signup", { method: "POST", body: { email: "Mia@Example.com", password: "correct-horse" } });
  assert.equal(signup.response.status, 201);
  assert.equal(signup.payload.user.email, "mia@example.com");
  assert.equal(app.messages.length, 1);
  assert.deepEqual(app.messages[0], { to: "mia@example.com", purpose: "welcome", username: "player" });
  assert.match(signup.setCookie, /bc_session=/);
  const signupCookie = sessionFrom(signup.setCookie);

  const session = await request(app, "/api/auth/session", { cookie: signupCookie });
  assert.equal(session.payload.authenticated, true);
  const username = await request(app, "/api/profile/username", { method: "PUT", cookie: signupCookie, body: { username: "rookie_mia" } });
  assert.equal(username.response.status, 200);

  const duplicate = await request(app, "/api/auth/signup", { method: "POST", body: { email: "mia@example.com", password: "another-pass" } });
  assert.equal(duplicate.response.status, 409);

  const logout = await request(app, "/api/auth/logout", { method: "POST", cookie: signupCookie, body: {} });
  assert.equal(logout.response.status, 200);
  assert.match(logout.setCookie, /Max-Age=0/);
});

test("signup is never blocked when the optional welcome email cannot be delivered", async t => {
  const failures = [];
  const app = await startTestApp({
    sendEmail: async () => { throw new Error("provider unavailable"); },
    logEmailError: details => failures.push(details)
  });
  t.after(() => app.close());

  const signup = await request(app, "/api/auth/signup", { method: "POST", body: { email: "direct@example.com", password: "long-enough-password" } });
  assert.equal(signup.response.status, 201);
  const session = await request(app, "/api/auth/session", { cookie: sessionFrom(signup.setCookie) });
  assert.equal(session.payload.authenticated, true);
  assert.deepEqual(failures, [{ purpose: "welcome", code: "EMAIL_SEND_FAILED" }]);
});

test("four-digit reset and signed-in change codes use staged, single-use proof flows", async t => {
  const app = await startTestApp();
  t.after(() => app.close());

  const signup = await request(app, "/api/auth/signup", { method: "POST", body: { email: "passwords@example.com", password: "original-password" } });
  const initialCookie = sessionFrom(signup.setCookie);

  const resetRequested = await request(app, "/api/auth/password-reset/request", { method: "POST", body: { email: "passwords@example.com" } });
  assert.equal(resetRequested.response.status, 202);
  assert.equal(resetRequested.payload.message, "If an account exists, we sent a password reset code to your email.");
  const resetMessage = app.messages.at(-1);
  assert.equal(resetMessage.purpose, "reset-password");
  assert.match(resetMessage.code, /^\d{4}$/);
  const stored = JSON.parse(await readFile(join(app.dataDir, "boardcall-accounts.json"), "utf8"));
  assert.equal(Object.hasOwn(stored.resets[0], "code"), false);
  assert.match(stored.resets[0].codeHash, /^[a-f0-9]{64}$/);

  const wrongReset = await request(app, "/api/auth/password-reset/verify", { method: "POST", body: { email: "passwords@example.com", code: differentCode(resetMessage.code) } });
  assert.equal(wrongReset.response.status, 400);
  assert.equal(wrongReset.payload.error, "Code is incorrect.");

  const verified = await request(app, "/api/auth/password-reset/verify", { method: "POST", body: { email: "passwords@example.com", code: resetMessage.code } });
  assert.equal(verified.response.status, 200);
  assert.ok(verified.payload.proof);
  assert.equal(Object.hasOwn(verified.payload, "code"), false);

  const short = await request(app, "/api/auth/password-reset/complete", { method: "POST", body: { email: "passwords@example.com", proof: verified.payload.proof, password: "short" } });
  assert.equal(short.response.status, 400);
  assert.equal(short.payload.error, "Password must be at least 8 characters.");

  const reset = await request(app, "/api/auth/password-reset/complete", { method: "POST", body: { email: "passwords@example.com", proof: verified.payload.proof, password: "new-password-123" } });
  assert.equal(reset.response.status, 200);
  const reused = await request(app, "/api/auth/password-reset/complete", { method: "POST", body: { email: "passwords@example.com", proof: verified.payload.proof, password: "another-password" } });
  assert.equal(reused.response.status, 410);

  const invalidatedSession = await request(app, "/api/auth/session", { cookie: initialCookie });
  assert.equal(invalidatedSession.payload.authenticated, false);
  const login = await request(app, "/api/auth/login", { method: "POST", body: { email: "passwords@example.com", password: "new-password-123" } });
  assert.equal(login.response.status, 200);
  const loginCookie = sessionFrom(login.setCookie);

  const wrongCurrent = await request(app, "/api/account/password/request", { method: "POST", cookie: loginCookie, body: { currentPassword: "wrong-password" } });
  assert.equal(wrongCurrent.response.status, 401);
  assert.equal(wrongCurrent.payload.error, "Current password is incorrect.");
  const changeRequested = await request(app, "/api/account/password/request", { method: "POST", cookie: loginCookie, body: { currentPassword: "new-password-123" } });
  assert.equal(changeRequested.response.status, 202);
  const changeMessage = app.messages.at(-1);
  assert.equal(changeMessage.purpose, "change-password");
  assert.match(changeMessage.code, /^\d{4}$/);
  const changeVerified = await request(app, "/api/account/password/verify", { method: "POST", cookie: loginCookie, body: { code: changeMessage.code } });
  assert.equal(changeVerified.response.status, 200);
  const changed = await request(app, "/api/account/password/complete", { method: "POST", cookie: loginCookie, body: { proof: changeVerified.payload.proof, password: "final-password-456" } });
  assert.equal(changed.response.status, 200);

  const oldLogin = await request(app, "/api/auth/login", { method: "POST", body: { email: "passwords@example.com", password: "new-password-123" } });
  assert.equal(oldLogin.response.status, 401);
  const finalLogin = await request(app, "/api/auth/login", { method: "POST", body: { email: "passwords@example.com", password: "final-password-456" } });
  assert.equal(finalLogin.response.status, 200);
});

test("reset requests protect account privacy and enforce the resend cooldown", async t => {
  const app = await startTestApp();
  t.after(() => app.close());

  const missing = await request(app, "/api/auth/password-reset/request", { method: "POST", body: { email: "missing@example.com" } });
  assert.equal(missing.response.status, 202);
  assert.equal(missing.payload.message, "If an account exists, we sent a password reset code to your email.");
  assert.equal(app.messages.length, 0);

  await request(app, "/api/auth/signup", { method: "POST", body: { email: "resend@example.com", password: "long-enough-password" } });
  await request(app, "/api/auth/password-reset/request", { method: "POST", body: { email: "resend@example.com" } });
  const original = app.messages.at(-1);
  const countBeforeCooldownRequest = app.messages.length;
  await request(app, "/api/auth/password-reset/request", { method: "POST", body: { email: "resend@example.com" } });
  assert.equal(app.messages.length, countBeforeCooldownRequest);

  app.advance(61_000);
  await request(app, "/api/auth/password-reset/request", { method: "POST", body: { email: "resend@example.com" } });
  const replacement = app.messages.at(-1);
  assert.notEqual(replacement.code, original.code);
  const oldCode = await request(app, "/api/auth/password-reset/verify", { method: "POST", body: { email: "resend@example.com", code: original.code } });
  assert.equal(oldCode.response.status, 400);
  const newCode = await request(app, "/api/auth/password-reset/verify", { method: "POST", body: { email: "resend@example.com", code: replacement.code } });
  assert.equal(newCode.response.status, 200);
});

test("expired codes and five wrong attempts require a new reset code", async t => {
  const app = await startTestApp();
  t.after(() => app.close());
  await request(app, "/api/auth/signup", { method: "POST", body: { email: "late@example.com", password: "long-enough-password" } });
  await request(app, "/api/auth/password-reset/request", { method: "POST", body: { email: "late@example.com" } });
  const expiredCode = app.messages.at(-1).code;
  app.advance(11 * 60 * 1000);
  const expired = await request(app, "/api/auth/password-reset/verify", { method: "POST", body: { email: "late@example.com", code: expiredCode } });
  assert.equal(expired.response.status, 410);
  assert.equal(expired.payload.error, "Code expired. Please request a new code.");

  await request(app, "/api/auth/password-reset/request", { method: "POST", body: { email: "late@example.com" } });
  const currentCode = app.messages.at(-1).code;
  const wrongCode = differentCode(currentCode);
  for (let attempt = 1; attempt <= 5; attempt++) {
    const result = await request(app, "/api/auth/password-reset/verify", { method: "POST", body: { email: "late@example.com", code: wrongCode } });
    assert.equal(result.response.status, attempt === 5 ? 429 : 400);
  }
  const invalidated = await request(app, "/api/auth/password-reset/verify", { method: "POST", body: { email: "late@example.com", code: currentCode } });
  assert.equal(invalidated.response.status, 400);
});

test("a password-email provider failure returns the required neutral error", async t => {
  const app = await startTestApp({ sendEmail: async message => {
    if (message.purpose !== "welcome") throw new Error("provider unavailable");
  } });
  t.after(() => app.close());
  await request(app, "/api/auth/signup", { method: "POST", body: { email: "failure@example.com", password: "long-enough-password" } });
  const failed = await request(app, "/api/auth/password-reset/request", { method: "POST", body: { email: "failure@example.com" } });
  assert.equal(failed.response.status, 503);
  assert.equal(failed.payload.error, "Could not send email. Please try again later.");
});
