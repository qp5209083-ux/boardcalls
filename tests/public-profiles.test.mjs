import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createBoardCallServer } from "../server.mjs";

async function request(app, path, { method = "GET", body, cookie, accept } = {}) {
  const response = await fetch(`${app.baseURL}${path}`, {
    method,
    headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(cookie ? { Cookie: cookie } : {}), ...(accept ? { Accept: accept } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  let payload = {};
  try { payload = await response.clone().json(); } catch {}
  return { response, payload, cookie: (response.headers.get("set-cookie") || "").split(";")[0] };
}

async function player(app, email, username) {
  const signup = await request(app, "/api/auth/signup", { method: "POST", body: { email, password: "BoardCall123!", gender: "female", acceptedTerms: true } });
  const named = await request(app, "/api/profile/username", { method: "PUT", cookie: signup.cookie, body: { username } });
  return { cookie: signup.cookie, user: named.payload.user };
}

test("public profiles are shareable, privacy-filtered, and relationship-aware", async t => {
  const dataDir = await mkdtemp(join(tmpdir(), "boardcall-public-profile-"));
  const server = await createBoardCallServer({ dataDir, environment: { NODE_ENV: "test" } });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const app = { baseURL: `http://127.0.0.1:${server.address().port}` };
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(dataDir, { recursive: true, force: true });
  });

  const alex = await player(app, "alex.public@boardcall.test", "PublicAlex");
  const bela = await player(app, "bela.public@boardcall.test", "PublicBela");

  const direct = await request(app, "/u/PublicAlex", { accept: "text/html" });
  assert.equal(direct.response.status, 200);
  assert.match(await direct.response.text(), /BoardCall/);
  const alias = await request(app, "/profile/PublicAlex", { accept: "text/html" });
  assert.equal(alias.response.status, 200);

  const guest = await request(app, "/api/public-profiles/PublicAlex");
  assert.equal(guest.response.status, 200);
  assert.equal(guest.payload.profile.relationship.status, "guest");
  assert.equal(guest.payload.profile.username, "publicalex");
  const guestJSON = JSON.stringify(guest.payload.profile);
  assert.doesNotMatch(guestJSON, /alex\.public@|password|session|preferences|notifications|blockedUsers/i);
  assert.equal(Object.hasOwn(guest.payload.profile, "id"), false);

  const self = await request(app, "/api/public-profiles/PublicAlex", { cookie: alex.cookie });
  assert.equal(self.payload.profile.relationship.status, "self");

  const stranger = await request(app, "/api/public-profiles/PublicAlex", { cookie: bela.cookie });
  assert.equal(stranger.payload.profile.relationship.status, "none");

  await request(app, "/api/friends", { method: "POST", cookie: bela.cookie, body: { username: "PublicAlex" } });
  const pending = await request(app, "/api/public-profiles/PublicAlex", { cookie: bela.cookie });
  assert.equal(pending.payload.profile.relationship.status, "outgoing-request");
  const alexSocial = await request(app, "/api/social", { cookie: alex.cookie });
  const requestId = alexSocial.payload.incomingRequests[0].id;
  const incoming = await request(app, "/api/public-profiles/PublicBela", { cookie: alex.cookie });
  assert.equal(incoming.payload.profile.relationship.status, "incoming-request");
  assert.equal(incoming.payload.profile.relationship.requestId, requestId);

  await request(app, `/api/friend-requests/${requestId}/accept`, { method: "POST", cookie: alex.cookie, body: {} });
  const friends = await request(app, "/api/public-profiles/PublicAlex", { cookie: bela.cookie });
  assert.equal(friends.payload.profile.relationship.status, "friends");

  await request(app, "/api/users/by-username/PublicAlex/block", { method: "POST", cookie: bela.cookie, body: {} });
  const blockerView = await request(app, "/api/public-profiles/PublicAlex", { cookie: bela.cookie });
  assert.equal(blockerView.payload.profile.relationship.status, "blocked");
  const blockedView = await request(app, "/api/public-profiles/PublicBela", { cookie: alex.cookie });
  assert.equal(blockedView.payload.profile.relationship.status, "unavailable");
  assert.equal(blockedView.payload.profile.limited, true);
  assert.equal(Object.hasOwn(blockedView.payload.profile, "rating"), false);

  const missing = await request(app, "/api/public-profiles/no_such_boardcall_player");
  assert.equal(missing.response.status, 404);
  assert.equal(missing.payload.error, "Player not found.");
});
