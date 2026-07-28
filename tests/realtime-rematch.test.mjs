import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { WebSocket } from "ws";
import { MatchService } from "../match-service.mjs";
import { createBoardCallServer } from "../server.mjs";

async function startServer() {
  const dataDir = await mkdtemp(join(tmpdir(), "boardcall-rematch-test-"));
  const matches = new MatchService({ random: () => 0 });
  const server = await createBoardCallServer({ dataDir, matches, environment: { NODE_ENV: "test" } });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  return {
    dataDir,
    matches,
    server,
    baseURL: `http://127.0.0.1:${server.address().port}`,
    websocketURL: `ws://127.0.0.1:${server.address().port}`
  };
}

async function request(app, path, { method = "GET", cookie = "", body } = {}) {
  const response = await fetch(`${app.baseURL}${path}`, {
    method,
    headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  return { response, payload: await response.json() };
}

async function createPlayer(app, email, username) {
  const signup = await request(app, "/api/auth/signup", {
    method: "POST",
    body: { email, password: "BoardCall123!", gender: "male", acceptedTerms: true }
  });
  const cookie = signup.response.headers.get("set-cookie").split(";")[0];
  const named = await request(app, "/api/profile/username", { method: "PUT", cookie, body: { username } });
  assert.equal(named.response.status, 200);
  return cookie;
}

async function connect(app, matchId, cookie) {
  const messages = [];
  const waiters = [];
  const socket = new WebSocket(`${app.websocketURL}/api/realtime?matchId=${matchId}`, {
    headers: { Cookie: cookie, Origin: app.baseURL }
  });
  socket.on("message", data => {
    const message = JSON.parse(data.toString());
    const index = waiters.findIndex(waiter => waiter.predicate(message));
    if (index >= 0) {
      const [waiter] = waiters.splice(index, 1);
      clearTimeout(waiter.timer);
      waiter.resolve(message);
    } else messages.push(message);
  });
  await new Promise((resolve, reject) => {
    socket.once("open", resolve);
    socket.once("error", reject);
  });
  const next = (predicate, timeoutMs = 2_000) => {
    const index = messages.findIndex(predicate);
    if (index >= 0) return Promise.resolve(messages.splice(index, 1)[0]);
    return new Promise((resolve, reject) => {
      const waiter = { predicate, resolve, timer: null };
      waiter.timer = setTimeout(() => {
        const pendingIndex = waiters.indexOf(waiter);
        if (pendingIndex >= 0) waiters.splice(pendingIndex, 1);
        reject(new Error("Timed out waiting for a rematch message."));
      }, timeoutMs);
      waiters.push(waiter);
    });
  };
  return { socket, next };
}

test("completed match sockets deliver one rematch request and create one color-swapped match", async t => {
  const app = await startServer();
  const sockets = [];
  t.after(async () => {
    for (const socket of sockets) socket.close();
    await new Promise(resolve => app.server.close(resolve));
    await rm(app.dataDir, { recursive: true, force: true });
  });

  const whiteCookie = await createPlayer(app, "rematch-white@boardcall.test", "RematchWhite");
  const blackCookie = await createPlayer(app, "rematch-black@boardcall.test", "RematchBlack");
  await request(app, "/api/matchmaking/join", { method: "POST", cookie: whiteCookie, body: { minutes: 5, mode: "call" } });
  const paired = await request(app, "/api/matchmaking/join", { method: "POST", cookie: blackCookie, body: { minutes: 5, mode: "call" } });
  const matchId = paired.payload.match.id;

  const white = await connect(app, matchId, whiteCookie);
  const black = await connect(app, matchId, blackCookie);
  sockets.push(white.socket, black.socket);
  await white.next(message => message.type === "ready");
  await black.next(message => message.type === "ready");

  const resigned = await request(app, `/api/matches/${matchId}/resign`, { method: "POST", cookie: whiteCookie, body: {} });
  assert.equal(resigned.response.status, 200);
  await white.next(message => message.type === "match-snapshot" && message.match.game.status === "resigned");
  await black.next(message => message.type === "match-snapshot" && message.match.game.status === "resigned");

  white.socket.send(JSON.stringify({ type: "rematch-request" }));
  const outgoing = await white.next(message => message.type === "rematch-request");
  const incoming = await black.next(message => message.type === "rematch-request");
  assert.equal(outgoing.request.direction, "outgoing");
  assert.equal(incoming.request.direction, "incoming");
  assert.equal(incoming.request.player.username, "rematchwhite");
  assert.deepEqual(incoming.request.settings, { minutes: 5, mode: "call", rated: true, color: "swap" });

  white.socket.send(JSON.stringify({ type: "rematch-request" }));
  const duplicate = await white.next(message => message.type === "rematch-error");
  assert.equal(duplicate.code, "REMATCH_PENDING");

  black.socket.send(JSON.stringify({ type: "rematch-response", requestId: incoming.request.id, action: "accept" }));
  const whiteAccepted = await white.next(message => message.type === "rematch-accepted");
  const blackAccepted = await black.next(message => message.type === "rematch-accepted");
  assert.equal(whiteAccepted.match.id, blackAccepted.match.id);
  assert.notEqual(whiteAccepted.match.id, matchId);
  assert.equal(whiteAccepted.match.playerColor, "b");
  assert.equal(blackAccepted.match.playerColor, "w");
  assert.equal(whiteAccepted.match.source, "rematch");
  assert.equal(whiteAccepted.match.game.status, "active");
  assert.equal(whiteAccepted.match.game.history.length, 0);

  black.socket.send(JSON.stringify({ type: "rematch-response", requestId: incoming.request.id, action: "accept" }));
  const secondAccept = await black.next(message => message.type === "rematch-error");
  assert.equal(secondAccept.code, "REMATCH_NOT_FOUND");
  assert.equal([...app.matches.matches.values()].filter(match => match.source === "rematch").length, 1);
});

test("rematch requests support cancel, decline, expiry, and reject crossed requests", () => {
  let now = 10_000;
  const matches = new MatchService({ now: () => now, random: () => 0, rematchTtlMs: 1_000 });
  const first = { id: "first", username: "FirstPlayer", rating: 1200 };
  const second = { id: "second", username: "SecondPlayer", rating: 1200 };
  matches.join(first, { minutes: 3, mode: "chat" });
  const joined = matches.join(second, { minutes: 3, mode: "chat" });
  const match = matches.getForUser(joined.match.id, first.id);
  match.game.status = "draw";

  const firstRequest = matches.requestRematch(first, match.id);
  assert.throws(() => matches.requestRematch(first, match.id), error => error.code === "REMATCH_PENDING");
  assert.throws(() => matches.requestRematch(second, match.id), error => error.code === "REMATCH_RESPONSE_REQUIRED");
  assert.equal(matches.cancelRematch(first, match.id, firstRequest.id).status, "cancelled");

  const secondRequest = matches.requestRematch(second, match.id);
  assert.equal(matches.respondRematch(first, match.id, secondRequest.id, "decline").request.status, "declined");

  const expiring = matches.requestRematch(first, match.id);
  now = expiring.expiresAt + 1;
  assert.equal(matches.expireRematch(expiring.id).status, "expired");
  assert.equal(matches.pendingRematchFor(match.id, second.id), null);
});
