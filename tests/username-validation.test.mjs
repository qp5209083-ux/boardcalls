import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const accountSource = await readFile(new URL("../account-service.mjs", import.meta.url), "utf8");

const USERNAME_PATTERN = /^[a-zA-Z0-9_.]+$/;
const BLOCKED_NAMES = ["admin", "moderator", "idiot", "nazi", "racist", "fuck", "shit"];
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
const ctx = { USERNAME_PATTERN, BLOCKED_NAMES, AccountError };
vm.runInNewContext(fnBlock, ctx);
const validateUsername = ctx.validateUsername;

test("non-admin usernames must be at least 3 characters", () => {
  assert.throws(() => validateUsername("ab"), { code: "INVALID_USERNAME" });
  assert.throws(() => validateUsername("m"), { code: "INVALID_USERNAME" });
  assert.throws(() => validateUsername("xy"), { code: "INVALID_USERNAME" });
});

test("admin usernames are allowed 1 character", () => {
  assert.equal(validateUsername("m", "admin"), "m");
  assert.equal(validateUsername("x", "owner"), "x");
  assert.equal(validateUsername("a", "admin"), "a");
});

test("admin usernames with 3+ characters still work", () => {
  assert.equal(validateUsername("alice", "admin"), "alice");
  assert.equal(validateUsername("bob", "admin"), "bob");
});

test("server-side validateUsername returns lowercase", () => {
  assert.equal(validateUsername("Alice"), "alice");
  assert.equal(validateUsername("BOB"), "bob");
  assert.equal(validateUsername("Moo"), "moo");
  assert.equal(validateUsername("MOO"), "moo");
  assert.equal(validateUsername("  Alice  "), "alice");
});

test("admin usernames are lowercased", () => {
  assert.equal(validateUsername("MOO", "admin"), "moo");
  assert.equal(validateUsername("Moo", "owner"), "moo");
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

test("username update function uses store.read not store.get", async () => {
  const match = accountSource.match(/async updateUsername[\s\S]*?\n  \}/);
  assert.ok(match, "updateUsername method found");
  assert.ok(match[0].includes("this.store.read("), "updateUsername uses store.read()");
  assert.ok(!match[0].includes("this.store.get("), "updateUsername does NOT use store.get()");
  assert.ok(match[0].includes("await this.store.read("), "updateUsername awaits store.read()");
});

test("client-side validateUsername also lowercases", async () => {
  const appSource = await readFile(new URL("../app.js", import.meta.url), "utf8");
  const fnStart = appSource.indexOf("function validateUsername(value, role");
  const fnEnd = appSource.indexOf("\n}", fnStart) + 2;
  const fnSource = appSource.slice(fnStart, fnEnd);
  assert.match(fnSource, /\.trim\(\)\.toLowerCase\(\)/, "client validateUsername lowercases after trim");
});
