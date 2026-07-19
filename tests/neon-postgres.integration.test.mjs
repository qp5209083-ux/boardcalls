import assert from "node:assert/strict";
import test from "node:test";
import { createPostgresStore } from "../postgres-store.mjs";

const testDatabaseURL = String(process.env.TEST_DATABASE_URL || "").trim();
const productionDatabaseURL = String(process.env.DATABASE_URL || "").trim();

test("dedicated Neon PostgreSQL accepts BoardCall migrations and transactions", {
  skip: testDatabaseURL ? false : "Set TEST_DATABASE_URL to a dedicated disposable Neon test database to run this smoke test."
}, async () => {
  assert.notEqual(testDatabaseURL, productionDatabaseURL, "TEST_DATABASE_URL must never be the production DATABASE_URL");
  const store = await createPostgresStore({ DATABASE_URL: testDatabaseURL });
  try {
    const snapshot = await store.read(database => ({ version: database.version, collections: Object.keys(database).length }));
    assert.equal(snapshot.version, 6);
    assert.ok(snapshot.collections >= 14);
  } finally {
    await store.close();
  }
});
