import assert from "node:assert/strict";
import test from "node:test";
import { createBoardCallServer } from "../server.mjs";

const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

function featureStub(overrides = {}) {
  return { setPublisher() {}, ...overrides };
}

async function startAvailabilityServer(options = {}) {
  const server = await createBoardCallServer({
    environment: { NODE_ENV: "test" },
    store: options.store || { kind: "postgresql", healthCheck: async () => true, close: async () => {} },
    social: options.social || featureStub({ expireChallenges: async () => 0, overview: async () => ({}) }),
    messaging: featureStub(),
    moderation: featureStub({ assertActive: async user => user }),
    challengeExpiryIntervalMs: options.challengeExpiryIntervalMs || 10,
    databaseHealthTimeoutMs: options.databaseHealthTimeoutMs || 25,
    sendEmail: async () => {}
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

test("challenge expiry maintenance never overlaps", async t => {
  let active = 0;
  let maximumActive = 0;
  let calls = 0;
  const social = featureStub({
    overview: async () => ({}),
    async expireChallenges() {
      calls += 1;
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      await delay(45);
      active -= 1;
      return 0;
    }
  });
  const app = await startAvailabilityServer({ social, challengeExpiryIntervalMs: 8 });
  t.after(() => app.close());
  await delay(125);
  assert.ok(calls >= 2);
  assert.equal(maximumActive, 1);
});

test("health stays lightweight and reports a stalled database without hanging the server", async t => {
  const app = await startAvailabilityServer({
    store: { kind: "postgresql", healthCheck: async () => new Promise(() => {}), close: async () => {} },
    databaseHealthTimeoutMs: 20
  });
  t.after(() => app.close());
  const startedAt = Date.now();
  const response = await fetch(`${app.baseURL}/api/health`);
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.status, "degraded");
  assert.equal(payload.databaseConnection, "unavailable");
  assert.ok(Date.now() - startedAt < 250);
});

test("Chessground browser assets are served from the existing asset boundary", async t => {
  const app = await startAvailabilityServer();
  t.after(() => app.close());
  const [index, adapter, chessground, styles] = await Promise.all([
    fetch(`${app.baseURL}/`),
    fetch(`${app.baseURL}/assets/chessground/boardcalls-adapter.js`),
    fetch(`${app.baseURL}/assets/chessground/chessground.js`),
    fetch(`${app.baseURL}/assets/chessground/chessground.base.css`)
  ]);
  assert.deepEqual([index.status, adapter.status, chessground.status, styles.status], [200, 200, 200, 200]);
  assert.match(await index.text(), /assets\/chessground\/chessground\.base\.css/);
  assert.match(await adapter.text(), /import \{ Chessground \} from "\.\/chessground\.js"/);
});
