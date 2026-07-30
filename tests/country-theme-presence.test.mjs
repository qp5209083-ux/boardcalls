import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { WebSocket } from "ws";
import { createBoardCallServer } from "../server.mjs";

async function startApp() {
  const dataDir = await mkdtemp(join(tmpdir(), "boardcall-country-presence-"));
  const server = await createBoardCallServer({ dataDir, environment: { NODE_ENV: "test" }, sendEmail: async () => {} });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  return {
    dataDir,
    server,
    baseURL: `http://127.0.0.1:${server.address().port}`,
    async close() {
      for (const socket of server.realtime.websocketServer.clients) socket.terminate();
      await new Promise(resolve => server.close(resolve));
      await rm(dataDir, { recursive: true, force: true });
    }
  };
}

async function request(app, path, { method = "GET", body, cookie } = {}) {
  const response = await fetch(`${app.baseURL}${path}`, {
    method,
    headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const payload = await response.json();
  return { response, payload, cookie: (response.headers.get("set-cookie") || "").split(";")[0] };
}

async function createPlayer(app, email, username) {
  const signup = await request(app, "/api/auth/signup", { method: "POST", body: { email, password: "country-theme-password", gender: "male" } });
  await request(app, "/api/profile/username", { method: "PUT", cookie: signup.cookie, body: { username } });
  return signup.cookie;
}

function openSocial(app, cookie) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(app.baseURL.replace("http", "ws") + "/api/social-realtime", { headers: { Cookie: cookie, Origin: app.baseURL } });
    const timeout = setTimeout(() => reject(new Error("social websocket timeout")), 3_000);
    socket.once("error", reject);
    socket.on("message", raw => {
      const message = JSON.parse(raw.toString());
      if (message.type !== "social-ready") return;
      clearTimeout(timeout);
      resolve(socket);
    });
  });
}

async function waitForCount(app, expected) {
  const deadline = Date.now() + 3_000;
  do {
    const result = await request(app, "/api/presence/count");
    if (result.payload.count === expected) {
      assert.deepEqual(Object.keys(result.payload), ["count"]);
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 25));
  } while (Date.now() < deadline);
  assert.fail(`online count did not reach ${expected}`);
}

test("country, gender, theme, board, language, and animation preferences are validated, persistent, and public-safe", async t => {
  const app = await startApp();
  t.after(() => app.close());
  const cookie = await createPlayer(app, "country@boardcall.test", "CountryPlayer");

  const initial = await request(app, "/api/auth/session", { cookie });
  assert.equal(initial.payload.user.rating, 400);
  assert.equal(initial.payload.user.countryCode, null);
  assert.equal(initial.payload.user.gender, "male");
  assert.equal(initial.payload.user.preferences.theme, "midnight");
  assert.equal(initial.payload.user.preferences.boardTheme, "boardcall-red");
  assert.equal(Object.hasOwn(initial.payload.user.preferences, "pieceSet"), false);
  assert.equal(initial.payload.user.preferences.language, "en");
  assert.equal(initial.payload.user.preferences.pieceAnimation, "fast");
  assert.ok(initial.payload.config.countries.some(country => country.code === "BE"));

  const country = await request(app, "/api/account/country", { method: "PATCH", cookie, body: { countryCode: "be" } });
  assert.equal(country.payload.user.countryCode, "BE");
  const invalid = await request(app, "/api/account/country", { method: "PATCH", cookie, body: { countryCode: "ZZ" } });
  assert.equal(invalid.response.status, 400);
  assert.equal(invalid.payload.code, "INVALID_COUNTRY");

  const invalidGender = await request(app, "/api/account/gender", { method: "PATCH", cookie, body: { gender: "other" } });
  assert.equal(invalidGender.response.status, 400);
  assert.equal(invalidGender.payload.code, "INVALID_GENDER");
  const gender = await request(app, "/api/account/gender", { method: "PATCH", cookie, body: { gender: "female" } });
  assert.equal(gender.payload.user.gender, "female");

  const themed = await request(app, "/api/account/preferences", { method: "PATCH", cookie, body: { theme: "midnight", boardTheme: "wood", pieceSet: "futuristic", language: "ar", pieceAnimation: "smooth" } });
  assert.equal(themed.payload.user.preferences.theme, "midnight");
  assert.equal(themed.payload.user.preferences.boardTheme, "wood");
  assert.equal(Object.hasOwn(themed.payload.user.preferences, "pieceSet"), false);
  assert.equal(themed.payload.user.preferences.language, "ar");
  assert.equal(themed.payload.user.preferences.pieceAnimation, "smooth");
  const invalidPreferences = await request(app, "/api/account/preferences", { method: "PATCH", cookie, body: { theme: "neon", boardTheme: "fake", language: "xx", pieceAnimation: "slow" } });
  assert.equal(invalidPreferences.response.status, 400);
  assert.equal(invalidPreferences.payload.code, "INVALID_THEME");
  for (const removedTheme of ["system", "dark"]) {
    const removedPreference = await request(app, "/api/account/preferences", { method: "PATCH", cookie, body: { theme: removedTheme } });
    assert.equal(removedPreference.response.status, 400);
    assert.equal(removedPreference.payload.code, "INVALID_THEME");
  }
  const invalidBoardTheme = await request(app, "/api/account/preferences", { method: "PATCH", cookie, body: { boardTheme: "fake" } });
  assert.equal(invalidBoardTheme.response.status, 400);
  assert.equal(invalidBoardTheme.payload.code, "INVALID_BOARD_THEME");
  const legacyPieceSet = await request(app, "/api/account/preferences", { method: "PATCH", cookie, body: { pieceSet: "fake" } });
  assert.equal(legacyPieceSet.response.status, 200);
  assert.equal(Object.hasOwn(legacyPieceSet.payload.user.preferences, "pieceSet"), false);
  const profile = await request(app, "/api/public-profiles/CountryPlayer", { cookie });
  assert.equal(profile.payload.profile.countryCode, "BE");
  assert.equal(Object.hasOwn(profile.payload.profile, "email"), false);
  assert.equal(Object.hasOwn(profile.payload.profile, "gender"), false);

  const stored = JSON.parse(await readFile(join(app.dataDir, "boardcall-accounts.json"), "utf8"));
  assert.equal(stored.users[0].countryCode, "BE");
  assert.equal(stored.users[0].gender, "female");
  assert.equal(stored.users[0].preferences.theme, "midnight");
  assert.equal(stored.users[0].preferences.boardTheme, "wood");
  assert.equal(Object.hasOwn(stored.users[0].preferences, "pieceSet"), false);
  assert.equal(stored.users[0].preferences.language, "ar");
  assert.equal(stored.users[0].preferences.pieceAnimation, "smooth");
  assert.doesNotMatch(JSON.stringify(stored.users[0]), /ipAddress|latitude|longitude|preciseLocation/i);

  const migration = await readFile(new URL("../migrations/005_player_country_and_starting_rating.sql", import.meta.url), "utf8");
  assert.match(migration, /ALTER COLUMN rating SET DEFAULT 400/);
  assert.doesNotMatch(migration, /UPDATE\s+boardcall_users[\s\S]*rating/i);
  const preferenceMigration = await readFile(new URL("../migrations/006_gender_and_player_preferences.sql", import.meta.url), "utf8");
  assert.match(preferenceMigration, /ADD COLUMN IF NOT EXISTS gender TEXT/);
  assert.match(preferenceMigration, /gender IN \('male', 'female'\)/);
  const boardThemeMigration = await readFile(new URL("../migrations/007_board_theme_preference.sql", import.meta.url), "utf8");
  assert.match(boardThemeMigration, /UPDATE boardcall_users/);
  assert.match(boardThemeMigration, /boardcall-green/);
  const appearanceMigration = await readFile(new URL("../migrations/010_red_appearance_and_piece_sets.sql", import.meta.url), "utf8");
  assert.match(appearanceMigration, /boardcall-red/);
  const piecePreferenceCleanup = await readFile(new URL("../migrations/012_remove_piece_set_preference.sql", import.meta.url), "utf8");
  assert.match(piecePreferenceCleanup, /preferences[\s\S]*-\s*'pieceSet'/);
  assert.match(piecePreferenceCleanup, /\?\s*'pieceSet'/);
  const lightMidnightMigration = await readFile(new URL("../migrations/013_light_midnight_appearance.sql", import.meta.url), "utf8");
  assert.match(lightMidnightMigration, /NOT IN \('light', 'midnight'\)/);
  assert.match(lightMidnightMigration, /'"midnight"'/);
});

test("public presence counts unique authenticated accounts across multiple sockets", async t => {
  const app = await startApp();
  t.after(() => app.close());
  const first = await createPlayer(app, "presence-one@boardcall.test", "PresenceOne");
  const second = await createPlayer(app, "presence-two@boardcall.test", "PresenceTwo");
  await waitForCount(app, 0);

  const firstTab = await openSocial(app, first);
  const duplicateTab = await openSocial(app, first);
  t.after(() => { firstTab.close(); duplicateTab.close(); });
  await waitForCount(app, 1);

  const secondTab = await openSocial(app, second);
  t.after(() => secondTab.close());
  await waitForCount(app, 2);

  firstTab.close();
  duplicateTab.close();
  await waitForCount(app, 1);
  secondTab.close();
  await waitForCount(app, 0);
});
