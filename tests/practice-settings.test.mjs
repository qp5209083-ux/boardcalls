import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createBoardCallServer } from "../server.mjs";
import { createGame, playMove } from "../chess-engine.js";

async function app() {
  const dataDir = await mkdtemp(join(tmpdir(), "boardcall-practice-test-"));
  const server = await createBoardCallServer({ dataDir, environment: { NODE_ENV: "test" }, sendEmail: async () => {} });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  return { baseURL: `http://127.0.0.1:${server.address().port}`, async close() { await new Promise(resolve => server.close(resolve)); await rm(dataDir, { recursive: true, force: true }); } };
}

async function call(instance, path, { method = "GET", body, cookie } = {}) {
  const response = await fetch(instance.baseURL + path, { method, headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(cookie ? { Cookie: cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { response, payload: await response.json(), cookie: (response.headers.get("set-cookie") || "").split(";")[0] };
}

test("premove preference persists and practice history stays separate from rated history", async t => {
  const instance = await app();
  t.after(() => instance.close());
  const signup = await call(instance, "/api/auth/signup", { method: "POST", body: { email: "practice@boardcall.test", password: "practice-test-password", gender: "female" } });
  const cookie = signup.cookie;
  const preference = await call(instance, "/api/account/preferences", { method: "PATCH", cookie, body: { premove: false } });
  assert.equal(preference.payload.user.preferences.premove, false);
  const session = await call(instance, "/api/auth/session", { cookie });
  assert.equal(session.payload.user.preferences.premove, false);
  assert.equal(session.payload.user.preferences.pieceAnimation, "fast");

  const practice = await call(instance, "/api/practice-games", { method: "POST", cookie, body: {
    id: "0c84a180-0c9e-4af4-bec6-95d5b6374a91",
    bot: { id: "rookie", name: "Rookie Bot", level: "Beginner", elo: "400" }, playerColor: "w", noTimer: true,
    assistance: { showLegal: true, allowUndo: true, coachHints: false }, status: "active", winner: null,
    moves: [{ from: { row: 6, col: 4 }, to: { row: 4, col: 4 } }, { from: { row: 1, col: 4 }, to: { row: 3, col: 4 } }]
  }});
  assert.equal(practice.response.status, 201);
  const practiceHistory = await call(instance, "/api/practice-games", { cookie });
  const rankedHistory = await call(instance, "/api/games", { cookie });
  assert.equal(practiceHistory.payload.games.length, 1);
  assert.equal(practiceHistory.payload.games[0].bot.name, "Rookie Bot");
  assert.equal(practiceHistory.payload.games[0].noTimer, true);
  assert.equal(practiceHistory.payload.games[0].minutes, null);
  assert.equal(rankedHistory.payload.games.length, 0);

  const staleTimedClient = await call(instance, "/api/practice-games", { method: "POST", cookie, body: {
    id: "a6d9c39e-1584-43d0-b803-e1872c2a3b17",
    bot: { id: "club", name: "Club Bot" }, playerColor: "b", noTimer: false, minutes: 1,
    status: "timeout", winner: "w", moves: []
  }});
  assert.equal(staleTimedClient.response.status, 201);
  assert.equal(staleTimedClient.payload.game.noTimer, true);
  assert.equal(staleTimedClient.payload.game.minutes, null);
  assert.notEqual(staleTimedClient.payload.game.status, "timeout");

  const illegal = await call(instance, "/api/practice-games", { method: "POST", cookie, body: {
    bot: { id: "engine", name: "Engine Bot" }, playerColor: "w", noTimer: true,
    moves: [{ from: { row: 7, col: 4 }, to: { row: 5, col: 4 } }]
  }});
  assert.equal(illegal.response.status, 400);
  assert.equal(illegal.payload.code, "INVALID_PRACTICE_GAME");
});

test("every Practice bot level produces a legal engine move", async () => {
  const outputs = [];
  globalThis.self = { postMessage(message) { outputs.push(message); } };
  await import(`../practice-worker.js?test=${Date.now()}`);
  for (const level of ["rookie", "casual", "club", "sharp", "master", "engine"]) {
    const game = createGame(5);
    outputs.length = 0;
    globalThis.self.onmessage({ data: { type: "move", requestId: level, level, game } });
    assert.equal(outputs[0].type, "move");
    assert.equal(outputs[0].requestId, level);
    assert.ok(playMove(game, outputs[0].move), `${level} returned an illegal move`);
  }
  delete globalThis.self;
});
