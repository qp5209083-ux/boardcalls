import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const [appSource, stylesSource, themeSource] = await Promise.all([
  readFile(new URL("../app.js", import.meta.url), "utf8"),
  readFile(new URL("../styles.css", import.meta.url), "utf8"),
  readFile(new URL("../theme-init.js", import.meta.url), "utf8")
]);

test("mobile navigation exposes Settings and all account destinations through the More sheet", () => {
  assert.doesNotMatch(appSource, /navItems\.slice\(0,\s*5\)/);
  assert.match(appSource, /data-action="open-mobile-menu"/);
  assert.match(appSource, /\["settings", "settings", t\("nav\.settings"/);
  assert.match(appSource, /\["mobile-chat", "message", t\("nav\.chat"/);
  assert.match(appSource, /\["notifications", "bell", t\("nav\.notifications"/);
  assert.match(appSource, /\["admin", "shield", t\("shell\.moderation"/);
  assert.match(appSource, /class="btn btn-danger wide mobile-menu-logout" data-action="logout"/);
});

test("mobile header keeps the notification bell visible", () => {
  assert.match(appSource, /class="btn btn-light btn-icon notification-bell" data-action="notifications"/);
  assert.match(stylesSource, /\.top-actions \.btn:not\(\.notification-bell\):not\(\.theme-toggle\) \{ display: none; \}/);
  assert.match(appSource, /data-action="toggle-theme"/);
  assert.doesNotMatch(stylesSource, /\.top-actions \.btn \{ display: none; \}/);
});

test("Light and Midnight appearance is persistent and mobile-safe", () => {
  assert.match(appSource, /\["Account","user"\],\["Appearance","sparkles"\]/);
  assert.match(appSource, /id="theme-setting"/);
  assert.match(appSource, /body: \{ theme: next \}/);
  assert.match(appSource, /new Set\(\["light", "midnight"\]\)/);
  assert.match(stylesSource, /:root\[data-theme="midnight"\]/);
  assert.doesNotMatch(stylesSource, /data-theme="dark"|data-theme-variant/);
  assert.match(stylesSource, /leaves board squares and pieces untouched/);
  assert.match(themeSource, /localStorage\.getItem\("boardcall:theme"\)/);
  assert.doesNotMatch(themeSource, /prefers-color-scheme|matchMedia/);
});

test("mobile Friends and Settings controls remain safe-area aware and touch friendly", () => {
  assert.match(stylesSource, /\.mobile-nav \{[^}]*env\(safe-area-inset-bottom/);
  assert.match(stylesSource, /\.mobile-nav button \{[^}]*min-height: 48px/);
  assert.match(stylesSource, /\.friend-card \.actions \.btn \{[^}]*min-height: 44px/);
  assert.match(stylesSource, /\.settings-menu button \{[^}]*min-height: 44px/);
  assert.match(stylesSource, /\.direct-chat-compose input \{[^}]*font-size: 16px/);
});
