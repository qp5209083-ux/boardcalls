import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createBoardCallServer } from "../server.mjs";

const root = new URL("../", import.meta.url);
const [appSource, indexSource, stylesSource, serverSource, bootSource] = await Promise.all([
  readFile(new URL("app.js", root), "utf8"),
  readFile(new URL("index.html", root), "utf8"),
  readFile(new URL("styles.css", root), "utf8"),
  readFile(new URL("server.mjs", root), "utf8"),
  readFile(new URL("boot.js", root), "utf8")
]);

test("every BoardCalls password entry uses an accessible visibility control", () => {
  for (const id of [
    "signup-password",
    "login-password",
    "reset-password",
    "password-change-current",
    "password-change-value"
  ]) {
    assert.match(appSource, new RegExp(`passwordInput\\(\\{ id: ["']${id}["']`));
  }
  assert.match(appSource, /data-action="toggle-password"/);
  assert.match(appSource, /t\("auth\.showPassword", "Show password"\)/);
  assert.match(appSource, /reveal \? t\("auth\.hidePassword", "Hide password"\) : t\("auth\.showPassword", "Show password"\)/);
  assert.match(appSource, /input\.type = reveal \? "text" : "password"/);
  assert.match(appSource, /input\.focus\(\{ preventScroll: true \}\)/);
  assert.match(stylesSource, /\.password-wrap input \{ padding-right: 56px; \}/);
  assert.match(stylesSource, /\.password-toggle \{/);
  assert.match(stylesSource, /width: 44px; height: 44px/);
});

test("the HTML response contains an immediate branded shell and retry fallback", () => {
  assert.match(indexSource, /class="boot-shell"/);
  assert.match(indexSource, /Loading BoardCalls/);
  assert.match(indexSource, /src="\/boot\.js"/);
  assert.match(bootSource, /BoardCalls is taking longer than expected to load\./);
  assert.match(indexSource, /id="boot-retry"/);
  assert.match(appSource, /state\.view = "loadError"/);
  assert.match(appSource, /data-action="retry-app"/);
});

test("initial rendering waits only for the session and defers optional account data", () => {
  assert.match(appSource, /apiRequest\("\/api\/auth\/session", \{ timeoutMs: 10_000 \}\)/);
  assert.match(serverSource, /config: \{ privacyContactEmail, countries, googleClientId/);
  assert.match(appSource, /render\(\);\s*void refreshOnlineCount\(\);\s*console\.info\("BoardCalls performance\.", \{ event: "first-render"/);
  assert.match(appSource, /void refreshAccountData\(\)/);
  assert.match(serverSource, /event: "session\.performance"/);
  assert.match(serverSource, /event: "server\.startup"/);
});

test("session bootstrap phase prevents welcome screen flash", () => {
  assert.match(appSource, /bootstrapPhase:\s*"idle"/);
  assert.match(appSource, /state\.bootstrapPhase\s*=\s*"booting"/);
  assert.match(appSource, /state\.bootstrapPhase\s*=\s*"restoringSession"/);
  assert.match(appSource, /state\.bootstrapPhase\s*=\s*"authenticated"/);
  assert.match(appSource, /state\.bootstrapPhase\s*=\s*"unauthenticated"/);
  assert.match(appSource, /const bootstrapToken = Symbol\("bootstrap"\)/);
  assert.match(appSource, /state\.bootstrapToken !== bootstrapToken/);
});

test("no render before session check for non-public routes", () => {
  // public-view path calls render then returns early
  assert.match(appSource, /if \(initialPublicView\) \{\s*state\.view = initialPublicView;\s*render\(\);/);
  // In the session-API try block (before catch), no render occurs
  const sessionTry = appSource.match(/try \{\s*result = await apiRequest\("\/api\/auth\/session"[\s\S]*?\} catch/);
  assert.ok(sessionTry, "should find session API try block");
  assert.doesNotMatch(sessionTry[0], /\brender\(\)/, "no render in session try block");
});

test("boot shell is present in HTML and RSSession persistence helpers exist", () => {
  assert.match(indexSource, /Loading BoardCalls/);
  assert.match(appSource, /SAVED_ROUTE_KEY\s*=\s*"boardcall:saved-route"/);
  assert.match(appSource, /SAVED_BOT_GAME_KEY\s*=\s*"boardcall:saved-bot-game"/);
  assert.match(appSource, /SAVED_MATCH_ID_KEY\s*=\s*"boardcall:saved-match-id"/);
  assert.match(appSource, /function saveCurrentRoute/);
  assert.match(appSource, /function readSavedRoute/);
  assert.match(appSource, /function clearSavedRoute/);
  assert.match(appSource, /function saveBotGameState/);
  assert.match(appSource, /function readSavedBotGame/);
  assert.match(appSource, /function clearSavedBotGame/);
  assert.match(appSource, /function saveOnlineMatchId/);
  assert.match(appSource, /function readSavedMatchId/);
  assert.match(appSource, /function clearSavedMatchId/);
});

test("bot game state is saved after player and bot moves", () => {
  assert.match(appSource, /checkGameComplete\(\);\s*saveBotGameState\(\);\s*if \(state\.game\.status/);
  assert.match(appSource, /checkGameComplete\(\);\s*saveBotGameState\(\);\s*if \(state\.game\.status === "active"\) void playPracticeBotMove\(\);/);
});

test("online match ID is saved when opening matched game", () => {
  assert.match(appSource, /applyMatchSnapshot\(match, \{ open: true, \.\.\.options \}\);\s*saveOnlineMatchId\(\)/);
});

test("saved game state is cleared on explicit navigation, resign, logout, and game completion", () => {
  assert.match(appSource, /if \(state\.setup\.type === "practice"\) clearSavedBotGame\(\);/);
  assert.match(appSource, /clearSavedBotGame\(\);\s*clearSavedMatchId\(\);\s*if \(state\.setup\.type === "practice"\) void savePracticeGame/);
  assert.match(appSource, /clearSavedBotGame\(\);\s*clearSavedMatchId\(\);\s*clearSavedRoute\(\)/);
  assert.match(appSource, /clearSavedBotGame\(\);\s*clearSavedMatchId\(\);\s*clearSavedRoute\(\);/);
  assert.match(appSource, /clearSavedBotGame\(\);\s*render\(\);\s*checkGameComplete\(\);/);
});

test("legal review disclaimer CSS is removed", () => {
  assert.doesNotMatch(stylesSource, /legal-review-note/);
  assert.doesNotMatch(appSource, /prepared for production review/);
  assert.doesNotMatch(appSource, /These Terms were prepared/);
  assert.doesNotMatch(appSource, /This Privacy Policy was prepared/);
});

test("static assets revalidate with ETags while the health route stays lightweight", async t => {
  const dataDir = await mkdtemp(join(tmpdir(), "boardcall-startup-"));
  const server = await createBoardCallServer({ dataDir, environment: { NODE_ENV: "test" } });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(dataDir, { recursive: true, force: true });
  });

  const baseURL = `http://127.0.0.1:${server.address().port}`;
  const health = await fetch(`${baseURL}/api/health`);
  assert.equal(health.status, 200);
  assert.equal((await health.json()).status, "ok");

  const firstAsset = await fetch(`${baseURL}/app.js`);
  assert.equal(firstAsset.status, 200);
  const etag = firstAsset.headers.get("etag");
  assert.ok(etag);
  await firstAsset.arrayBuffer();

  const cachedAsset = await fetch(`${baseURL}/app.js`, { headers: { "If-None-Match": etag } });
  assert.equal(cachedAsset.status, 304);
  assert.equal((await cachedAsset.arrayBuffer()).byteLength, 0);
});
