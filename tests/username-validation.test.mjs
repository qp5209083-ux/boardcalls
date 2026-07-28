import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const accountSource = await readFile(new URL("../account-service.mjs", import.meta.url), "utf8");

const LOWERCASE_USERNAME_PATTERN = /^[a-z0-9_.]+$/;
const USERNAME_PATTERN = /^[a-zA-Z0-9_.]+$/;
const BLOCKED_NAMES = ["admin", "moderator", "idiot", "nazi", "racist", "fuck", "shit"];
const SPECIAL_ADMIN_EMAIL = "mm4329824@gmail.com";
const SPECIAL_ADMIN_USERNAME = "M";
class AccountError extends Error {
  constructor(status, message, code = "ACCOUNT_ERROR", details = undefined) {
    super(message);
    this.name = "AccountError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const extractStart = accountSource.indexOf("export function validateUsername");
const extractEnd = accountSource.indexOf("\nexport ", extractStart + 1);
const fnBlock = accountSource.slice(extractStart, extractEnd).replace("export function", "function");
const ctx = { LOWERCASE_USERNAME_PATTERN, USERNAME_PATTERN, BLOCKED_NAMES, SPECIAL_ADMIN_EMAIL, SPECIAL_ADMIN_USERNAME, AccountError };
vm.runInNewContext(fnBlock, ctx);
const validateUsername = ctx.validateUsername;

test("non-admin usernames must be at least 3 characters", () => {
  assert.throws(() => validateUsername("ab"), { code: "INVALID_USERNAME" });
  assert.throws(() => validateUsername("m"), { code: "INVALID_USERNAME" });
  assert.throws(() => validateUsername("xy"), { code: "INVALID_USERNAME" });
});

test("admin usernames are allowed 1 character (non-special-admin)", () => {
  assert.equal(validateUsername("m", "admin"), "m");
  assert.equal(validateUsername("x", "owner"), "x");
  assert.equal(validateUsername("a", "admin"), "a");
});

test("admin usernames with 3+ characters still work", () => {
  assert.equal(validateUsername("alice", "admin"), "alice");
  assert.equal(validateUsername("bob", "admin"), "bob");
});

test("server-side validateUsername returns lowercase for normal users", () => {
  assert.equal(validateUsername("Alice"), "alice");
  assert.equal(validateUsername("BOB"), "bob");
  assert.equal(validateUsername("Moo"), "moo");
  assert.equal(validateUsername("MOO"), "moo");
  assert.equal(validateUsername("  Alice  "), "alice");
});

test("admin usernames are lowercased for non-special-admin", () => {
  assert.equal(validateUsername("MOO", "admin"), "moo");
  assert.equal(validateUsername("Moo", "owner"), "moo");
});

test("special admin can claim exactly M", () => {
  assert.equal(validateUsername("M", "admin", SPECIAL_ADMIN_EMAIL), "M");
  assert.equal(validateUsername("M", "owner", SPECIAL_ADMIN_EMAIL), "M");
});

test("special admin M is not lowercased", () => {
  const result = validateUsername("M", "admin", SPECIAL_ADMIN_EMAIL);
  assert.equal(result, "M", "special admin username must remain exactly M");
  assert.notEqual(result, "m", "special admin M must not be lowered to m");
});

test("normal admin cannot claim M (wrong email)", () => {
  assert.equal(validateUsername("M", "admin", "other@example.com"), "m", "normal admin gets M lowercased to m");
  assert.equal(validateUsername("M", "owner", "other@example.com"), "m", "normal owner gets M lowercased to m");
});

test("normal user cannot claim M", () => {
  assert.throws(() => validateUsername("M"), { code: "INVALID_USERNAME" });
  assert.throws(() => validateUsername("M", "user"), { code: "INVALID_USERNAME" });
});

test("non-admin user with special admin email still rejected for 1-char", () => {
  assert.throws(() => validateUsername("M", null, SPECIAL_ADMIN_EMAIL), { code: "INVALID_USERNAME" });
});

test("all-digit usernames are rejected", () => {
  assert.throws(() => validateUsername("123"), { code: "INVALID_USERNAME" });
  assert.throws(() => validateUsername("0000"), { code: "INVALID_USERNAME" });
});

test("adjacent dots and underscores are rejected", () => {
  assert.throws(() => validateUsername("a._b"), { code: "INVALID_USERNAME" });
  assert.throws(() => validateUsername("a_.b"), { code: "INVALID_USERNAME" });
});

test("blocked offensive names are rejected", () => {
  assert.throws(() => validateUsername("admin"), { code: "INVALID_USERNAME" });
  assert.throws(() => validateUsername("moderator"), { code: "INVALID_USERNAME" });
  assert.throws(() => validateUsername("idiot"), { code: "INVALID_USERNAME" });
  assert.throws(() => validateUsername("nazi"), { code: "INVALID_USERNAME" });
});

test("valid usernames pass through correctly", () => {
  assert.equal(validateUsername("alice"), "alice");
  assert.equal(validateUsername("bob_123"), "bob_123");
  assert.equal(validateUsername("player.one"), "player.one");
  assert.equal(validateUsername("test_user"), "test_user");
});

test("usernames over 20 characters are rejected", () => {
  assert.throws(() => validateUsername("a".repeat(21)), { code: "INVALID_USERNAME" });
  assert.equal(validateUsername("a".repeat(20)), "a".repeat(20));
});

test("uppercase letters in normal usernames are normalized to lowercase", () => {
  assert.equal(validateUsername("Alice"), "alice");
  assert.equal(validateUsername("BOB"), "bob");
  assert.equal(validateUsername("Moo"), "moo");
});

test("username update function uses a collection-scoped store read", async () => {
  const match = accountSource.match(/async updateUsername[\s\S]*?\n  \}/);
  assert.ok(match, "updateUsername method found");
  assert.ok(match[0].includes('readCollections(this.store, ["users"]'), "updateUsername scopes its read to users");
  assert.ok(!match[0].includes("this.store.get("), "updateUsername does NOT use store.get()");
  assert.ok(match[0].includes("await readCollections("), "updateUsername awaits the scoped read");
});

test("updateUsername passes email to validateUsername for special admin check", async () => {
  const match = accountSource.match(/async updateUsername[\s\S]*?\n  \}/);
  assert.ok(match, "updateUsername method found");
  assert.ok(match[0].includes("validateUsername(input, user.role, user.email)"), "updateUsername passes email to validateUsername");
});

test("client-side validateUsername also lowercases", async () => {
  const appSource = await readFile(new URL("../app.js", import.meta.url), "utf8");
  const fnStart = appSource.indexOf("function validateUsername(value, role");
  const fnEnd = appSource.indexOf("\n}", fnStart) + 2;
  const fnSource = appSource.slice(fnStart, fnEnd);
  assert.match(fnSource, /\.trim\(\)\.toLowerCase\(\)/, "client validateUsername lowercases after trim");
});

test("recordGame lowercases snapshot usernames", async () => {
  assert.match(accountSource, /username: String\(white\.username \|\| ""\)\.toLowerCase\(\)/, "recordGame lowercases white username");
  assert.match(accountSource, /username: String\(black\.username \|\| ""\)\.toLowerCase\(\)/, "recordGame lowercases black username");
});

test("getGameForViewer exists and requires authentication", async () => {
  assert.match(accountSource, /async getGameForViewer\(viewerId, gameId\)/, "getGameForViewer method exists");
  assert.match(accountSource, /GAME_ACCESS_DENIED/, "getGameForViewer uses GAME_ACCESS_DENIED error code");
});
