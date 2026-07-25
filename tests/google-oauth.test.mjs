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
  assert.equal(createdUser.username, null);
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
  assert.equal(result.user.username, null);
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

test("unlinkProvider removes a linked provider", async t => {
  const app = await createTestService();
  t.after(() => app.close());

  const result = await app.accounts.oauthLogin({
    provider: "google",
    providerUserId: "unlink-test-user",
    email: "unlink@example.com"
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
