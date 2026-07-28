import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { generateKeyPairSync, sign } from "node:crypto";
import { googleJwksMaxAge, verifyGoogleIdToken } from "../account-service.mjs";
import { MatchService } from "../match-service.mjs";
import { createBoardCallServer } from "../server.mjs";

const player = (id, username) => ({ id, username, rating: 400, role: "user" });

function unsignedGoogleToken(payload, algorithm = "RS256") {
  const header = Buffer.from(JSON.stringify({ alg: algorithm, kid: "test-key" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.signature`;
}

function signedGoogleToken(payload, privateKey) {
  const header = Buffer.from(JSON.stringify({ alg: "RS256", kid: "test-key" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = sign("RSA-SHA256", Buffer.from(`${header}.${body}`), privateKey).toString("base64url");
  return `${header}.${body}.${signature}`;
}

test("draw and chat metadata cannot stale-lock an authoritative legal move", () => {
  const matches = new MatchService({ random: () => 0, now: () => 1_000 });
  const white = player("white-player", "white");
  const black = player("black-player", "black");
  const match = matches.createPrivateMatch(black, white, { minutes: 5, mode: "chat", color: "b" });

  assert.equal(match.revision, 0);
  matches.draw(black, match.id, "offer");
  matches.draw(black, match.id, "offer");
  matches.sendMessage(black, match.id, "Good luck");
  assert.equal(match.revision, 2, "snapshot metadata remains monotonically sequenced");
  assert.equal(match.positionRevision, 0, "non-position metadata must not invalidate a move revision");

  const moved = matches.move(white, match.id, {
    from: { row: 6, col: 4 },
    to: { row: 4, col: 4 },
    expectedPositionRevision: 0,
    clientMoveId: "white-e4"
  });
  assert.equal(moved.match.game.history[0].notation, "e4");
  assert.equal(moved.match.revision, 3);
  assert.equal(moved.match.positionRevision, 1);
  assert.equal(moved.match.drawOfferPending, false);
});

test("position and legacy revision namespaces cannot collide", () => {
  const matches = new MatchService({ random: () => 0, now: () => 1_000 });
  const white = player("white-player", "white");
  const black = player("black-player", "black");
  const match = matches.createPrivateMatch(black, white, { minutes: 5, mode: "chat", color: "b" });
  matches.draw(black, match.id, "offer");
  matches.move(white, match.id, {
    from: { row: 6, col: 4 }, to: { row: 4, col: 4 },
    expectedPositionRevision: 0, clientMoveId: "white-e4"
  });

  assert.equal(match.revision, 2);
  assert.equal(match.positionRevision, 1);
  assert.throws(
    () => matches.move(black, match.id, {
      from: { row: 1, col: 4 }, to: { row: 3, col: 4 },
      expectedRevision: 1, clientMoveId: "stale-black-e5"
    }),
    error => error.code === "STALE_MATCH_REVISION"
  );
  const legacyMove = matches.move(black, match.id, {
    from: { row: 1, col: 4 }, to: { row: 3, col: 4 },
    expectedRevision: 2, clientMoveId: "legacy-black-e5"
  });
  assert.equal(legacyMove.match.game.history[1].notation, "e5");
});

test("Google identity tokens require a current bounded lifetime and RS256", () => {
  const now = Math.floor(Date.now() / 1_000);
  const base = { aud: "client-id", iss: "https://accounts.google.com", sub: "google-user", email: "user@example.com", email_verified: true };
  assert.throws(
    () => verifyGoogleIdToken(unsignedGoogleToken({ ...base, iat: now - 4_000, exp: now - 120 }), "client-id"),
    error => error.code === "INVALID_CREDENTIALS" && /expired/i.test(error.message)
  );
  assert.throws(
    () => verifyGoogleIdToken(unsignedGoogleToken({ ...base, iat: now + 120, exp: now + 3_600 }), "client-id"),
    error => error.code === "INVALID_CREDENTIALS" && /time/i.test(error.message)
  );
  assert.throws(
    () => verifyGoogleIdToken(unsignedGoogleToken({ ...base, iat: now, exp: now + 3_600 }, "HS256"), "client-id"),
    error => error.code === "INVALID_CREDENTIALS" && /algorithm/i.test(error.message)
  );
  const oversizedKidHeader = Buffer.from(JSON.stringify({ alg: "RS256", kid: "x".repeat(129) })).toString("base64url");
  const validBody = Buffer.from(JSON.stringify({ ...base, iat: now, exp: now + 3_600 })).toString("base64url");
  assert.throws(
    () => verifyGoogleIdToken(`${oversizedKidHeader}.${validBody}.signature`, "client-id"),
    error => error.code === "INVALID_CREDENTIALS" && /identifier/i.test(error.message)
  );
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2_048 });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "test-key" };
  const validToken = signedGoogleToken({ ...base, iat: now, exp: now + 3_600 }, privateKey);
  const identity = verifyGoogleIdToken(validToken, "client-id")([jwk]);
  assert.deepEqual(identity, { sub: "google-user", email: "user@example.com", name: null });
  assert.throws(
    () => verifyGoogleIdToken(`${validToken.slice(0, -2)}xx`, "client-id")([jwk]),
    error => error.code === "INVALID_CREDENTIALS" && /signature/i.test(error.message)
  );
  assert.equal(googleJwksMaxAge("public, max-age=120"), 120);
  assert.equal(googleJwksMaxAge("no-store"), 0);
  assert.equal(googleJwksMaxAge("no-cache, max-age=3600"), 0);
});

test("Google redirect OAuth requires a matching one-time browser state", async t => {
  const dataDir = await mkdtemp(join(tmpdir(), "boardcall-oauth-state-"));
  const server = await createBoardCallServer({
    dataDir,
    environment: {
      NODE_ENV: "test",
      GOOGLE_CLIENT_ID: "test-google-client",
      GOOGLE_CLIENT_SECRET: "test-google-secret",
      APP_URL: "https://boardcalls.example"
    },
    sendEmail: async () => {}
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const baseURL = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(dataDir, { recursive: true, force: true });
  });

  const started = await fetch(`${baseURL}/api/auth/oauth/google/start`, { redirect: "manual" });
  assert.equal(started.status, 302);
  const authorization = new URL(started.headers.get("location"));
  const state = authorization.searchParams.get("state");
  const cookie = started.headers.get("set-cookie").split(";", 1)[0];
  assert.ok(state?.length >= 32);
  assert.match(started.headers.get("set-cookie"), /HttpOnly; SameSite=Lax; Max-Age=600/);

  const mismatched = await fetch(`${baseURL}/api/auth/oauth/google/callback?code=attacker-code&state=wrong`, {
    redirect: "manual",
    headers: { Cookie: cookie }
  });
  assert.equal(mismatched.status, 400);
  assert.match(await mismatched.text(), /could not be verified/i);

  const cancelled = await fetch(`${baseURL}/api/auth/oauth/google/callback?error=access_denied&state=${encodeURIComponent(state)}`, {
    redirect: "manual",
    headers: { Cookie: cookie }
  });
  assert.equal(cancelled.status, 400);
  assert.match(cancelled.headers.get("set-cookie"), /Max-Age=0/);

  const replayed = await fetch(`${baseURL}/api/auth/oauth/google/callback?error=access_denied&state=${encodeURIComponent(state)}`, {
    redirect: "manual",
    headers: { Cookie: cookie }
  });
  assert.equal(replayed.status, 400);
  assert.match(await replayed.text(), /could not be verified/i);
});
