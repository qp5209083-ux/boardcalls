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
    body: { email, password: "friends-test-password" }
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

test("accounts start with zero friends and only show registered players they add", async t => {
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
  assert.equal(missing.payload.code, "PLAYER_NOT_FOUND");

  const self = await request(app, "/api/friends", {
    method: "POST",
    cookie: firstCookie,
    body: { username: "FriendOne" }
  });
  assert.equal(self.response.status, 409);
  assert.equal(self.payload.code, "CANNOT_ADD_SELF");

  const added = await request(app, "/api/friends", {
    method: "POST",
    cookie: firstCookie,
    body: { username: "friendtwo" }
  });
  assert.equal(added.response.status, 200);
  assert.equal(added.payload.friends.length, 1);
  assert.equal(added.payload.friends[0].username, "FriendTwo");
  assert.equal(added.payload.friends[0].online, true);
  assert.equal(added.payload.onlineCount, 1);
  assert.equal("email" in added.payload.friends[0], false);

  const duplicate = await request(app, "/api/friends", {
    method: "POST",
    cookie: firstCookie,
    body: { username: "FriendTwo" }
  });
  assert.equal(duplicate.payload.friends.length, 1);

  const secondStillEmpty = await request(app, "/api/friends", { cookie: secondCookie });
  assert.deepEqual(secondStillEmpty.payload, { friends: [], onlineCount: 0 });

  const removed = await request(app, `/api/friends/${added.payload.friend.id}`, {
    method: "DELETE",
    cookie: firstCookie
  });
  assert.deepEqual(removed.payload, { friends: [], onlineCount: 0 });
});
