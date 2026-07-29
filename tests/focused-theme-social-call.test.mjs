import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import test from "node:test";
import { languageOptions, translate } from "../i18n.js";

test("the supplied red light and dark BoardCalls logos are optimized and theme-aware on every app shell", async () => {
  const [app, styles, index, themeInit, manifest, vectorIcon, light, dark, lightWeb, darkWeb, pwaIcon] = await Promise.all([
    readFile(new URL("../app.js", import.meta.url), "utf8"),
    readFile(new URL("../styles.css", import.meta.url), "utf8"),
    readFile(new URL("../index.html", import.meta.url), "utf8"),
    readFile(new URL("../theme-init.js", import.meta.url), "utf8"),
    readFile(new URL("../manifest.webmanifest", import.meta.url), "utf8"),
    readFile(new URL("../assets/boardcall-app-icon.svg", import.meta.url), "utf8"),
    stat(new URL("../assets/boardcalls-logo-light.jpg", import.meta.url)),
    stat(new URL("../assets/boardcalls-logo-dark.jpg", import.meta.url)),
    stat(new URL("../assets/boardcalls-logo-light-192.webp", import.meta.url)),
    stat(new URL("../assets/boardcalls-logo-dark-192.webp", import.meta.url)),
    stat(new URL("../assets/boardcalls-app-icon-512.png", import.meta.url))
  ]);
  assert.ok(light.size > 100_000);
  assert.ok(dark.size > 100_000);
  assert.ok(lightWeb.size < light.size / 10);
  assert.ok(darkWeb.size < dark.size / 10);
  assert.ok(pwaIcon.size > 50_000);
  for (const source of [app, index]) {
    assert.match(source, /boardcalls-logo-light-192\.webp/);
    assert.match(source, /boardcalls-logo-dark-192\.webp/);
  }
  assert.match(index, /manifest\.webmanifest/);
  assert.match(index, /id="app-favicon"/);
  assert.match(app, /querySelector\("#app-favicon"\)[\s\S]*boardcalls-logo-/);
  assert.match(themeInit, /querySelector\("#app-favicon"\)[\s\S]*boardcalls-logo-/);
  assert.match(manifest, /boardcalls-app-icon-192\.png/);
  assert.match(manifest, /boardcalls-app-icon-512\.png/);
  assert.match(vectorIcon, /#b95255/);
  assert.doesNotMatch(vectorIcon, /#00aa62|#078b5c/);
  assert.match(styles, /:root\[data-theme="midnight"\] \.theme-logo-light/);
  assert.match(styles, /:root\[data-theme="midnight"\] \.theme-logo-dark/);
  assert.doesNotMatch(themeInit, /prefers-color-scheme|matchMedia/);
  assert.doesNotMatch(app, /themeMedia\?\.addEventListener\?\.\("change"/);
  assert.doesNotMatch(app, /Board<i>Call<\/i>|BoardCallss/);
});

test("Friends has only Friends and Chat tabs while requests and challenges stay in Friends", async () => {
  const app = await readFile(new URL("../app.js", import.meta.url), "utf8");
  const friends = app.slice(app.indexOf("function friendsView()"), app.indexOf("const practiceBots"));
  assert.match(friends, /\[\["friends"[\s\S]*\["chats"/);
  assert.doesNotMatch(friends.slice(0, friends.indexOf('if \(state\.friendsTab === "friends"\)')), /\["requests"/);
  assert.ok(friends.indexOf("incomingChallenges") < friends.indexOf("friendCards"));
  assert.match(friends, /state\.friendRequests\.map/);
});

test("incoming challenges persist globally and all 20 locales contain the new social labels", async () => {
  const [app, styles] = await Promise.all([
    readFile(new URL("../app.js", import.meta.url), "utf8"),
    readFile(new URL("../styles.css", import.meta.url), "utf8")
  ]);
  assert.match(app, /function incomingChallengeAlertHTML/);
  assert.match(app, /role="alert" aria-live="assertive"/);
  assert.match(app, /data-response="accept"/);
  assert.match(app, /data-response="decline"/);
  assert.match(styles, /\.challenge-alert\s*\{[^}]*position:\s*fixed/);
  for (const { code } of languageOptions) {
    assert.notEqual(translate(code, "challenge.received", ""), "");
    assert.notEqual(translate(code, "challenge.view", ""), "");
    assert.notEqual(translate(code, "challenge.incoming", ""), "");
    assert.notEqual(translate(code, "friends.list", ""), "");
    assert.notEqual(translate(code, "friends.sent", ""), "");
    assert.notEqual(translate(code, "friends.waiting", ""), "");
  }
});

test("first Call Mode negotiation has one deterministic offerer and a recovery watchdog", async () => {
  const app = await readFile(new URL("../app.js", import.meta.url), "utf8");
  assert.match(app, /function localPeerCreatesOffer\(\)\s*\{\s*return state\.playerColor === "w"/);
  assert.match(app, /message\.type === "call-peer-ready"[\s\S]*message\.ready && localPeerCreatesOffer\(\)/);
  assert.match(app, /async function negotiateCall[\s\S]*if \(!localPeerCreatesOffer\(\)\) return/);
  assert.match(app, /function armCallConnectWatchdog/);
  assert.match(app, /initial-connect-timeout/);
  assert.match(app, /pendingCandidates\.push\(signal\.candidate\)/);
});

test("multi-premove selection uses the projected position and execution still revalidates the real position", async () => {
  const app = await readFile(new URL("../app.js", import.meta.url), "utf8");
  const projection = app.slice(app.indexOf("function projectedPremoveGame"), app.indexOf("function handleSquare"));
  const selection = app.slice(app.indexOf("function handleSquare"), app.indexOf("function clearPieceDrag"));
  const execution = app.slice(app.indexOf("async function attemptPremove"), app.indexOf("function choosePromotion"));
  assert.match(projection, /for \(const queued of state\.premoves\)/);
  assert.match(projection, /playMove\(projected, queued\)/);
  assert.match(selection, /const projected = projectedPremoveGame\(\)/);
  assert.match(selection, /speculativePremoveMovesFor\(projected, row, col\)/);
  assert.match(execution, /legalMovesFor\(state\.game/);
  assert.match(execution, /clearPremove\(\)/);
});
