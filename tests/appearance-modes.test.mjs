import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import vm from "node:vm";
import { AccountStore, createEmptyDatabase } from "../account-service.mjs";

const [themeInit, app, styles, translations] = await Promise.all([
  readFile(new URL("../theme-init.js", import.meta.url), "utf8"),
  readFile(new URL("../app.js", import.meta.url), "utf8"),
  readFile(new URL("../styles.css", import.meta.url), "utf8"),
  readFile(new URL("../i18n.js", import.meta.url), "utf8")
]);

function runStartup(savedTheme) {
  const storage = new Map();
  if (savedTheme !== undefined) storage.set("boardcall:theme", savedTheme);
  const documentElement = { dataset: {}, style: {} };
  const favicon = { href: "", setAttribute(name, value) { this[name] = value; } };
  const context = {
    localStorage: {
      getItem(key) { return storage.has(key) ? storage.get(key) : null; },
      setItem(key, value) { storage.set(key, value); }
    },
    document: {
      documentElement,
      querySelector(selector) { return selector === "#app-favicon" ? favicon : null; }
    }
  };
  vm.runInNewContext(themeInit, context);
  return { storage, documentElement, favicon };
}

test("startup restores valid appearances and migrates every legacy or missing value to Midnight", () => {
  const cases = [
    ["light", "light"],
    ["midnight", "midnight"],
    ["system", "midnight"],
    ["dark", "midnight"],
    ["invalid", "midnight"],
    [undefined, "midnight"]
  ];
  for (const [saved, expected] of cases) {
    const result = runStartup(saved);
    assert.equal(result.documentElement.dataset.theme, expected, `resolved ${String(saved)}`);
    assert.equal(result.documentElement.dataset.themeMode, expected, `mode ${String(saved)}`);
    assert.equal(result.storage.get("boardcall:theme"), expected, `persisted ${String(saved)}`);
    assert.equal(result.documentElement.style.colorScheme, expected === "light" ? "light" : "dark");
  }

  const restored = runStartup(runStartup("light").storage.get("boardcall:theme"));
  assert.equal(restored.documentElement.dataset.theme, "light", "saved Light survives reload");
});

test("settings expose only Light and Midnight and the header toggle stays synchronized", () => {
  const appearance = app.slice(
    app.indexOf('if (state.settingsTab === "Appearance")'),
    app.indexOf('if (state.settingsTab === "Language")')
  );
  const themeSelect = appearance.slice(appearance.indexOf('<select id="theme-setting"'), appearance.indexOf("</select>") + 9);
  const optionValues = [...themeSelect.matchAll(/<option value="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(optionValues, ["light", "midnight"]);
  assert.match(appearance, /t\("theme\.light"\)\} · \$\{t\("theme\.midnight"\)\}/);
  assert.doesNotMatch(appearance, /theme\.system|theme\.dark|value="system"|value="dark"/);

  const controls = app.slice(app.indexOf("function applyThemePreference"), app.indexOf("function applyLanguagePreference"));
  assert.match(controls, /inputMode === "light" \? "light" : "midnight"/);
  assert.match(controls, /localStorage\.setItem\("boardcall:theme", mode\)/);
  assert.match(controls, /Switch to Light appearance/);
  assert.match(controls, /Switch to Midnight appearance/);
  assert.match(controls, /themeSetting\.value = theme/);

  const toggle = app.slice(app.indexOf('if (action === "toggle-theme")'), app.indexOf('if (action === "set-board-theme")'));
  assert.match(toggle, /resolvedTheme\(\) === "midnight" \? "light" : "midnight"/);
  assert.match(toggle, /state\.user\.preferences\.theme = next/);
  assert.match(toggle, /applyThemePreference\(next\)/);
  assert.match(toggle, /syncThemeToggleControls\(\)/);
  assert.match(toggle, /body: \{ theme: next \}/);
});

test("removed appearances have no active selectors, translations, validation, or system-color fallback", () => {
  assert.match(app, /new Set\(\["light", "midnight"\]\)/);
  assert.doesNotMatch(app, /theme\.system|theme\.dark|themeMedia/);
  assert.doesNotMatch(themeInit, /matchMedia|prefers-color-scheme|themeVariant/);
  assert.doesNotMatch(styles, /data-theme="dark"|data-theme-variant/);
  assert.match(styles, /data-theme="midnight"/);
  assert.doesNotMatch(translations, /"theme\.system"|"theme\.dark"/);
});

test("file-backed accounts persistently migrate old and invalid preferences to Midnight", async t => {
  const dataDir = await mkdtemp(join(tmpdir(), "boardcall-appearance-migration-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const database = createEmptyDatabase();
  database.users = ["system", "dark", "invalid", undefined, "light", "midnight"].map((theme, index) => ({
    id: `user-${index}`,
    email: `appearance-${index}@boardcall.test`,
    username: `appearance${index}`,
    preferences: theme === undefined ? {} : { theme }
  }));
  await writeFile(join(dataDir, "boardcall-accounts.json"), JSON.stringify(database));

  const store = await new AccountStore(dataDir).initialize();
  assert.deepEqual(store.data.users.map(user => user.preferences.theme), [
    "midnight", "midnight", "midnight", "midnight", "light", "midnight"
  ]);
  const persisted = JSON.parse(await readFile(join(dataDir, "boardcall-accounts.json"), "utf8"));
  assert.deepEqual(persisted.users.map(user => user.preferences.theme), [
    "midnight", "midnight", "midnight", "midnight", "light", "midnight"
  ]);
});
