import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { WebSocket } from "ws";
import { ModerationService } from "../moderation-service.mjs";
import { createBoardCallServer } from "../server.mjs";

async function request(app, path, { method = "GET", body, cookie } = {}) {
  const response = await fetch(`${app.baseURL}${path}`, {
    method,
    headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  let payload = {};
  try { payload = await response.clone().json(); } catch {}
  return { response, payload, cookie: (response.headers.get("set-cookie") || "").split(";")[0] };
}

async function createPlayer(app, email, username) {
  const signup = await request(app, "/api/auth/signup", { method: "POST", body: { email, password: "BoardCall-test-123", gender: "male" } });
  assert.equal(signup.response.status, 201);
  const named = await request(app, "/api/profile/username", { method: "PUT", cookie: signup.cookie, body: { username } });
  assert.equal(named.response.status, 200);
  return { cookie: signup.cookie, id: named.payload.user.id, role: named.payload.user.role, email, password: "BoardCall-test-123" };
}

async function becomeFriends(app, sender, receiver, receiverUsername) {
  const sent = await request(app, "/api/friends", { method: "POST", cookie: sender.cookie, body: { username: receiverUsername } });
  assert.equal(sent.response.status, 202);
  const incoming = await request(app, "/api/social", { cookie: receiver.cookie });
  const accepted = await request(app, `/api/friend-requests/${incoming.payload.incomingRequests[0].id}/accept`, { method: "POST", cookie: receiver.cookie, body: {} });
  assert.equal(accepted.response.status, 200);
}

async function startApp(now = () => Date.now()) {
  const dataDir = await mkdtemp(join(tmpdir(), "boardcall-chat-admin-"));
  const server = await createBoardCallServer({ dataDir, environment: { NODE_ENV: "test" }, sendEmail: async () => {}, now });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return {
    baseURL: `http://127.0.0.1:${server.address().port}`,
    server,
    async close() {
      for (const socket of server.realtime.websocketServer.clients) socket.terminate();
      await new Promise(resolve => server.close(resolve));
      await rm(dataDir, { recursive: true, force: true });
    }
  };
}

function waitForSocketMessage(socket, predicate, timeoutMs = 3_000) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.off("message", onMessage);
      reject(new Error("Timed out waiting for realtime event."));
    }, timeoutMs);
    const onMessage = raw => {
      let message;
      try { message = JSON.parse(raw.toString()); } catch { return; }
      if (!predicate(message)) return;
      clearTimeout(timeout);
      socket.off("message", onMessage);
      resolve(message);
    };
    socket.on("message", onMessage);
  });
}

test("moderation query failures preserve core sessions but fail staff access closed", async () => {
  const events = [];
  const moderation = new ModerationService({
    store: {
      moderationState: async () => { throw Object.assign(new Error("optional schema unavailable"), { code: "42P01" }); }
    },
    now: () => 100_000,
    logError: event => events.push(event)
  });
  const user = { id: "10000000-0000-4000-8000-000000000001", role: "user", accountStatus: "active" };
  const active = await moderation.assertActive(user);
  assert.equal(active.id, user.id);
  assert.equal(active.moderationAvailable, false);
  await assert.rejects(
    moderation.assertStaff({ ...user, role: "owner" }),
    error => error.code === "MODERATION_UNAVAILABLE" && error.status === 503
  );
  assert.deepEqual(events, [{ event: "moderation.session-degraded", code: "42P01" }]);
});

test("private direct chat requires friendship, persists unread messages, and preserves report evidence", async t => {
  const app = await startApp();
  t.after(() => app.close());
  const alex = await createPlayer(app, "chat-alex@boardcall.test", "ChatAlex");
  const bela = await createPlayer(app, "chat-bela@boardcall.test", "ChatBela");
  const stranger = await createPlayer(app, "chat-stranger@boardcall.test", "ChatStranger");

  const deniedBeforeFriendship = await request(app, "/api/conversations", { method: "POST", cookie: alex.cookie, body: { friendId: bela.id } });
  assert.equal(deniedBeforeFriendship.response.status, 403);
  assert.equal(deniedBeforeFriendship.payload.code, "CHAT_FRIEND_REQUIRED");

  await becomeFriends(app, alex, bela, "ChatBela");
  const opened = await request(app, "/api/conversations", { method: "POST", cookie: alex.cookie, body: { friendId: bela.id } });
  assert.equal(opened.response.status, 201);
  const conversationId = opened.payload.conversation.id;
  assert.ok(conversationId);

  const strangerRead = await request(app, `/api/conversations/${conversationId}`, { cookie: stranger.cookie });
  assert.equal(strangerRead.response.status, 404);
  assert.equal(strangerRead.payload.code, "CONVERSATION_NOT_FOUND");

  const sent = await request(app, `/api/conversations/${conversationId}/messages`, { method: "POST", cookie: alex.cookie, body: { text: "A private hello" } });
  assert.equal(sent.response.status, 201);
  assert.equal(sent.payload.message.text, "A private hello");

  const belaOverview = await request(app, "/api/conversations", { cookie: bela.cookie });
  assert.equal(belaOverview.payload.unreadCount, 1);
  assert.equal(belaOverview.payload.conversations[0].latestMessage.text, "A private hello");
  const belaSocial = await request(app, "/api/social", { cookie: bela.cookie });
  assert.equal(belaSocial.payload.notifications[0].type, "direct-message");

  const realtime = new WebSocket(`${app.baseURL.replace(/^http/, "ws")}/api/social-realtime`, {
    headers: { Cookie: bela.cookie, Origin: app.baseURL }
  });
  t.after(() => realtime.terminate());
  await waitForSocketMessage(realtime, message => message.type === "social-ready");
  const liveDelivery = waitForSocketMessage(realtime, message => message.type === "social-update" && message.event?.type === "direct-message");
  const secondMessage = await request(app, `/api/conversations/${conversationId}/messages`, { method: "POST", cookie: alex.cookie, body: { text: "Delivered in real time" } });
  assert.equal(secondMessage.response.status, 201);
  const liveEvent = await liveDelivery;
  assert.equal(liveEvent.event.conversationId, conversationId);
  const liveOverview = await request(app, "/api/conversations", { cookie: bela.cookie });
  assert.equal(liveOverview.payload.unreadCount, 2);
  realtime.terminate();

  const history = await request(app, `/api/conversations/${conversationId}`, { cookie: bela.cookie });
  assert.equal(history.payload.messages.length, 2);
  assert.equal(history.payload.messages[0].mine, false);
  assert.equal("email" in history.payload.messages[0].sender, false);
  const read = await request(app, `/api/conversations/${conversationId}/read`, { method: "PATCH", cookie: bela.cookie, body: {} });
  assert.equal(read.payload.unreadCount, 0);

  const reported = await request(app, `/api/direct-messages/${history.payload.messages[0].id}/report`, { method: "POST", cookie: bela.cookie, body: { details: "Abusive context" } });
  assert.equal(reported.response.status, 201);
  const duplicateReport = await request(app, `/api/direct-messages/${history.payload.messages[0].id}/report`, { method: "POST", cookie: bela.cookie, body: { details: "Again" } });
  assert.equal(duplicateReport.response.status, 409);
  const storedReport = await app.server.accountStore.read(database => database.reports.find(report => report.id === reported.payload.id));
  assert.equal(storedReport.metadata.contentSnapshot, "A private hello");
  assert.equal(storedReport.metadata.conversationId, conversationId);

  await request(app, `/api/friends/${bela.id}`, { method: "DELETE", cookie: alex.cookie });
  const retainedHistory = await request(app, `/api/conversations/${conversationId}`, { cookie: alex.cookie });
  assert.equal(retainedHistory.response.status, 200);
  assert.equal(retainedHistory.payload.conversation.canMessage, false);
  const deniedAfterRemoval = await request(app, `/api/conversations/${conversationId}/messages`, { method: "POST", cookie: alex.cookie, body: { text: "Blocked after removal" } });
  assert.equal(deniedAfterRemoval.response.status, 403);
  assert.equal(deniedAfterRemoval.payload.code, "CHAT_FRIEND_REQUIRED");

  await becomeFriends(app, alex, bela, "ChatBela");
  const blocked = await request(app, `/api/users/${alex.id}/block`, { method: "POST", cookie: bela.cookie, body: {} });
  assert.equal(blocked.response.status, 200);
  const deniedAfterBlock = await request(app, `/api/conversations/${conversationId}/messages`, { method: "POST", cookie: alex.cookie, body: { text: "Blocked interaction" } });
  assert.equal(deniedAfterBlock.response.status, 403);
  assert.equal(deniedAfterBlock.payload.code, "INTERACTION_BLOCKED");
  const historyAfterBlock = await request(app, `/api/conversations/${conversationId}`, { cookie: alex.cookie });
  assert.equal(historyAfterBlock.response.status, 200);
  assert.equal(historyAfterBlock.payload.messages.length, 2);
});

test("owner moderation is server-authorized, hierarchy-safe, audited, and temporary bans expire", async t => {
  let now = Date.UTC(2026, 6, 20, 12, 0, 0);
  const app = await startApp(() => now);
  t.after(() => app.close());
  const owner = await createPlayer(app, "owner-test@boardcall.test", "BoardCallOwner");
  const target = await createPlayer(app, "moderation-target@boardcall.test", "ModerationTarget");
  const admin = await createPlayer(app, "moderation-admin@boardcall.test", "StaffHelper");
  assert.equal(owner.role, "user", "the owner email is never elevated by the public signup path");
  await app.server.accountStore.mutate(database => {
    database.users.find(user => user.id === owner.id).role = "owner";
    database.users.find(user => user.id === admin.id).role = "admin";
  });
  const ownerLogin = await request(app, "/api/auth/login", { method: "POST", body: { email: owner.email, password: owner.password, remember: true } });
  const targetLogin = await request(app, "/api/auth/login", { method: "POST", body: { email: target.email, password: target.password, remember: true } });
  const adminLogin = await request(app, "/api/auth/login", { method: "POST", body: { email: admin.email, password: admin.password, remember: true } });

  const normalDenied = await request(app, "/api/admin", { cookie: targetLogin.cookie });
  assert.equal(normalDenied.response.status, 403);
  assert.equal(normalDenied.payload.code, "ADMIN_ACCESS_DENIED");
  const normalWriteDenied = await request(app, `/api/admin/users/${owner.id}/ban`, { method: "POST", cookie: targetLogin.cookie, body: { duration: "24h", reason: "Unauthorized" } });
  assert.equal(normalWriteDenied.response.status, 403);
  assert.equal(normalWriteDenied.payload.code, "ADMIN_ACCESS_DENIED");
  const ownerDashboard = await request(app, "/api/admin", { cookie: ownerLogin.cookie });
  assert.equal(ownerDashboard.response.status, 200);
  assert.equal(ownerDashboard.payload.users.some(user => user.role === "owner"), true);

  const selfBan = await request(app, `/api/admin/users/${owner.id}/ban`, { method: "POST", cookie: ownerLogin.cookie, body: { duration: "24h", reason: "No" } });
  assert.equal(selfBan.response.status, 409);
  assert.equal(selfBan.payload.code, "CANNOT_MODERATE_SELF");
  const adminCannotBanOwner = await request(app, `/api/admin/users/${owner.id}/ban`, { method: "POST", cookie: adminLogin.cookie, body: { duration: "24h", reason: "No" } });
  assert.equal(adminCannotBanOwner.response.status, 403);
  assert.equal(adminCannotBanOwner.payload.code, "MODERATION_HIERARCHY_BLOCKED");

  const banned = await request(app, `/api/admin/users/${target.id}/ban`, { method: "POST", cookie: ownerLogin.cookie, body: { duration: "24h", reason: "Abusive behavior" } });
  assert.equal(banned.response.status, 200);
  assert.equal(banned.payload.ban.duration, "24 hours");
  const suspendedSession = await request(app, "/api/auth/session", { cookie: targetLogin.cookie });
  assert.equal(suspendedSession.payload.user.accountStatus, "suspended");
  assert.equal(suspendedSession.payload.user.suspension.reason, "Abusive behavior");
  const blockedGameAccess = await request(app, "/api/games", { cookie: targetLogin.cookie });
  assert.equal(blockedGameAccess.response.status, 403);
  assert.equal(blockedGameAccess.payload.code, "ACCOUNT_SUSPENDED");

  now += 24 * 60 * 60 * 1_000 + 1;
  const restoredSession = await request(app, "/api/auth/session", { cookie: targetLogin.cookie });
  assert.equal(restoredSession.payload.user.accountStatus, "active");
  const restoredAccess = await request(app, "/api/games", { cookie: targetLogin.cookie });
  assert.equal(restoredAccess.response.status, 200);

  const sevenDay = await request(app, `/api/admin/users/${target.id}/ban`, { method: "POST", cookie: ownerLogin.cookie, body: { duration: "7d", reason: "Repeated abuse" } });
  assert.equal(sevenDay.payload.ban.duration, "7 days");
  const unbanned = await request(app, `/api/admin/users/${target.id}/unban`, { method: "POST", cookie: ownerLogin.cookie, body: { reason: "Appeal accepted" } });
  assert.equal(unbanned.response.status, 200);
  const permanent = await request(app, `/api/admin/users/${target.id}/ban`, { method: "POST", cookie: ownerLogin.cookie, body: { duration: "permanent", reason: "Severe abuse" } });
  assert.equal(permanent.payload.ban.permanent, true);

  const dashboardAfterActions = await request(app, "/api/admin", { cookie: ownerLogin.cookie });
  assert.equal(dashboardAfterActions.payload.history.some(action => action.action === "BAN_24H"), true);
  assert.equal(dashboardAfterActions.payload.history.some(action => action.action === "BAN_7D"), true);
  assert.equal(dashboardAfterActions.payload.history.some(action => action.action === "BAN_PERMANENT"), true);
  assert.equal(dashboardAfterActions.payload.history.some(action => action.action === "UNBAN"), true);

  const ownerProfile = await request(app, "/api/public-profiles/BoardCallOwner", { cookie: targetLogin.cookie });
  assert.equal(ownerProfile.payload.profile.role, "owner");
  assert.equal(Object.hasOwn(ownerProfile.payload.profile, "email"), false);
});
