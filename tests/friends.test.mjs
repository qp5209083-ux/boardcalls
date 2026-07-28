import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createBoardCallServer } from "../server.mjs";

async function startTestApp() {
  const dataDir = await mkdtemp(join(tmpdir(), "boardcall-friends-test-"));
  const server = await createBoardCallServer({
    dataDir,
    environment: { NODE_ENV: "test" },
    sendEmail: async () => {}
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  return {
    baseURL: `http://127.0.0.1:${address.port}`,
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
  const signup = await request(app, "/api/auth/signup", {
    method: "POST",
    body: { email, password: "friends-test-password", gender: "female" }
  });
  assert.equal(signup.response.status, 201);
  const named = await request(app, "/api/profile/username", {
    method: "PUT",
    cookie: signup.cookie,
    body: { username }
  });
  assert.equal(named.response.status, 200);
  return signup.cookie;
}

test("friend requests are mutual, deduplicated, removable, and block-aware", async t => {
  const app = await startTestApp();
  t.after(() => app.close());

  const unauthenticated = await request(app, "/api/friends");
  assert.equal(unauthenticated.response.status, 401);

  const firstCookie = await createPlayer(app, "friend-one@boardcall.test", "FriendOne");
  const secondCookie = await createPlayer(app, "friend-two@boardcall.test", "FriendTwo");

  const emptyFirst = await request(app, "/api/friends", { cookie: firstCookie });
  const emptySecond = await request(app, "/api/friends", { cookie: secondCookie });
  assert.deepEqual(emptyFirst.payload, { friends: [], onlineCount: 0 });
  assert.deepEqual(emptySecond.payload, { friends: [], onlineCount: 0 });

  const missing = await request(app, "/api/friends", {
    method: "POST",
    cookie: firstCookie,
    body: { username: "NobodyHere" }
  });
  assert.equal(missing.response.status, 404);
  assert.equal(missing.payload.code, "USER_NOT_FOUND");
  assert.equal(missing.payload.error, "User not found.");

  const self = await request(app, "/api/friends", {
    method: "POST",
    cookie: firstCookie,
    body: { username: "FriendOne" }
  });
  assert.equal(self.response.status, 409);
  assert.equal(self.payload.code, "CANNOT_ADD_SELF");

  const sent = await request(app, "/api/friends", {
    method: "POST",
    cookie: firstCookie,
    body: { username: "friendtwo" }
  });
  assert.equal(sent.response.status, 202);
  assert.equal(sent.payload.friends.length, 0);
  assert.equal(sent.payload.outgoingRequests[0].player.username, "friendtwo");

  const duplicate = await request(app, "/api/friends", {
    method: "POST",
    cookie: firstCookie,
    body: { username: "FriendTwo" }
  });
  assert.equal(duplicate.response.status, 409);
  assert.equal(duplicate.payload.code, "FRIEND_REQUEST_EXISTS");
  assert.equal(duplicate.payload.error, "Friend request already sent.");

  const secondOverview = await request(app, "/api/social", { cookie: secondCookie });
  assert.equal(secondOverview.payload.incomingRequests.length, 1);
  assert.equal(secondOverview.payload.incomingRequests[0].player.username, "friendone");
  assert.equal(secondOverview.payload.notifications[0].type, "friend-request");

  const accepted = await request(app, `/api/friend-requests/${secondOverview.payload.incomingRequests[0].id}/accept`, {
    method: "POST", cookie: secondCookie, body: {}
  });
  assert.equal(accepted.response.status, 200);
  assert.equal(accepted.payload.friends[0].username, "friendone");

  const firstFriends = await request(app, "/api/social", { cookie: firstCookie });
  assert.equal(firstFriends.payload.friends[0].username, "friendtwo");
  assert.equal(firstFriends.payload.notifications.some(entry => entry.type === "friend-accepted"), true);
  assert.equal("email" in firstFriends.payload.friends[0], false);

  const removed = await request(app, `/api/friends/${firstFriends.payload.friends[0].id}`, {
    method: "DELETE",
    cookie: firstCookie
  });
  assert.equal(removed.payload.friends.length, 0);
  const removedOtherSide = await request(app, "/api/friends", { cookie: secondCookie });
  assert.equal(removedOtherSide.payload.friends.length, 0);

  await request(app, "/api/friends", { method: "POST", cookie: firstCookie, body: { username: "FriendTwo" } });
  const requestToBlock = await request(app, "/api/social", { cookie: secondCookie });
  const blocked = await request(app, `/api/friend-requests/${requestToBlock.payload.incomingRequests[0].id}/block`, { method: "POST", cookie: secondCookie, body: {} });
  assert.equal(blocked.response.status, 200);
  assert.equal(blocked.payload.blocked[0].username, "friendone");
  const blockedRequest = await request(app, "/api/friends", { method: "POST", cookie: firstCookie, body: { username: "FriendTwo" } });
  assert.equal(blockedRequest.response.status, 403);
  assert.equal(blockedRequest.payload.error, "You cannot add this user.");
  await request(app, `/api/blocked-users/${blocked.payload.blocked[0].id}`, { method: "DELETE", cookie: secondCookie });
  const afterUnblock = await request(app, "/api/friends", { method: "POST", cookie: firstCookie, body: { username: "FriendTwo" } });
  assert.equal(afterUnblock.response.status, 202);
});
