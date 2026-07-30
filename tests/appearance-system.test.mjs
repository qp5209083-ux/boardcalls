import assert from "node:assert/strict";
import { readFile, readdir, stat } from "node:fs/promises";
import test from "node:test";
import { boardThemes, DEFAULT_BOARD_THEME, normalizeBoardTheme } from "../board-themes.js";

const PIECE_ROLES = ["pawn", "knight", "bishop", "rook", "queen", "king"];

function channel(value) {
  const normalized = value / 255;
  return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
}

function luminance(hex) {
  const value = hex.replace("#", "");
  return 0.2126 * channel(Number.parseInt(value.slice(0, 2), 16))
    + 0.7152 * channel(Number.parseInt(value.slice(2, 4), 16))
    + 0.0722 * channel(Number.parseInt(value.slice(4, 6), 16));
}

function contrast(first, second) {
  const [lighter, darker] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

test("semantic red palette is complete, muted, and accessible for primary actions", async () => {
  const styles = await readFile(new URL("../styles.css", import.meta.url), "utf8");
  for (let shade = 50; shade <= 900; shade += shade === 50 ? 50 : 100) {
    assert.match(styles, new RegExp(`--accent-${shade}:`));
  }
  assert.match(styles, /--accent-primary:\s*var\(--accent-600\)/);
  assert.match(styles, /--accent-focus:\s*rgba\(164,\s*59,\s*59/);
  assert.match(styles, /--success:\s*#14805b/);
  assert.match(styles, /--online:\s*#18a86f/);
  assert.ok(contrast("#a43b3b", "#ffffff") >= 4.5);
});

test("BoardCalls Red is the default board and legacy green preferences migrate safely", () => {
  assert.equal(DEFAULT_BOARD_THEME, "boardcall-red");
  assert.equal(normalizeBoardTheme("boardcall-green"), "boardcall-red");
  assert.equal(normalizeBoardTheme("not-a-theme"), "boardcall-red");
  assert.equal(boardThemes.length, 6);
  assert.deepEqual(boardThemes[0], {
    id: "boardcall-red",
    name: "BoardCalls Red",
    light: "#f4ede9",
    dark: "#a54848",
    border: "#5f2528",
    whitePiece: "♙",
    blackPiece: "♟"
  });
  assert.ok(boardThemes.some(theme => theme.id === "classic-green"));
});

test("twelve color-specific vector traces supply every runtime piece", async () => {
  const rootEntries = await readdir(new URL("../assets/chesspieces/", import.meta.url), { withFileTypes: true });
  assert.deepEqual(rootEntries.filter(entry => entry.name.endsWith(".svg")), [], "legacy root-level pieces are removed");
  assert.deepEqual(rootEntries.filter(entry => entry.isDirectory()).map(entry => entry.name), ["boardcalls-default"]);
  const expectedAssets = ["white", "black"].flatMap(color => PIECE_ROLES.map(role => `${color}/${role}.svg`));
  for (const color of ["white", "black"]) {
    const entries = await readdir(new URL(`../assets/chesspieces/boardcalls-default/${color}/`, import.meta.url), { withFileTypes: true });
    assert.deepEqual(entries.filter(entry => entry.isFile()).map(entry => entry.name).sort(), PIECE_ROLES.map(role => `${role}.svg`).sort());
  }
  for (const filename of expectedAssets) {
    const asset = new URL(`../assets/chesspieces/boardcalls-default/${filename}`, import.meta.url);
    const [source, details] = await Promise.all([readFile(asset, "utf8"), stat(asset)]);
    assert.ok(details.size > 500, `${filename} should preserve independently traced paths and shading`);
    assert.match(source, /viewBox="0 0 100 100"/);
    assert.match(source, /<path/);
    assert.doesNotMatch(source, /<(?:circle|ellipse|rect|polygon|polyline|line|text|image|use|defs|clipPath|mask)\b|data:|href=/i);
    assert.doesNotMatch(source, /<linearGradient|<radialGradient|<filter|<metadata|<script/i);
  }
  await assert.rejects(stat(new URL("../piece-sets.js", import.meta.url)), { code: "ENOENT" });
  const [styles, notices] = await Promise.all([
    readFile(new URL("../styles.css", import.meta.url), "utf8"),
    readFile(new URL("../assets/chesspieces/README.md", import.meta.url), "utf8")
  ]);
  for (const color of ["white", "black"]) {
    for (const role of PIECE_ROLES) {
      assert.match(styles, new RegExp(`--piece-${color}-${role}-image:\\s*url\\("/assets/chesspieces/boardcalls-default/${color}/${role}\\.svg"\\)`));
    }
  }
  assert.match(notices, /12 color-specific SVG pieces/i);
  assert.match(notices, /contains only vector paths/i);
  assert.match(notices, /one permanent set/i);
  assert.match(notices, /pawns occupy 73%/i);
});

test("startup applies saved Light or Midnight and board before app rendering", async () => {
  const [themeInit, index] = await Promise.all([
    readFile(new URL("../theme-init.js", import.meta.url), "utf8"),
    readFile(new URL("../index.html", import.meta.url), "utf8")
  ]);
  assert.ok(index.indexOf("/theme-init.js") < index.indexOf("/styles.css"));
  assert.match(themeInit, /localStorage\.getItem\("boardcall:theme"\)/);
  assert.match(themeInit, /stored === "light" \? "light" : "midnight"/);
  assert.match(themeInit, /localStorage\.setItem\("boardcall:theme", mode\)/);
  assert.doesNotMatch(themeInit, /prefers-color-scheme|matchMedia/);
  assert.match(themeInit, /dataset\.themeMode = mode/);
  assert.match(themeInit, /dataset\.theme = mode/);
  assert.match(themeInit, /storedBoard === "boardcall-green"/);
  assert.doesNotMatch(themeInit, /piece.?set/i);
});

test("theme and board switching avoid the full renderer and Chessground recreation", async () => {
  const app = await readFile(new URL("../app.js", import.meta.url), "utf8");
  const themeBlock = app.slice(app.indexOf('if (action === "toggle-theme")'), app.indexOf('if (action === "set-board-theme")'));
  const boardBlock = app.slice(app.indexOf('if (action === "set-board-theme")'), app.indexOf('if (action === "toggle-password")'));
  for (const block of [themeBlock, boardBlock]) {
    assert.doesNotMatch(block, /\brender\(\)/);
    assert.doesNotMatch(block, /destroyChessgrounds|syncChessgroundBoards/);
  }
  assert.match(themeBlock, /applyThemePreference\(next\)/);
  assert.match(themeBlock, /body: \{ theme: next \}/);
  assert.match(boardBlock, /applyBoardThemePreference\(next\)/);
  assert.match(app, /data-action="toggle-theme"[\s\S]*aria-label=/);
  assert.match(app, /aria-pressed="\$\{midnight\}"/);
  assert.match(app, /Switch to Light appearance/);
  assert.match(app, /Switch to Midnight appearance/);
  assert.match(app, /function publicAppearanceControlsHTML/);
  assert.ok((app.match(/\$\{publicAppearanceControlsHTML\(\)\}/g) || []).length >= 8);
  assert.doesNotMatch(app, /piece.?set/i);
  assert.doesNotMatch(app, /boardcall:piece-set/);
});

test("settings keep board and mode previews without a Pieces selector", async () => {
  const [app, styles] = await Promise.all([
    readFile(new URL("../app.js", import.meta.url), "utf8"),
    readFile(new URL("../styles.css", import.meta.url), "utf8")
  ]);
  const appearance = app.slice(app.indexOf("function appearancePreviewHTML"), app.indexOf('if (state.settingsTab === "Language")'));
  assert.match(appearance, /class="appearance-mini-board"/);
  assert.match(app, /class="board-theme-gallery" role="radiogroup"/);
  assert.doesNotMatch(appearance, />Pieces</i);
  assert.doesNotMatch(appearance, /piece.?set/i);
  assert.doesNotMatch(styles, /\.piece-set-(?:setting|gallery|card|preview|check)/);
  assert.doesNotMatch(styles, /mask-image:\s*var\(--piece-image\)/);
  assert.match(styles, /piece\.white[\s\S]*--piece-image:var\(--piece-white-image\)/);
  assert.match(styles, /piece\.black[\s\S]*--piece-image:var\(--piece-black-image\)/);
  assert.match(styles, /\.chess-piece-icon\.pawn/);
  assert.match(styles, /\.public-appearance-controls \{ position: fixed/);
  assert.match(styles, /\.settings-layout \{ grid-template-columns: 1fr/);
  assert.match(styles, /overflow-x: clip/);
  assert.match(styles, /@media \(forced-colors: active\)/);
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)/);
});

test("native Android receives the red brand palette and packages the fixed assets", async () => {
  const [theme, settings, buildScript, manifest, ...launcherStats] = await Promise.all([
    readFile(new URL("../native-android/app/src/main/kotlin/com/boardcalls/app/BoardCallsTheme.kt", import.meta.url), "utf8"),
    readFile(new URL("../native-android/feature/settings/src/main/kotlin/com/boardcalls/feature/settings/SettingsScreen.kt", import.meta.url), "utf8"),
    readFile(new URL("../scripts/build-android-web.mjs", import.meta.url), "utf8"),
    readFile(new URL("../native-android/app/src/main/AndroidManifest.xml", import.meta.url), "utf8"),
    ...["mdpi", "hdpi", "xhdpi", "xxhdpi", "xxxhdpi"].map(density =>
      stat(new URL(`../native-android/app/src/main/res/mipmap-${density}/ic_launcher.png`, import.meta.url))
    )
  ]);
  assert.match(theme, /primary = Color\(0xFF9B3537\)/);
  assert.match(theme, /primary = Color\(0xFFE38A86\)/);
  assert.doesNotMatch(settings, /pieceSet|piece set/i);
  assert.doesNotMatch(buildScript, /piece-sets\.js/);
  assert.match(buildScript, /cp\(resolve\(root, "assets"\)/);
  assert.match(manifest, /android:icon="@mipmap\/ic_launcher"/);
  assert.ok(launcherStats.every(({ size }) => size > 0));
});
