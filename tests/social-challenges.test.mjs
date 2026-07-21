import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { WebSocket } from "ws";
import { createBoardCallServer } from "../server.mjs";

async function startApp(options = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), "boardcall-social-test-"));
  const server = await createBoardCallServer({ dataDir, environment: { NODE_ENV: "test" }, sendEmail: async () => {}, ...options });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const baseURL = `http://127.0.0.1:${server.address().port}`;
  return { baseURL, server, async close() { for (const socket of server.realtime.websocketServer.clients) socket.terminate(); await new Promise(resolve => server.close(resolve)); await rm(dataDir, { recursive: true, force: true }); } };
}

async function request(app, path, { method = "GET", body, cookie } = {}) {
  const response = await fetch(`${app.baseURL}${path}`, { method, headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(cookie ? { Cookie: cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const payload = await response.json();
  return { response, payload, cookie: (response.headers.get("set-cookie") || "").split(";")[0] };
}

async function player(app, email, username) {
  const signup = await request(app, "/api/auth/signup", { method: "POST", body: { email, password: "social-test-password", gender: "female" } });
  const named = await request(app, "/api/profile/username", { method: "PUT", cookie: signup.cookie, body: { username } });
  return { cookie: signup.cookie, user: named.payload.user };
}

function openSocial(app, cookie) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(app.baseURL.replace("http", "ws") + "/api/social-realtime", { headers: { Cookie: cookie, Origin: app.baseURL } });
    const timeout = setTimeout(() => reject(new Error("social websocket timeout")), 3000);
    socket.once("error", reject);
    socket.once("message", raw => {
      const message = JSON.parse(raw.toString());
      clearTimeout(timeout);
      assert.equal(message.type, "social-ready");
      resolve(socket);
    });
  });
}

function nextUpdate(socket, expectedType) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { cleanup(); reject(new Error(`missing ${expectedType} update`)); }, 3000);
    const onMessage = raw => {
      const message = JSON.parse(raw.toString());
      if (message.type !== "social-update" || message.event?.type !== expectedType) return;
      cleanup(); resolve(message);
    };
    const cleanup = () => { clearTimeout(timeout); socket.off("message", onMessage); };
    socket.on("message", onMessage);
  });
}

test("friend and challenge activity is pushed live and creates the configured private match", async t => {
  const app = await startApp();
  t.after(() => app.close());
  const first = await player(app, "social-one@boardcall.test", "SocialOne");
  const second = await player(app, "social-two@boardcall.test", "SocialTwo");
  const firstSocket = await openSocial(app, first.cookie);
  const secondSocket = await openSocial(app, second.cookie);
  t.after(() => { firstSocket.close(); secondSocket.close(); });

  const incomingPush = nextUpdate(secondSocket, "friend-request");
  await request(app, "/api/friends", { method: "POST", cookie: first.cookie, body: { username: "SocialTwo" } });
  const incoming = await incomingPush;
  assert.equal(incoming.overview.incomingRequests[0].player.username, "SocialOne");

  const acceptedPush = nextUpdate(firstSocket, "friend-request-accept");
  const accepted = await request(app, `/api/friend-requests/${incoming.overview.incomingRequests[0].id}/accept`, { method: "POST", cookie: second.cookie, body: {} });
  assert.equal(accepted.response.status, 200);
  assert.equal((await acceptedPush).overview.friends[0].username, "SocialTwo");

  const challengePush = nextUpdate(secondSocket, "challenge-created");
  const challenged = await request(app, "/api/challenges", { method: "POST", cookie: first.cookie, body: { friendId: second.user.id, minutes: 3, mode: "call", rated: false, color: "w" } });
  assert.equal(challenged.response.status, 201);
  const challenge = (await challengePush).overview.challenges.find(entry => entry.direction === "incoming");
  assert.deepEqual(challenge.settings, { minutes: 3, mode: "call", rated: false, color: "w" });

  const acceptedChallengePush = nextUpdate(firstSocket, "challenge-accepted");
  const challengeAccepted = await request(app, `/api/challenges/${challenge.id}/accept`, { method: "POST", cookie: second.cookie, body: {} });
  assert.equal(challengeAccepted.response.status, 200);
  assert.ok(challengeAccepted.payload.match);
  assert.equal((await acceptedChallengePush).event.matchId, challengeAccepted.payload.match);
  const duplicateAccept = await request(app, `/api/challenges/${challenge.id}/accept`, { method: "POST", cookie: second.cookie, body: {} });
  assert.equal(duplicateAccept.response.status, 200);
  assert.equal(duplicateAccept.payload.match, challengeAccepted.payload.match, "repeated accepts must reuse the authoritative match");
  const senderSocial = await request(app, "/api/social", { cookie: first.cookie });
  const receiverSocial = await request(app, "/api/social", { cookie: second.cookie });
  assert.equal(senderSocial.payload.activeChallengeMatchId, challengeAccepted.payload.match);
  assert.equal(receiverSocial.payload.activeChallengeMatchId, challengeAccepted.payload.match);
  assert.equal(senderSocial.payload.notifications.filter(entry => entry.type === "challenge-accepted" && entry.entityId === challenge.id).length, 1);
  const firstMatch = await request(app, `/api/matches/${challengeAccepted.payload.match}`, { cookie: first.cookie });
  const secondMatch = await request(app, `/api/matches/${challengeAccepted.payload.match}`, { cookie: second.cookie });
  assert.equal(firstMatch.payload.match.mode, "call");
  assert.equal(firstMatch.payload.match.minutes, 3);
  assert.equal(firstMatch.payload.match.rated, false);
  assert.equal(firstMatch.payload.match.playerColor, "w");
  assert.equal(secondMatch.payload.match.playerColor, "b");

  await request(app, `/api/matches/${challengeAccepted.payload.match}/resign`, { method: "POST", cookie: second.cookie, body: {} });
  assert.equal((await request(app, "/api/auth/session", { cookie: first.cookie })).payload.user.rating, 400, "casual challenge must not change rating");

  const ratedChallenge = await request(app, "/api/challenges", { method: "POST", cookie: first.cookie, body: { friendId: second.user.id, minutes: 5, mode: "chat", rated: true, color: "w" } });
  const ratedId = ratedChallenge.payload.challenges.find(entry => entry.direction === "outgoing").id;
  const ratedAccepted = await request(app, `/api/challenges/${ratedId}/accept`, { method: "POST", cookie: second.cookie, body: {} });
  await request(app, `/api/matches/${ratedAccepted.payload.match}/resign`, { method: "POST", cookie: second.cookie, body: {} });
  assert.ok((await request(app, "/api/auth/session", { cookie: first.cookie })).payload.user.rating > 400, "rated challenge must update rating");

  const declinedPush = nextUpdate(firstSocket, "challenge-declined");
  const declinedChallenge = await request(app, "/api/challenges", { method: "POST", cookie: first.cookie, body: { friendId: second.user.id, minutes: 1, mode: "chat", rated: false, color: "random" } });
  const declinedId = declinedChallenge.payload.challenges.find(entry => entry.direction === "outgoing").id;
  assert.equal((await request(app, `/api/challenges/${declinedId}/decline`, { method: "POST", cookie: second.cookie, body: {} })).response.status, 200);
  assert.equal((await declinedPush).event.challengeId, declinedId);
  assert.equal((await request(app, "/api/social", { cookie: first.cookie })).payload.challenges.some(entry => entry.id === declinedId), false);

  const cancelledPush = nextUpdate(secondSocket, "challenge-cancelled");
  const cancelledChallenge = await request(app, "/api/challenges", { method: "POST", cookie: first.cookie, body: { friendId: second.user.id, minutes: 10, mode: "call", rated: false, color: "random" } });
  const cancelledId = cancelledChallenge.payload.challenges.find(entry => entry.direction === "outgoing").id;
  assert.equal((await request(app, `/api/challenges/${cancelledId}/cancel`, { method: "POST", cookie: first.cookie, body: {} })).response.status, 200);
  assert.equal((await cancelledPush).event.challengeId, cancelledId);
  assert.equal((await request(app, "/api/social", { cookie: second.cookie })).payload.challenges.some(entry => entry.id === cancelledId), false);
});

test("pending challenges expire live and disappear from both players after refresh", async t => {
  let nowValue = Date.now();
  const app = await startApp({ now: () => nowValue, challengeExpiryIntervalMs: 10 });
  t.after(() => app.close());
  const first = await player(app, "expiry-one@boardcall.test", "ExpiryOne");
  const second = await player(app, "expiry-two@boardcall.test", "ExpiryTwo");
  const firstSocket = await openSocial(app, first.cookie);
  const secondSocket = await openSocial(app, second.cookie);
  t.after(() => { firstSocket.close(); secondSocket.close(); });

  const requestPush = nextUpdate(secondSocket, "friend-request");
  await request(app, "/api/friends", { method: "POST", cookie: first.cookie, body: { username: "ExpiryTwo" } });
  const incoming = await requestPush;
  await request(app, `/api/friend-requests/${incoming.overview.incomingRequests[0].id}/accept`, { method: "POST", cookie: second.cookie, body: {} });
  await new Promise(resolve => setTimeout(resolve, 20));

  const created = await request(app, "/api/challenges", { method: "POST", cookie: first.cookie, body: { friendId: second.user.id, minutes: 5, mode: "chat", rated: false, color: "random" } });
  const challengeId = created.payload.challenges.find(entry => entry.direction === "outgoing").id;
  const expiredPush = nextUpdate(firstSocket, "challenge-expired");
  nowValue += 61_000;
  assert.equal((await expiredPush).event.type, "challenge-expired");
  assert.equal((await request(app, "/api/social", { cookie: first.cookie })).payload.challenges.some(entry => entry.id === challengeId), false);
  assert.equal((await request(app, "/api/social", { cookie: second.cookie })).payload.challenges.some(entry => entry.id === challengeId), false);
});
