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
  assert.match(appSource, /apiRequest\("\/api\/auth\/session", \{ timeoutMs: 12_000 \}\)/);
  assert.match(serverSource, /config: \{ privacyContactEmail, countries, googleClientId/);
  assert.match(appSource, /render\(\);\s*void refreshOnlineCount\(\);\s*console\.info\("BoardCalls performance\.", \{ event: "first-render"/);
  assert.match(appSource, /void refreshAccountData\(\)/);
  assert.match(serverSource, /event: "session\.performance"/);
  assert.match(serverSource, /event: "server\.startup"/);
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
