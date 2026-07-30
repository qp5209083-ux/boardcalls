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
    server,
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
  assert.equal(missing.payload.error, "No BoardCalls user was found with that username.");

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
  assert.equal(duplicate.payload.error, "A friend request is already pending.");

  const reverseDuplicate = await request(app, "/api/friends", {
    method: "POST",
    cookie: secondCookie,
    body: { username: "FriendOne" }
  });
  assert.equal(reverseDuplicate.response.status, 409);
  assert.equal(reverseDuplicate.payload.code, "INCOMING_FRIEND_REQUEST_EXISTS");
  assert.equal(reverseDuplicate.payload.error, "A friend request is already pending.");

  const secondOverview = await request(app, "/api/social", { cookie: secondCookie });
  assert.equal(secondOverview.payload.incomingRequests.length, 1);
  assert.equal(secondOverview.payload.incomingRequests[0].player.username, "friendone");
  assert.equal(secondOverview.payload.notifications[0].type, "friend-request");

  const accepted = await request(app, `/api/friend-requests/${secondOverview.payload.incomingRequests[0].id}/accept`, {
    method: "POST", cookie: secondCookie, body: {}
  });
  assert.equal(accepted.response.status, 200);
  assert.equal(accepted.payload.friends[0].username, "friendone");

  const alreadyFriends = await request(app, "/api/friends", {
    method: "POST",
    cookie: firstCookie,
    body: { username: "FriendTwo" }
  });
  assert.equal(alreadyFriends.response.status, 409);
  assert.equal(alreadyFriends.payload.code, "ALREADY_FRIENDS");
  assert.equal(alreadyFriends.payload.error, "You are already friends.");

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

test("Add Friend resolves the existing one-character M account case-insensitively", async t => {
  const app = await startTestApp();
  t.after(() => app.close());

  const specialSignup = await request(app, "/api/auth/signup", {
    method: "POST",
    body: { email: "mm4329824@gmail.com", password: "friends-test-password", gender: "female" }
  });
  assert.equal(specialSignup.response.status, 201);
  await app.server.accountStore.mutate(database => {
    const special = database.users.find(user => user.email === "mm4329824@gmail.com");
    special.role = "admin";
  });
  const named = await request(app, "/api/profile/username", {
    method: "PUT",
    cookie: specialSignup.cookie,
    body: { username: "M" }
  });
  assert.equal(named.response.status, 200);
  assert.equal(named.payload.user.username, "M");

  const firstCookie = await createPlayer(app, "lookup-one@boardcall.test", "LookupOne");
  const secondCookie = await createPlayer(app, "lookup-two@boardcall.test", "LookupTwo");

  const uppercase = await request(app, "/api/friends", {
    method: "POST",
    cookie: firstCookie,
    body: { username: " M " }
  });
  assert.equal(uppercase.response.status, 202);
  assert.equal(uppercase.payload.outgoingRequests[0].player.username, "M");

  const lowercase = await request(app, "/api/friends", {
    method: "POST",
    cookie: secondCookie,
    body: { username: "m" }
  });
  assert.equal(lowercase.response.status, 202);
  assert.equal(lowercase.payload.outgoingRequests[0].player.username, "M");

  const self = await request(app, "/api/friends", {
    method: "POST",
    cookie: specialSignup.cookie,
    body: { username: "m" }
  });
  assert.equal(self.response.status, 409);
  assert.equal(self.payload.error, "You cannot add yourself as a friend.");

  const empty = await request(app, "/api/friends", {
    method: "POST",
    cookie: firstCookie,
    body: { username: "   " }
  });
  assert.equal(empty.response.status, 400);
  assert.deepEqual({ code: empty.payload.code, error: empty.payload.error }, {
    code: "USERNAME_REQUIRED",
    error: "Enter a username."
  });

  const malformed = await request(app, "/api/friends", {
    method: "POST",
    cookie: firstCookie,
    body: { username: "bad name!" }
  });
  assert.equal(malformed.response.status, 400);
  assert.deepEqual({ code: malformed.payload.code, error: malformed.payload.error }, {
    code: "INVALID_USERNAME",
    error: "That username format is not valid."
  });
});
