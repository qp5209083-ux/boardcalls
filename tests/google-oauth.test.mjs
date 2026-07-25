import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { AccountService, AccountStore } from "../account-service.mjs";

async function createTestService(options = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), "boardcall-oauth-test-"));
  const store = await new AccountStore(dataDir).initialize();
  let currentTime = Date.now();
  const accounts = new AccountService({
    store,
    sendEmail: async () => {},
    logEmailError: () => {},
    logAuthEvent: () => {},
    now: options.now || (() => currentTime)
  });
  return {
    accounts,
    dataDir,
    store,
    advance(ms) { currentTime += ms; },
    now() { return currentTime; },
    async close() {
      await rm(dataDir, { recursive: true, force: true });
    }
  };
}

test("oauthLogin creates a new user with passwordHash null when Google user does not exist", async t => {
  const app = await createTestService();
  t.after(() => app.close());

  const result = await app.accounts.oauthLogin({
    provider: "google",
    providerUserId: "google-user-123",
    email: "new.google@example.com"
  });

  assert.ok(result.user);
  assert.equal(result.user.email, "new.google@example.com");
  assert.equal(result.user.id.length, 36);
  assert.equal(result.session.token.length >= 32, true);

  const database = await app.store.read(db => db);
  const createdUser = database.users.find(u => u.email === "new.google@example.com");
  assert.ok(createdUser);
  assert.equal(createdUser.passwordHash, null, "OAuth users must have null passwordHash");
  assert.equal(createdUser.username, "newgoogle", "OAuth users must get a username from their email local part");
  assert.equal(createdUser.rating, 400);
  assert.equal(createdUser.wins, 0);
  assert.equal(createdUser.losses, 0);
  assert.equal(createdUser.role, "user");
  assert.equal(createdUser.accountStatus, "active");

  const providerLink = database.identityProviders.find(p => p.providerUserId === "google-user-123");
  assert.ok(providerLink);
  assert.equal(providerLink.provider, "google");
  assert.equal(providerLink.userId, createdUser.id);
  assert.equal(providerLink.email, "new.google@example.com");
});

test("oauthLogin links to existing email/password user when Google email matches", async t => {
  const app = await createTestService();
  t.after(() => app.close());

  const signup = await app.accounts.signup({
    email: "existing@example.com",
    password: "correct-horse-battery-staple",
    gender: "male"
  });

  const result = await app.accounts.oauthLogin({
    provider: "google",
    providerUserId: "google-user-456",
    email: "Existing@Example.com"
  });

  assert.ok(result.user);
  assert.equal(result.user.email, "existing@example.com");
  assert.equal(result.user.id, signup.user.id, "Must link to the existing user, not create a duplicate");

  const database = await app.store.read(db => db);
  const users = database.users.filter(u => u.email === "existing@example.com");
  assert.equal(users.length, 1, "Must not create duplicate account");

  const providerLink = database.identityProviders.find(p => p.providerUserId === "google-user-456");
  assert.ok(providerLink);
  assert.equal(providerLink.userId, signup.user.id);
});

test("oauthLogin signs in a returning Google user with the same provider ID", async t => {
  const app = await createTestService();
  t.after(() => app.close());

  const first = await app.accounts.oauthLogin({
    provider: "google",
    providerUserId: "returning-user-789",
    email: "returning@example.com"
  });

  const second = await app.accounts.oauthLogin({
    provider: "google",
    providerUserId: "returning-user-789",
    email: "returning@example.com"
  });

  assert.equal(second.user.id, first.user.id, "Must return the same account");

  const database = await app.store.read(db => db);
  const usersWithEmail = database.users.filter(u => u.email === "returning@example.com");
  assert.equal(usersWithEmail.length, 1, "Must not create a duplicate");

  const providerLinks = database.identityProviders.filter(p => p.providerUserId === "returning-user-789");
  assert.equal(providerLinks.length, 1, "Must not duplicate the provider link");
});

test("oauthLogin creates a new session on each sign-in", async t => {
  const app = await createTestService();
  t.after(() => app.close());

  const first = await app.accounts.oauthLogin({
    provider: "google",
    providerUserId: "session-test-user",
    email: "session@example.com"
  });

  const second = await app.accounts.oauthLogin({
    provider: "google",
    providerUserId: "session-test-user",
    email: "session@example.com"
  });

  assert.notEqual(first.session.token, second.session.token, "Must create a fresh session token each time");
});

test("oauthLogin handles Google user with null email (generates internal email)", async t => {
  const app = await createTestService();
  t.after(() => app.close());

  const result = await app.accounts.oauthLogin({
    provider: "google",
    providerUserId: "no-email-user",
    email: null
  });

  assert.ok(result.user);
  assert.ok(result.user.email.endsWith("@boardcalls.internal"), "Must generate an internal email");
  assert.match(result.user.email, /^google_no-email-user@boardcalls\.internal$/);

  const database = await app.store.read(db => db);
  const createdUser = database.users.find(u => u.email.includes("no-email-user"));
  assert.ok(createdUser);
  assert.equal(createdUser.passwordHash, null);
});

test("oauthLogin assigns required fields with safe defaults for new Google users", async t => {
  const app = await createTestService();
  t.after(() => app.close());

  const result = await app.accounts.oauthLogin({
    provider: "google",
    providerUserId: "safe-defaults-user",
    email: "safe@example.com"
  });

  assert.ok(result.user);
  assert.equal(result.user.role, "user");
  assert.equal(result.user.accountStatus, "active");
  assert.equal(result.user.rating, 400);
  assert.equal(result.user.wins, 0);
  assert.equal(result.user.losses, 0);
  assert.equal(result.user.gender, null);
  assert.equal(result.user.username, "safe", "Username generated from email local part");
  assert.equal(result.user.avatar, null);
  assert.equal(result.user.countryCode, null);
  assert.deepEqual(result.user.preferences?.theme, "system");
  assert.ok(typeof result.user.createdAt === "number");
});

test("oauthLogin a second Google user with a different ID but same email links to the first account", async t => {
  const app = await createTestService();
  t.after(() => app.close());

  const first = await app.accounts.oauthLogin({
    provider: "google",
    providerUserId: "first-google-id",
    email: "same-email@example.com"
  });

  const second = await app.accounts.oauthLogin({
    provider: "google",
    providerUserId: "second-google-id",
    email: "same-email@example.com"
  });

  assert.equal(second.user.id, first.user.id, "Must link second Google ID to the same account");

  const database = await app.store.read(db => db);
  const links = database.identityProviders.filter(p => p.userId === first.user.id);
  assert.equal(links.length, 2, "Both Google provider IDs should be linked");
  assert.ok(links.some(p => p.providerUserId === "first-google-id"));
  assert.ok(links.some(p => p.providerUserId === "second-google-id"));
});

test("getLinkedProviders returns linked providers for a user", async t => {
  const app = await createTestService();
  t.after(() => app.close());

  const result = await app.accounts.oauthLogin({
    provider: "google",
    providerUserId: "linked-provider-test",
    email: "linked@example.com"
  });

  const providers = await app.accounts.getLinkedProviders(result.user.id);
  assert.equal(providers.length, 1);
  assert.equal(providers[0].provider, "google");
  assert.equal(providers[0].email, "linked@example.com");
});

test("unlinkProvider removes a linked provider when user has a password", async t => {
  const app = await createTestService();
  t.after(() => app.close());

  const result = await app.accounts.oauthLogin({
    provider: "google",
    providerUserId: "unlink-test-user",
    email: "unlink@example.com"
  });

  await app.store.mutate(database => {
    const user = database.users.find(u => u.id === result.user.id);
    user.passwordHash = "scrypt-v1$fake$hash";
  });

  const unlink = await app.accounts.unlinkProvider(result.user.id, "google");
  assert.equal(unlink.removed, "google");

  const providers = await app.accounts.getLinkedProviders(result.user.id);
  assert.equal(providers.length, 0);
});

test("unlinkProvider refuses to unlink if no password and only one provider", async t => {
  const app = await createTestService();
  t.after(() => app.close());

  const result = await app.accounts.oauthLogin({
    provider: "google",
    providerUserId: "only-provider-user",
    email: "only@example.com"
  });

  await assert.rejects(
    () => app.accounts.unlinkProvider(result.user.id, "google"),
    error => error.code === "LAST_AUTH_METHOD"
  );
});

test("oauthLogin throws on unsupported provider", async t => {
  const app = await createTestService();
  t.after(() => app.close());

  await assert.rejects(
    () => app.accounts.oauthLogin({
      provider: "apple",
      providerUserId: "apple-user",
      email: "apple@example.com"
    }),
    error => error.code === "INVALID_PROVIDER"
  );
});

test("oauthLogin throws on missing providerUserId", async t => {
  const app = await createTestService();
  t.after(() => app.close());

  await assert.rejects(
    () => app.accounts.oauthLogin({
      provider: "google",
      providerUserId: "",
      email: "missing-sub@example.com"
    }),
    error => error.code === "INVALID_CREDENTIALS"
  );
});

test("oauthLogin stores valid session records (regression: session.record vs session wrapper)", async t => {
  const app = await createTestService();
  t.after(() => app.close());

  const result = await app.accounts.oauthLogin({
    provider: "google",
    providerUserId: "session-regression",
    email: "session-regression@example.com"
  });

  const database = await app.store.read(db => db);
  const userSessions = database.sessions.filter(s => s.userId === result.user.id);
  assert.equal(userSessions.length, 1);

  const s = userSessions[0];
  assert.ok(s.id, "Session must have id");
  assert.equal(s.userId, result.user.id, "Session userId must match");
  assert.ok(s.tokenHash, "Session must have tokenHash");
  assert.equal(typeof s.createdAt, "number");
  assert.equal(typeof s.lastSeenAt, "number");
  assert.equal(typeof s.expiresAt, "number");
  assert.ok(s.expiresAt > s.createdAt, "expiresAt must be after createdAt");
  assert.ok(!("token" in s), "Session must not be a wrapper with token property");
  assert.ok(!("record" in s), "Session must not be a wrapper with record property");
  assert.ok(!("maxAge" in s), "Session must not be a wrapper with maxAge property");
});

test("oauthLogin session records are valid for all three code paths", async t => {
  const app = await createTestService();
  t.after(() => app.close());

  const r1 = await app.accounts.oauthLogin({
    provider: "google", providerUserId: "path-new", email: "path-new@example.com"
  });
  const db1 = await app.store.read(db => db);
  const s1 = db1.sessions.filter(s => s.userId === r1.user.id);
  assert.ok(s1.every(s => s.id && s.userId && s.tokenHash), "New user: session fields valid");

  await app.accounts.signup({
    email: "path-existing@example.com", password: "valid-pass-123", gender: "female"
  });
  const r2 = await app.accounts.oauthLogin({
    provider: "google", providerUserId: "path-link", email: "path-existing@example.com"
  });
  const db2 = await app.store.read(db => db);
  const s2 = db2.sessions.filter(s => s.userId === r2.user.id);
  assert.ok(s2.every(s => s.id && s.userId && s.tokenHash), "Link path: session fields valid");

  const r3 = await app.accounts.oauthLogin({
    provider: "google", providerUserId: "path-new", email: "path-new@example.com"
  });
  const db3 = await app.store.read(db => db);
  const s3 = db3.sessions.filter(s => s.userId === r3.user.id);
  assert.equal(s3.length, 2, "Returning user: 2 total sessions");
  assert.ok(s3.every(s => s.id && s.userId && s.tokenHash), "Returning path: session fields valid");
});

test("oauthLogin username generation from email local part", async t => {
  const app = await createTestService();
  t.after(() => app.close());

  const r1 = await app.accounts.oauthLogin({
    provider: "google", providerUserId: "user-gen-1", email: "john.doe@example.com"
  });
  const db1 = await app.store.read(db => db);
  const u1 = db1.users.find(u => u.id === r1.user.id);
  assert.equal(u1.username, "johndoe", "Username should be the email local part with dots removed");

  const r2 = await app.accounts.oauthLogin({
    provider: "google", providerUserId: "user-gen-2", email: "a@example.com"
  });
  const db2 = await app.store.read(db => db);
  const u2 = db2.users.find(u => u.id === r2.user.id);
  assert.equal(u2.username, null, "Username should be null for short local part");

  const r3 = await app.accounts.oauthLogin({
    provider: "google", providerUserId: "user-gen-3", email: null
  });
  const db3 = await app.store.read(db => db);
  const u3 = db3.users.find(u => u.id === r3.user.id);
  assert.equal(u3.username, null, "Username should be null when no email");
});

test("storePendingOauth creates a pending record and completeOauthSignup creates the user", async t => {
  const app = await createTestService();
  t.after(() => app.close());

  const pending = await app.accounts.storePendingOauth({ provider: "google", providerUserId: "onboard-new", email: "onboard-new@example.com" });
  assert.ok(pending.token, "Should return a token");
  assert.ok(pending.expiresAt > Date.now(), "Should have future expiry");

  const result = await app.accounts.completeOauthSignup({ token: pending.token, username: "onboarduser", gender: "female" });
  assert.ok(result.user);
  assert.equal(result.user.email, "onboard-new@example.com");
  assert.equal(result.user.username, "onboarduser");
  assert.equal(result.user.gender, "female");

  const database = await app.store.read(db => db);
  const user = database.users.find(u => u.id === result.user.id);
  assert.ok(user);
  assert.equal(user.passwordHash, null);
  const link = database.identityProviders.find(p => p.userId === result.user.id);
  assert.ok(link);
  assert.equal(link.provider, "google");
  assert.equal(link.providerUserId, "onboard-new");
  const sessions = database.sessions.filter(s => s.userId === result.user.id);
  assert.equal(sessions.length, 1);
  assert.ok(sessions[0].tokenHash);
});

test("findUserByProvider finds existing Google user after onboarding", async t => {
  const app = await createTestService();
  t.after(() => app.close());

  const pending = await app.accounts.storePendingOauth({ provider: "google", providerUserId: "find-provider-user", email: "find-provider@example.com" });
  await app.accounts.completeOauthSignup({ token: pending.token, username: "findprovider", gender: "male" });

  const user = await app.accounts.findUserByProvider("google", "find-provider-user");
  assert.ok(user);
  assert.equal(user.email, "find-provider@example.com");

  const noUser = await app.accounts.findUserByProvider("google", "nonexistent");
  assert.equal(noUser, null);
});

test("findUserByEmail finds existing user", async t => {
  const app = await createTestService();
  t.after(() => app.close());

  await app.accounts.signup({ email: "find-email@example.com", password: "test-pass-1234", gender: "male" });
  const user = await app.accounts.findUserByEmail("Find-Email@Example.com");
  assert.ok(user);
  assert.equal(user.email, "find-email@example.com");
  const noUser = await app.accounts.findUserByEmail("notfound@example.com");
  assert.equal(noUser, null);
});

test("completeOauthSignup rejects taken username", async t => {
  const app = await createTestService();
  t.after(() => app.close());

  const signupResult = await app.accounts.signup({ email: "existing@example.com", password: "test-pass-1234", gender: "female" });
  await app.accounts.updateUsername(signupResult.user.id, "existing");
  const pending = await app.accounts.storePendingOauth({ provider: "google", providerUserId: "taken-username", email: "taken@example.com" });

  await assert.rejects(
    () => app.accounts.completeOauthSignup({ token: pending.token, username: "existing", gender: "male" }),
    err => err.code === "USERNAME_TAKEN"
  );
});

test("completeOauthSignup rejects invalid username", async t => {
  const app = await createTestService();
  t.after(() => app.close());

  const pending = await app.accounts.storePendingOauth({ provider: "google", providerUserId: "invalid-user", email: "invalid@example.com" });

  await assert.rejects(
    () => app.accounts.completeOauthSignup({ token: pending.token, username: "ab", gender: "male" }),
    err => err.code === "INVALID_USERNAME"
  );
});

test("completeOauthSignup rejects missing gender", async t => {
  const app = await createTestService();
  t.after(() => app.close());

  const pending = await app.accounts.storePendingOauth({ provider: "google", providerUserId: "no-gender-user", email: "nogender@example.com" });

  await assert.rejects(
    () => app.accounts.completeOauthSignup({ token: pending.token, username: "nogenderuser", gender: "" }),
    err => err.code === "INVALID_GENDER"
  );
});

test("getPendingOauth rejects expired onboarding session", async t => {
  const app = await createTestService();
  t.after(() => app.close());

  const pending = await app.accounts.storePendingOauth({ provider: "google", providerUserId: "expired-user", email: "expired@example.com" });

  app.advance(20 * 60 * 1000);

  await assert.rejects(
    () => app.accounts.getPendingOauth(pending.token),
    err => err.code === "ONBOARDING_EXPIRED"
  );
});

test("deletePendingOauth removes pending record", async t => {
  const app = await createTestService();
  t.after(() => app.close());

  const pending = await app.accounts.storePendingOauth({ provider: "google", providerUserId: "delete-test", email: "delete@example.com" });
  await app.accounts.deletePendingOauth(pending.token);

  await assert.rejects(
    () => app.accounts.getPendingOauth(pending.token),
    err => err.code === "ONBOARDING_NOT_FOUND"
  );
});

test("checkUsername returns availability", async t => {
  const app = await createTestService();
  t.after(() => app.close());

  const signupResult = await app.accounts.signup({ email: "check-user@example.com", password: "test-pass-1234", gender: "male" });
  await app.accounts.updateUsername(signupResult.user.id, "takenuser");

  const taken = await app.accounts.checkUsername("takenuser");
  assert.equal(taken.available, false);

  const free = await app.accounts.checkUsername("available-user");
  assert.equal(free.available, true);

  const empty = await app.accounts.checkUsername("");
  assert.equal(empty.available, false);
});

test("exchangeNativeOauth returns needsOnboarding for new Google user", async t => {
  const app = await createTestService();
  t.after(() => app.close());

  const pending = await app.accounts.storePendingOauth({ provider: "google", providerUserId: "exchange-new", email: "exchange-new@example.com" });
  const result = await app.accounts.exchangeNativeOauth({ token: pending.token });
  assert.ok(result.needsOnboarding);
  assert.ok(result.onboardingToken);
});

test("exchangeNativeOauth returns user+session for existing Google user", async t => {
  const app = await createTestService();
  t.after(() => app.close());

  const pending = await app.accounts.storePendingOauth({ provider: "google", providerUserId: "exchange-existing", email: "exchange-existing@example.com" });
  await app.accounts.completeOauthSignup({ token: pending.token, username: "exchangeuser", gender: "male" });

  const pending2 = await app.accounts.storePendingOauth({ provider: "google", providerUserId: "exchange-existing", email: "exchange-existing@example.com" });
  const result = await app.accounts.exchangeNativeOauth({ token: pending2.token });
  assert.ok(result.user);
  assert.ok(result.session);
  assert.equal(result.user.email, "exchange-existing@example.com");
});

test("exchangeNativeOauth returns needsAccountLinking for email match", async t => {
  const app = await createTestService();
  t.after(() => app.close());

  await app.accounts.signup({ email: "exchange-link@example.com", password: "test-pass-1234", gender: "female" });
  const pending = await app.accounts.storePendingOauth({ provider: "google", providerUserId: "exchange-link-id", email: "exchange-link@example.com" });
  const result = await app.accounts.exchangeNativeOauth({ token: pending.token });
  assert.ok(result.needsAccountLinking);
  assert.equal(result.email, "exchange-link@example.com");
});

test("exchangeNativeOauth rejects expired token", async t => {
  const app = await createTestService();
  t.after(() => app.close());

  const pending = await app.accounts.storePendingOauth({ provider: "google", providerUserId: "exchange-expired", email: "exchange-expired@example.com" });
  app.advance(20 * 60 * 1000);

  await assert.rejects(
    () => app.accounts.exchangeNativeOauth({ token: pending.token }),
    err => err.code === "AUTH_EXPIRED"
  );
});
