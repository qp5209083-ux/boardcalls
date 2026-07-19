import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { MatchService } from "../match-service.mjs";
import { createBoardCallServer } from "../server.mjs";

async function startTestApp() {
  const dataDir = await mkdtemp(join(tmpdir(), "boardcall-match-test-"));
  let currentTime = Date.now();
  const matches = new MatchService({ now: () => currentTime, random: () => 0 });
  const server = await createBoardCallServer({
    dataDir,
    environment: { NODE_ENV: "test" },
    matches,
    now: () => currentTime,
    sendEmail: async () => {}
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  return {
    baseURL: `http://127.0.0.1:${address.port}`,
    advance(milliseconds) { currentTime += milliseconds; },
    async close() {
      await new Promise(resolve => server.close(resolve));
      await rm(dataDir, { recursive: true, force: true });
    }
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

async function createPlayer(app, email, username) {
  const signup = await request(app, "/api/auth/signup", { method: "POST", body: { email, password: "real-player-password" } });
  assert.equal(signup.response.status, 201);
  const named = await request(app, "/api/profile/username", { method: "PUT", cookie: signup.cookie, body: { username } });
  assert.equal(named.response.status, 200);
  return signup.cookie;
}

test("matchmaking pairs only two authenticated registered BoardCall accounts", async t => {
  const app = await startTestApp();
  t.after(() => app.close());

  const unauthenticated = await request(app, "/api/matchmaking/join", { method: "POST", body: { minutes: 5, mode: "chat" } });
  assert.equal(unauthenticated.response.status, 401);

  const whiteCookie = await createPlayer(app, "white@boardcall.test", "RealWhite");
  const blackCookie = await createPlayer(app, "black@boardcall.test", "RealBlack");

  const firstJoin = await request(app, "/api/matchmaking/join", { method: "POST", cookie: whiteCookie, body: { minutes: 5, mode: "chat" } });
  assert.equal(firstJoin.response.status, 200);
  assert.equal(firstJoin.payload.status, "waiting");

  const cannotMatchSelf = await request(app, "/api/matchmaking/join", { method: "POST", cookie: whiteCookie, body: { minutes: 5, mode: "chat" } });
  assert.equal(cannotMatchSelf.payload.status, "waiting");

  const secondJoin = await request(app, "/api/matchmaking/join", { method: "POST", cookie: blackCookie, body: { minutes: 5, mode: "chat" } });
  assert.equal(secondJoin.payload.status, "matched");
  assert.equal(secondJoin.payload.match.playerColor, "b");
  assert.equal(secondJoin.payload.match.opponent.username, "RealWhite");

  const firstStatus = await request(app, "/api/matchmaking/status", { cookie: whiteCookie });
  assert.equal(firstStatus.payload.status, "matched");
  assert.equal(firstStatus.payload.match.playerColor, "w");
  assert.equal(firstStatus.payload.match.opponent.username, "RealBlack");
  assert.equal(firstStatus.payload.match.id, secondJoin.payload.match.id);
  assert.doesNotMatch(JSON.stringify(firstStatus.payload), /AlexRook|computer opponent/i);
});

test("server-authoritative moves, chat, draw offers, and resignations sync to both players", async t => {
  const app = await startTestApp();
  t.after(() => app.close());
  const whiteCookie = await createPlayer(app, "moves-white@boardcall.test", "MoveWhite");
  const blackCookie = await createPlayer(app, "moves-black@boardcall.test", "MoveBlack");
  await request(app, "/api/matchmaking/join", { method: "POST", cookie: whiteCookie, body: { minutes: 5, mode: "chat" } });
  const matched = await request(app, "/api/matchmaking/join", { method: "POST", cookie: blackCookie, body: { minutes: 5, mode: "chat" } });
  const matchId = matched.payload.match.id;

  const outOfTurn = await request(app, `/api/matches/${matchId}/move`, { method: "POST", cookie: blackCookie, body: { from: { row: 1, col: 4 }, to: { row: 3, col: 4 } } });
  assert.equal(outOfTurn.response.status, 409);
  assert.equal(outOfTurn.payload.code, "NOT_YOUR_TURN");

  const whiteMove = await request(app, `/api/matches/${matchId}/move`, { method: "POST", cookie: whiteCookie, body: { from: { row: 6, col: 4 }, to: { row: 4, col: 4 } } });
  assert.equal(whiteMove.response.status, 200);
  assert.equal(whiteMove.payload.match.game.history.length, 1);
  assert.equal(whiteMove.payload.match.game.history[0].notation, "e4");

  const blackView = await request(app, `/api/matches/${matchId}`, { cookie: blackCookie });
  assert.equal(blackView.payload.match.game.history.length, 1);
  assert.equal(blackView.payload.match.game.turn, "b");

  const sent = await request(app, `/api/matches/${matchId}/messages`, { method: "POST", cookie: blackCookie, body: { text: "Good luck, real opponent!" } });
  assert.equal(sent.response.status, 200);
  assert.equal(sent.payload.match.messages[0].mine, true);
  const received = await request(app, `/api/matches/${matchId}`, { cookie: whiteCookie });
  assert.equal(received.payload.match.messages[0].mine, false);
  assert.equal(received.payload.match.messages[0].username, "MoveBlack");

  await request(app, `/api/matches/${matchId}/draw`, { method: "POST", cookie: whiteCookie, body: { action: "offer" } });
  const drawOffer = await request(app, `/api/matches/${matchId}`, { cookie: blackCookie });
  assert.equal(drawOffer.payload.match.drawOffer, true);
  const declined = await request(app, `/api/matches/${matchId}/draw`, { method: "POST", cookie: blackCookie, body: { action: "decline" } });
  assert.equal(declined.payload.match.drawOffer, false);

  const resigned = await request(app, `/api/matches/${matchId}/resign`, { method: "POST", cookie: blackCookie, body: {} });
  assert.equal(resigned.payload.match.game.status, "resigned");
  assert.equal(resigned.payload.match.game.winner, "w");
  const whiteResult = await request(app, `/api/matches/${matchId}`, { cookie: whiteCookie });
  assert.equal(whiteResult.payload.match.game.status, "resigned");
  assert.equal(whiteResult.payload.match.game.winner, "w");
});

test("a lone player stays waiting and can cancel without receiving a bot", async t => {
  const app = await startTestApp();
  t.after(() => app.close());
  const cookie = await createPlayer(app, "waiting@boardcall.test", "WaitingReal");
  const joined = await request(app, "/api/matchmaking/join", { method: "POST", cookie, body: { minutes: 10, mode: "chat" } });
  assert.equal(joined.payload.status, "waiting");
  app.advance(5_000);
  const stillWaiting = await request(app, "/api/matchmaking/status", { cookie });
  assert.deepEqual(stillWaiting.payload, { status: "waiting", minutes: 10, mode: "chat" });
  const cancelled = await request(app, "/api/matchmaking", { method: "DELETE", cookie });
  assert.equal(cancelled.payload.status, "idle");
  const idle = await request(app, "/api/matchmaking/status", { cookie });
  assert.equal(idle.payload.status, "idle");
});
