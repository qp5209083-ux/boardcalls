import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { WebSocket } from "ws";
import { MatchService } from "../match-service.mjs";
import { createBoardCallServer } from "../server.mjs";

async function startServer(environment = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), "boardcall-realtime-test-"));
  const matches = new MatchService({ random: () => 0 });
  const server = await createBoardCallServer({
    dataDir,
    matches,
    environment: {
      NODE_ENV: "test",
      STUN_URLS: "stun:stun.example.test:3478",
      TURN_URLS: "turn:turn.example.test:3478?transport=udp,turns:turn.example.test:5349?transport=tcp",
      TURN_USERNAME: "temporary-user",
      TURN_CREDENTIAL: "temporary-credential",
      ...environment
    }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  return {
    dataDir,
    matches,
    server,
    baseURL: `http://127.0.0.1:${address.port}`,
    websocketURL: `ws://127.0.0.1:${address.port}`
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
    body: { email, password: "BoardCall123!", gender: "female", acceptedTerms: true }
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
    const waiterIndex = waiters.findIndex(waiter => waiter.predicate(message));
    if (waiterIndex >= 0) {
      const [waiter] = waiters.splice(waiterIndex, 1);
      clearTimeout(waiter.timer);
      waiter.resolve(message);
    } else {
      messages.push(message);
    }
  });
  await new Promise((resolve, reject) => {
    socket.once("open", resolve);
    socket.once("error", reject);
  });
  const next = (predicate, timeoutMs = 2_000) => {
    const index = messages.findIndex(predicate);
    if (index >= 0) return Promise.resolve(messages.splice(index, 1)[0]);
    return new Promise((resolve, reject) => {
      const waiter = { predicate, resolve, reject, timer: null };
      waiter.timer = setTimeout(() => {
        const waiterIndex = waiters.indexOf(waiter);
        if (waiterIndex >= 0) waiters.splice(waiterIndex, 1);
        reject(new Error("Timed out waiting for a real-time message."));
      }, timeoutMs);
      waiters.push(waiter);
    });
  };
  return { socket, next };
}

test("authenticated match WebSockets isolate call signaling and push sequenced moves", async t => {
  const app = await startServer();
  const sockets = [];
  t.after(async () => {
    for (const socket of sockets) socket.close();
    await new Promise(resolve => app.server.close(resolve));
    await rm(app.dataDir, { recursive: true, force: true });
  });

  const whiteCookie = await createPlayer(app, "realtime-white@boardcall.test", "RealtimeWhite");
  const blackCookie = await createPlayer(app, "realtime-black@boardcall.test", "RealtimeBlack");
  const outsiderCookie = await createPlayer(app, "realtime-outsider@boardcall.test", "RealtimeOutsider");

  await request(app, "/api/matchmaking/join", { method: "POST", cookie: whiteCookie, body: { minutes: 5, mode: "call" } });
  const matched = await request(app, "/api/matchmaking/join", { method: "POST", cookie: blackCookie, body: { minutes: 5, mode: "call" } });
  const matchId = matched.payload.match.id;

  const rtc = await request(app, "/api/rtc-config", { cookie: whiteCookie });
  assert.equal(rtc.response.status, 200);
  assert.equal(rtc.payload.turnAvailable, true);
  assert.deepEqual(rtc.payload.iceServers[0].urls, ["stun:stun.example.test:3478"]);
  assert.equal(rtc.payload.iceServers[1].username, "temporary-user");

  const white = await connect(app, matchId, whiteCookie);
  const black = await connect(app, matchId, blackCookie);
  sockets.push(white.socket, black.socket);
  const whiteReady = await white.next(message => message.type === "ready");
  const blackReady = await black.next(message => message.type === "ready");
  assert.equal(whiteReady.match.id, matchId);
  assert.equal(blackReady.match.id, matchId);
  assert.equal(whiteReady.match.playerColor, "w");
  assert.equal(whiteReady.rtcConfig.turnAvailable, true);

  const rejectedOutsider = await new Promise(resolve => {
    const socket = new WebSocket(`${app.websocketURL}/api/realtime?matchId=${matchId}`, {
      headers: { Cookie: outsiderCookie, Origin: app.baseURL }
    });
    socket.once("unexpected-response", (_request, response) => resolve(response.statusCode));
    socket.once("error", () => resolve(0));
  });
  assert.equal(rejectedOutsider, 403);

  white.socket.send(JSON.stringify({ type: "call-ready", camera: false }));
  black.socket.send(JSON.stringify({ type: "call-ready", camera: false }));
  await white.next(message => message.type === "call-peer-ready" && message.ready);
  await black.next(message => message.type === "call-peer-ready" && message.ready);

  white.socket.send(JSON.stringify({
    type: "signal",
    signal: { kind: "description", description: { type: "offer", sdp: "v=0\r\ns=BoardCall test\r\n" } }
  }));
  const relayedOffer = await black.next(message => message.type === "signal");
  assert.equal(relayedOffer.signal.description.type, "offer");
  assert.match(relayedOffer.signal.description.sdp, /BoardCall test/);

  black.socket.send(JSON.stringify({ type: "call-state", camera: true, mic: true }));
  const peerState = await white.next(message => message.type === "call-peer-state");
  assert.equal(peerState.camera, true);
  assert.equal(peerState.mic, true);

  black.socket.send(JSON.stringify({
    type: "signal",
    signal: { kind: "candidate", candidate: { candidate: "", sdpMid: "0", sdpMLineIndex: 0 } }
  }));
  const endOfCandidates = await white.next(message => message.type === "signal" && message.signal.kind === "candidate");
  assert.equal(endOfCandidates.signal.candidate, null);

  const firstMove = {
    type: "move",
    requestId: "white-move-1",
    expectedRevision: 0,
    move: { from: { row: 6, col: 4 }, to: { row: 4, col: 4 } }
  };
  white.socket.send(JSON.stringify(firstMove));
  const whiteMove = await white.next(message => message.type === "match-snapshot" && message.requestId === "white-move-1");
  const blackMove = await black.next(message => message.type === "match-snapshot" && message.cause === "move");
  assert.equal(whiteMove.match.revision, 1);
  assert.equal(blackMove.match.game.history.length, 1);
  assert.equal(blackMove.match.game.history[0].notation, "e4");

  white.socket.send(JSON.stringify(firstMove));
  const duplicate = await white.next(message => message.type === "match-snapshot" && message.requestId === "white-move-1");
  assert.equal(duplicate.match.revision, 1);
  assert.equal(duplicate.match.game.history.length, 1);

  white.socket.send(JSON.stringify({ ...firstMove, requestId: "stale-move", move: { from: { row: 6, col: 3 }, to: { row: 4, col: 3 } } }));
  const stale = await white.next(message => message.type === "error" && message.requestId === "stale-move");
  assert.equal(stale.code, "STALE_MATCH_REVISION");
  assert.equal(stale.match.revision, 1);
});

test("TURN shared secrets create short-lived credentials only for active call participants", async t => {
  const app = await startServer({
    TURN_USERNAME: "",
    TURN_CREDENTIAL: "",
    TURN_SHARED_SECRET: "server-side-test-secret",
    TURN_CREDENTIAL_TTL_SECONDS: "900"
  });
  t.after(async () => {
    await new Promise(resolve => app.server.close(resolve));
    await rm(app.dataDir, { recursive: true, force: true });
  });

  const firstCookie = await createPlayer(app, "turn-first@boardcall.test", "TurnFirst");
  const secondCookie = await createPlayer(app, "turn-second@boardcall.test", "TurnSecond");
  const outsiderCookie = await createPlayer(app, "turn-outsider@boardcall.test", "TurnOutsider");
  await request(app, "/api/matchmaking/join", { method: "POST", cookie: firstCookie, body: { minutes: 3, mode: "call" } });
  await request(app, "/api/matchmaking/join", { method: "POST", cookie: secondCookie, body: { minutes: 3, mode: "call" } });

  const configured = await request(app, "/api/rtc-config", { cookie: firstCookie });
  assert.equal(configured.response.status, 200);
  assert.equal(configured.payload.turnAvailable, true);
  assert.match(configured.payload.iceServers[1].username, /^\d+:[0-9a-f-]+$/);
  assert.notEqual(configured.payload.iceServers[1].credential, "server-side-test-secret");
  assert.doesNotMatch(JSON.stringify(configured.payload), /server-side-test-secret/);

  const blocked = await request(app, "/api/rtc-config", { cookie: outsiderCookie });
  assert.equal(blocked.response.status, 403);
  assert.equal(blocked.payload.code, "CALL_MATCH_REQUIRED");
});

test("native bearer tokens authenticate WebSockets and flood bursts are closed", async t => {
  const nativeOrigin = "https://native.boardcalls.test";
  const app = await startServer({ NATIVE_APP_ORIGINS: nativeOrigin });
  const sockets = [];
  t.after(async () => {
    for (const socket of sockets) socket.close();
    await new Promise(resolve => app.server.close(resolve));
    await rm(app.dataDir, { recursive: true, force: true });
  });

  const signup = await fetch(`${app.baseURL}/api/auth/signup`, {
    method: "POST",
    headers: { Origin: nativeOrigin, "Content-Type": "application/json" },
    body: JSON.stringify({ email: "native-socket@boardcall.test", password: "BoardCall123!", gender: "female", acceptedTerms: true })
  });
  const payload = await signup.json();
  assert.equal(signup.status, 201);
  assert.ok(payload.sessionToken);

  const socket = new WebSocket(`${app.websocketURL}/api/social-realtime`, {
    headers: { Origin: nativeOrigin, "X-BoardCalls-Token": payload.sessionToken }
  });
  sockets.push(socket);
  const messages = [];
  socket.on("message", data => messages.push(JSON.parse(data.toString())));
  await new Promise((resolve, reject) => {
    socket.once("open", resolve);
    socket.once("error", reject);
  });
  await new Promise(resolve => setTimeout(resolve, 25));
  assert.ok(messages.some(message => message.type === "social-ready"));

  const closed = new Promise(resolve => socket.once("close", (code, reason) => resolve({ code, reason: reason.toString() })));
  for (let index = 0; index < 40; index += 1) socket.send(JSON.stringify({ type: "ping", sentAt: index }));
  const result = await closed;
  assert.equal(result.code, 4008);
  assert.match(result.reason, /rate limit/i);
});
