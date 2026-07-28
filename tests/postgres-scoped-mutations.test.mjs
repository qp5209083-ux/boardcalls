import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { PostgresStore } from "../postgres-store.mjs";

function poolFor(database, queries, lockParameters) {
  const query = (sql, parameters) => {
    const normalized = String(sql).replace(/\s+/g, " ").trim();
    queries.push(normalized);
    if (normalized.includes("pg_advisory_xact_lock")) lockParameters.push(structuredClone(parameters));
    return database.query(sql, parameters);
  };
  return {
    connect: async () => ({ query, release() {} }),
    query,
    end: () => database.close()
  };
}

test("PostgreSQL collection mutations load, lock, and synchronize only declared tables", async t => {
  const database = new PGlite();
  const queries = [];
  const lockParameters = [];
  const store = await new PostgresStore({ pool: poolFor(database, queries, lockParameters) }).initialize();
  t.after(() => database.close());
  const now = Date.now();

  await store.mutateCollections(["users"], state => {
    state.users.push({
      id: "11111111-1111-4111-8111-111111111111",
      email: "scoped@boardcall.test",
      passwordHash: null,
      username: "scoped",
      rating: 400,
      wins: 0,
      losses: 0,
      role: "user",
      accountStatus: "active",
      preferences: {},
      createdAt: now,
      updatedAt: now
    });
  });

  queries.length = 0;
  lockParameters.length = 0;
  await store.mutateCollections(["sessions"], state => {
    state.sessions.push({
      id: "22222222-2222-4222-8222-222222222222",
      userId: "11111111-1111-4111-8111-111111111111",
      tokenHash: "fixture-token-hash",
      remember: false,
      createdAt: now,
      lastSeenAt: now,
      expiresAt: now + 60_000
    });
  });

  assert.ok(queries.some(sql => sql === "SELECT * FROM boardcall_sessions"));
  assert.ok(queries.some(sql => sql.startsWith("INSERT INTO boardcall_sessions")));
  assert.equal(queries.filter(sql => sql.includes("pg_advisory_xact_lock")).length, 1);
  assert.deepEqual(lockParameters, [[2_024_070_190, [2_024_070_194]]], "scoped writes retain a shared rolling-deploy lock and add a stable table lock");
  assert.ok(!queries.some(sql => sql === "SELECT * FROM boardcall_users"));
  assert.ok(!queries.some(sql => sql.startsWith("SELECT * FROM boardcall_") && !sql.endsWith("boardcall_sessions")));
  lockParameters.length = 0;
  await store.mutateCollections(["sessions", "users"], () => {});
  await store.mutateCollections(["resets", "sessions"], () => {});
  assert.deepEqual(lockParameters, [
    [2_024_070_190, [2_024_070_191, 2_024_070_194]],
    [2_024_070_190, [2_024_070_194, 2_024_070_195]]
  ], "overlapping scopes share a session lock and always acquire table locks in stable order");
  await assert.rejects(store.mutateCollections(["unknown"], () => {}), TypeError);
  await assert.rejects(
    store.mutateCollections(["sessions"], state => state.users.push({})),
    error => error instanceof TypeError && error.message.includes("undeclared collection: users")
  );
});

test("scoped mutations retry serialization failures with the same declared scope", async () => {
  let commitAttempts = 0;
  let callbackInvocations = 0;
  const query = async sql => {
    const normalized = String(sql).replace(/\s+/g, " ").trim();
    if (normalized === "SELECT * FROM boardcall_sessions") return { rows: [] };
    if (normalized === "COMMIT" && ++commitAttempts === 1) {
      throw Object.assign(new Error("serialization failure"), { code: "40001" });
    }
    return { rows: [] };
  };
  const store = new PostgresStore({
    pool: {
      connect: async () => ({ query, release() {} }),
      query,
      end: async () => {}
    }
  });

  const result = await store.mutateCollections(["sessions"], state => {
    callbackInvocations += 1;
    assert.deepEqual(state.sessions, []);
    return "committed";
  });

  assert.equal(result, "committed");
  assert.equal(commitAttempts, 2);
  assert.equal(callbackInvocations, 2);
});
