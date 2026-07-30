import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { MatchService } from "../match-service.mjs";
import { PostgresStore } from "../postgres-store.mjs";
import { createBoardCallServer } from "../server.mjs";

function pglitePool(database, queries) {
  const query = (sql, parameters) => {
    queries.push(String(sql).replace(/\s+/g, " ").trim());
    return database.query(sql, parameters);
  };
  return {
    connect: async () => ({ query, release() {} }),
    query,
    end: () => database.close()
  };
}

async function postgresHarness() {
  const database = new PGlite();
  const queries = [];
  const pool = pglitePool(database, queries);
  const store = await new PostgresStore({ pool }).initialize();
  return { database, pool, store, queries, close: () => database.close() };
}

async function startServer(store, messages = []) {
  const matches = new MatchService({ random: () => 0 });
  const server = await createBoardCallServer({
    store,
    environment: { NODE_ENV: "test" },
    matches,
    sendEmail: async message => { messages.push(message); }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return {
    server,
    baseURL: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise(resolve => server.close(resolve))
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
  let payload = {};
  try { payload = await response.json(); } catch {}
  return { response, payload, cookie: (response.headers.get("set-cookie") || "").split(";")[0] };
}

async function signup(app, email, username, password = "postgres-test-password") {
  const created = await request(app, "/api/auth/signup", { method: "POST", body: { email, password, gender: "male" } });
  assert.equal(created.response.status, 201);
  const named = await request(app, "/api/profile/username", {
    method: "PUT", cookie: created.cookie, body: { username }
  });
  assert.equal(named.response.status, 200);
  return { cookie: created.cookie, user: named.payload.user, password };
}

test("PostgreSQL persists auth, resets, friendships, games, statistics, and ratings across a server restart", async t => {
  const harness = await postgresHarness();
  t.after(() => harness.close());
  const messages = [];
  const first = await startServer(harness.store, messages);

  const health = await request(first, "/api/health");
  assert.equal(health.response.status, 200);
  assert.equal(health.payload.databaseConnection, "ok");

  const white = await signup(first, "pg-white@boardcall.test", "PgWhite");
  const black = await signup(first, "pg-black@boardcall.test", "PgBlack");

  const duplicateEmail = await request(first, "/api/auth/signup", {
    method: "POST", body: { email: " PG-WHITE@BOARDCALL.TEST ", password: "another-password", gender: "male" }
  });
  assert.equal(duplicateEmail.response.status, 409);
  const duplicateUsername = await request(first, "/api/profile/username", {
    method: "PUT", cookie: black.cookie, body: { username: "pgwhite" }
  });
  assert.equal(duplicateUsername.response.status, 409);

  const wrongPassword = await request(first, "/api/auth/login", {
    method: "POST", body: { email: "pg-white@boardcall.test", password: "wrong-password" }
  });
  assert.equal(wrongPassword.response.status, 401);
  assert.equal(wrongPassword.payload.code, "INVALID_CREDENTIALS");

  const resetRequested = await request(first, "/api/auth/password-reset/request", {
    method: "POST", body: { email: "pg-white@boardcall.test" }
  });
  assert.equal(resetRequested.response.status, 202);
  const resetEmail = messages.findLast(message => message.purpose === "reset-password");
  assert.match(resetEmail.code, /^\d{4}$/);
  const verified = await request(first, "/api/auth/password-reset/verify", {
    method: "POST", body: { email: "pg-white@boardcall.test", code: resetEmail.code }
  });
  assert.equal(verified.response.status, 200);
  const completed = await request(first, "/api/auth/password-reset/complete", {
    method: "POST", body: { email: "pg-white@boardcall.test", proof: verified.payload.proof, password: "postgres-new-password" }
  });
  assert.equal(completed.response.status, 200);
  const oldLogin = await request(first, "/api/auth/login", {
    method: "POST", body: { email: "pg-white@boardcall.test", password: white.password }
  });
  assert.equal(oldLogin.response.status, 401);
  const newLogin = await request(first, "/api/auth/login", {
    method: "POST", body: { email: " PG-WHITE@BOARDCALL.TEST ", password: "postgres-new-password" }
  });
  assert.equal(newLogin.response.status, 200);

  harness.queries.length = 0;
  const fastSession = await request(first, "/api/auth/session", { cookie: newLogin.cookie });
  assert.equal(fastSession.response.status, 200);
  assert.ok(harness.queries.some(sql => sql.includes("active_session AS")));
  assert.ok(!harness.queries.some(sql => sql.includes("SELECT * FROM boardcall_")), "session refresh must not load every table");

  await request(first, "/api/friends", { method: "POST", cookie: newLogin.cookie, body: { username: "PgBlack" } });
  const blackSocial = await request(first, "/api/social", { cookie: black.cookie });
  const incoming = blackSocial.payload.incomingRequests[0];
  assert.equal(incoming.player.username, "pgwhite");
  const accepted = await request(first, `/api/friend-requests/${incoming.id}/accept`, {
    method: "POST", cookie: black.cookie, body: {}
  });
  assert.equal(accepted.response.status, 200);

  const expiredChallengeId = "55555555-5555-4555-8555-555555555555";
  const expiryNow = Date.now();
  await harness.pool.query(`INSERT INTO boardcall_challenges
    (id, from_user_id, to_user_id, settings, status, created_at, updated_at, expires_at, match_id)
    VALUES ($1, $2, $3, '{}'::jsonb, 'pending', $4, $4, $5, NULL)`,
  [expiredChallengeId, white.user.id, black.user.id, new Date(expiryNow - 2_000), new Date(expiryNow - 1_000)]);
  const expiredChallenges = await harness.store.expireChallenges(expiryNow);
  assert.deepEqual(expiredChallenges, [{ challengeId: expiredChallengeId, fromUserId: white.user.id, toUserId: black.user.id }]);
  const expiryNotification = await harness.pool.query("SELECT type, entity_id FROM boardcall_notifications WHERE entity_id = $1", [expiredChallengeId]);
  assert.deepEqual(expiryNotification.rows[0], { type: "challenge-expired", entity_id: expiredChallengeId });

  const conversation = await request(first, "/api/conversations", {
    method: "POST", cookie: newLogin.cookie, body: { friendId: black.user.id }
  });
  assert.equal(conversation.response.status, 201);
  const privateMessage = await request(first, `/api/conversations/${conversation.payload.conversation.id}/messages`, {
    method: "POST", cookie: newLogin.cookie, body: { text: "Persist this private message" }
  });
  assert.equal(privateMessage.response.status, 201);
  const unreadPrivateMessage = await request(first, "/api/conversations", { cookie: black.cookie });
  assert.equal(unreadPrivateMessage.payload.unreadCount, 1);

  const moderationActionId = "44444444-4444-4444-8444-444444444444";
  await harness.store.mutate(database => {
    database.moderationActions.push({
      id: moderationActionId,
      adminId: white.user.id,
      targetUserId: black.user.id,
      action: "WARNING",
      reason: "Persistence test",
      durationMs: null,
      expiresAt: null,
      relatedReportId: null,
      metadata: {},
      createdAt: Date.now()
    });
  });
  await assert.rejects(
    harness.pool.query("UPDATE boardcall_moderation_actions SET reason = 'tampered' WHERE id = $1", [moderationActionId]),
    error => String(error?.code) === "55000"
  );

  await request(first, "/api/matchmaking/join", {
    method: "POST", cookie: newLogin.cookie, body: { minutes: 5, mode: "chat" }
  });
  const matched = await request(first, "/api/matchmaking/join", {
    method: "POST", cookie: black.cookie, body: { minutes: 5, mode: "chat" }
  });
  const matchId = matched.payload.match.id;
  const reported = await request(first, "/api/reports", {
    method: "POST", cookie: newLogin.cookie, body: { gameId: matchId, category: "cheating" }
  });
  assert.equal(reported.response.status, 201);
  assert.equal(reported.payload.status, "open");
  const resigned = await request(first, `/api/matches/${matchId}/resign`, {
    method: "POST", cookie: black.cookie, body: {}
  });
  assert.equal(resigned.response.status, 200);
  assert.equal(resigned.payload.match.game.winner, "w");
  await first.close();

  const restarted = await startServer(harness.store, messages);
  t.after(() => restarted.close());
  const relogin = await request(restarted, "/api/auth/login", {
    method: "POST", body: { email: "pg-white@boardcall.test", password: "postgres-new-password" }
  });
  assert.equal(relogin.response.status, 200);
  assert.equal(relogin.payload.user.rating, 412);
  assert.equal(relogin.payload.user.wins, 1);
  harness.queries.length = 0;
  const persistedSocial = await request(restarted, "/api/social", { cookie: relogin.cookie });
  assert.equal(persistedSocial.payload.friends[0].username, "pgblack");
  assert.ok(!harness.queries.some(sql => sql.includes("SELECT * FROM boardcall_password_resets")));
  assert.ok(!harness.queries.some(sql => sql.includes("SELECT * FROM boardcall_practice_games")));
  const history = await request(restarted, "/api/games", { cookie: relogin.cookie });
  assert.equal(history.payload.games[0].id, matchId);
  assert.equal(history.payload.games[0].result, "win");
  assert.deepEqual(history.payload.stats, { wins: 1, losses: 0, rating: 412 });
  const persistedConversation = await request(restarted, `/api/conversations/${conversation.payload.conversation.id}`, { cookie: relogin.cookie });
  assert.equal(persistedConversation.payload.messages[0].text, "Persist this private message");

  const counts = await Promise.all([
    harness.pool.query("SELECT count(*)::int AS count FROM boardcall_users"),
    harness.pool.query("SELECT count(*)::int AS count FROM boardcall_friendships"),
    harness.pool.query("SELECT count(*)::int AS count FROM boardcall_games"),
    harness.pool.query("SELECT count(*)::int AS count FROM boardcall_password_resets"),
    harness.pool.query("SELECT count(*)::int AS count FROM boardcall_reports"),
    harness.pool.query("SELECT count(*)::int AS count FROM boardcall_conversations"),
    harness.pool.query("SELECT count(*)::int AS count FROM boardcall_direct_messages")
  ]);
  assert.deepEqual(counts.map(result => result.rows[0].count), [2, 1, 1, 0, 1, 1, 1]);
  const migrations = await harness.pool.query("SELECT version, name FROM boardcall_schema_migrations ORDER BY version");
  assert.deepEqual(migrations.rows.map(row => [row.version, row.name]), [[1, "neon-relational-schema"], [2, "direct-chat-and-moderation"], [3, "chat-moderation-repair"], [4, "shared-rate-limits"], [5, "player-country-and-starting-rating"], [6, "gender-and-player-preferences"], [7, "board-theme-preference"], [8, "lowercase-username-enforcement"], [9, "oauth-identity-providers"], [10, "red-appearance-and-piece-sets"], [11, "professional-piece-assets"], [12, "remove-piece-set-preference"], [13, "light-midnight-appearance"]]);
  const firstLimit = await harness.store.consumeRateLimit({ scope: "auth:login", subjectHash: "fixture", windowMs: 60_000, now: 120_000 });
  const secondLimit = await harness.store.consumeRateLimit({ scope: "auth:login", subjectHash: "fixture", windowMs: 60_000, now: 120_001 });
  assert.deepEqual([firstLimit.count, secondLimit.count], [1, 2], "shared rate-limit increments must be atomic");
  harness.queries.length = 0;
  await harness.store.initialize();
  assert.ok(!harness.queries.some(sql => sql.includes("CREATE TABLE IF NOT EXISTS boardcall_users")), "applied schema migration must not rerun");
  assert.ok(harness.queries.some(sql => sql.includes("pg_advisory_xact_lock")), "migration lock must be transaction-pool safe");
});

test("legacy JSON import is idempotent, remaps relationships, and never overwrites an existing account", async t => {
  const harness = await postgresHarness();
  t.after(() => harness.close());
  const app = await startServer(harness.store);
  t.after(() => app.close());
  await signup(app, "existing-import@boardcall.test", "ExistingImport", "existing-secure-password");
  const existing = await harness.store.read(database => database.users.find(user => user.email === "existing-import@boardcall.test"));
  const directory = await mkdtemp(join(tmpdir(), "boardcall-legacy-import-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const legacyPath = join(directory, "boardcall-accounts.json");
  const legacyUserId = "11111111-1111-4111-8111-111111111111";
  const newUserId = "22222222-2222-4222-8222-222222222222";
  const legacy = {
    version: 5,
    users: [
      { id: legacyUserId, email: "existing-import@boardcall.test", passwordHash: "must-not-overwrite", username: "OldExisting", rating: 900, wins: 0, losses: 0, createdAt: 1, updatedAt: 1 },
      { id: newUserId, email: "legacy-new@boardcall.test", passwordHash: "scrypt-v1$00$00", username: "LegacyNew", rating: 1337, wins: 4, losses: 2, preferences: { theme: "system" }, createdAt: 2, updatedAt: 2 }
    ],
    friendships: [{ id: "33333333-3333-4333-8333-333333333333", userIds: [legacyUserId, newUserId], createdAt: 3 }]
  };
  await writeFile(legacyPath, JSON.stringify(legacy), { encoding: "utf8", mode: 0o600 });

  const first = await harness.store.importLegacyFile(legacyPath);
  assert.equal(first.alreadyImported, false);
  assert.equal(first.report.users.inserted, 1);
  assert.equal(first.report.users.skipped, 1);
  assert.equal(first.report.friendships.inserted, 1);
  const second = await harness.store.importLegacyFile(legacyPath);
  assert.equal(second.alreadyImported, true);

  const persisted = await harness.store.read(database => ({ users: database.users, friendships: database.friendships }));
  assert.equal(persisted.users.length, 2);
  assert.equal(persisted.users.find(user => user.id === existing.id).passwordHash, existing.passwordHash);
  assert.equal(persisted.users.find(user => user.id === newUserId).rating, 1337);
  assert.equal(persisted.users.find(user => user.id === newUserId).preferences.theme, "midnight");
  assert.deepEqual(persisted.friendships[0].userIds.sort(), [existing.id, newUserId].sort());
});

test("repair migration safely completes a ledger-marked partial chat schema", async t => {
  const database = new PGlite();
  t.after(() => database.close());
  const baseMigration = await readFile(new URL("../migrations/001_neon_relational_schema.sql", import.meta.url), "utf8");
  await database.exec(baseMigration);
  await database.exec(`CREATE TABLE boardcall_schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  INSERT INTO boardcall_schema_migrations (version, name) VALUES
    (1, 'neon-relational-schema'),
    (2, 'direct-chat-and-moderation');`);
  const queries = [];
  const store = await new PostgresStore({ pool: pglitePool(database, queries) }).initialize();
  const repaired = await database.query(`SELECT
    to_regclass('boardcall_conversations') IS NOT NULL AS conversations,
    to_regclass('boardcall_bans') IS NOT NULL AS bans,
    EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_name = 'boardcall_users' AND column_name = 'account_status'
    ) AS account_status`);
  assert.deepEqual(repaired.rows[0], { conversations: true, bans: true, account_status: true });
  const migrations = await database.query("SELECT version FROM boardcall_schema_migrations ORDER BY version");
  assert.deepEqual(migrations.rows.map(row => row.version), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  await store.close();
});
