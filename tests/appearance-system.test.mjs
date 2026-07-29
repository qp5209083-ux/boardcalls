import assert from "node:assert/strict";
import { readFile, readdir, stat } from "node:fs/promises";
import test from "node:test";
import { boardThemes, DEFAULT_BOARD_THEME, normalizeBoardTheme } from "../board-themes.js";
import { DEFAULT_PIECE_SET, PIECE_ROLES, pieceSets, normalizePieceSet, pieceAssetFor, pieceSetFor } from "../piece-sets.js";

const root = new URL("../", import.meta.url);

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
  assert.ok(boardThemes.some(theme => theme.id === "classic-green"), "classic green remains an optional board, not a brand token");
});

test("six distinct per-piece SVG sets are available with safe legacy fallback", async () => {
  assert.equal(DEFAULT_PIECE_SET, "classic-realistic");
  assert.deepEqual(pieceSets.map(set => set.id), ["classic-realistic", "minimal", "tournament", "luxury", "heritage", "futuristic"]);
  assert.deepEqual(pieceSets.map(set => set.name), [
    "BoardCalls Classic",
    "Modern Minimal",
    "Tournament Bold",
    "Scandinavian Line",
    "Ancient Heritage",
    "Geometric"
  ]);
  assert.deepEqual(PIECE_ROLES, ["pawn", "knight", "bishop", "rook", "queen", "king"]);
  assert.equal(PIECE_ROLES.length * 2, 12, "each six-role set renders white and black variants");
  assert.equal(normalizePieceSet("luxury"), "luxury");
  assert.equal(normalizePieceSet("heritage"), "heritage");
  assert.equal(normalizePieceSet("staunton"), "classic-realistic");
  assert.equal(normalizePieceSet("neo"), "futuristic");
  assert.equal(normalizePieceSet("invalid"), "classic-realistic");
  const roleSources = new Map(PIECE_ROLES.map(role => [role, []]));
  for (const set of pieceSets) {
    assert.equal(pieceSetFor(set), set, "render helpers must accept the shared metadata object directly");
    assert.deepEqual(Object.keys(set.pieces), PIECE_ROLES);
    for (const role of PIECE_ROLES) {
      assert.equal(set.pieces[role], `/assets/chesspieces/${set.id}/${role}.svg`);
      assert.equal(pieceAssetFor(set.id, role), set.pieces[role]);
      const asset = new URL(`..${set.pieces[role]}`, import.meta.url);
      const [source, details] = await Promise.all([readFile(asset, "utf8"), stat(asset)]);
      assert.ok(details.size > 150);
      assert.match(source, /viewBox="0 0 100 100"/);
      assert.doesNotMatch(source, /<text|<image|data:/i);
      assert.doesNotMatch(source, /<linearGradient|<radialGradient|<filter|<metadata/i);
      roleSources.get(role).push(source);
    }
  }
  for (const role of PIECE_ROLES) {
    const scandinavian = await readFile(new URL(`../assets/chesspieces/luxury/${role}.svg`, import.meta.url), "utf8");
    assert.match(scandinavian, /fill="none"/, `Scandinavian ${role} must retain its line-led identity`);
  }
  for (const sources of roleSources.values()) assert.equal(new Set(sources).size, 6);
  const rootAssets = await readdir(new URL("../assets/chesspieces/", import.meta.url), { withFileTypes: true });
  assert.equal(rootAssets.filter(entry => entry.isFile() && entry.name.endsWith(".svg")).length, 0);
  const notices = await readFile(new URL("../assets/chesspieces/README.md", import.meta.url), "utf8");
  assert.match(notices, /original BoardCalls project assets/i);
  assert.match(notices, /all 12 functional variants/i);
  assert.match(notices, /without a combined live sprite sheet/i);
});

test("startup applies saved or system theme, board, and pieces before app rendering", async () => {
  const [themeInit, index] = await Promise.all([
    readFile(new URL("../theme-init.js", import.meta.url), "utf8"),
    readFile(new URL("../index.html", import.meta.url), "utf8")
  ]);
  assert.ok(index.indexOf("/theme-init.js") < index.indexOf("/styles.css"));
  assert.match(themeInit, /localStorage\.getItem\("boardcall:theme"\)/);
  assert.match(themeInit, /prefers-color-scheme: dark/);
  assert.match(themeInit, /dataset\.themeMode = mode/);
  assert.match(themeInit, /dataset\.pieceSet = pieceSet/);
  assert.match(themeInit, /storedBoard === "boardcall-green"/);
  assert.match(themeInit, /"heritage"/);
});

test("quick theme, board, and piece switching avoid the full renderer and Chessground recreation", async () => {
  const app = await readFile(new URL("../app.js", import.meta.url), "utf8");
  const themeBlock = app.slice(app.indexOf('if (action === "toggle-theme")'), app.indexOf('if (action === "set-piece-set")'));
  const piecesBlock = app.slice(app.indexOf('if (action === "set-piece-set")'), app.indexOf('if (action === "set-board-theme")'));
  const boardBlock = app.slice(app.indexOf('if (action === "set-board-theme")'), app.indexOf('if (action === "toggle-password")'));
  for (const block of [themeBlock, piecesBlock, boardBlock]) {
    assert.doesNotMatch(block, /\brender\(\)/);
    assert.doesNotMatch(block, /destroyChessgrounds|syncChessgroundBoards/);
  }
  assert.doesNotMatch(piecesBlock, /premove|drag|clock|WebSocket|state\.game|gameState/i);
  assert.match(piecesBlock, /applyPieceSetPreference/);
  assert.match(app, /function applyPieceSetPreference[\s\S]*localStorage\.setItem\("boardcall:piece-set"/);
  assert.match(themeBlock, /applyThemePreference\(next\)/);
  assert.match(themeBlock, /body: \{ theme: next \}/);
  assert.match(piecesBlock, /applyPieceSetPreference\(next\)/);
  assert.match(piecesBlock, /body: \{ pieceSet: next \}/);
  assert.match(boardBlock, /applyBoardThemePreference\(next\)/);
  assert.match(app, /data-action="toggle-theme"[\s\S]*aria-label=/);
  assert.match(app, /aria-pressed="\$\{dark\}"/);
  assert.match(app, /querySelector\("#theme-setting"\)/);
  assert.match(app, /appearance-mode-badge/);
  assert.match(app, /function publicAppearanceControlsHTML/);
  assert.ok((app.match(/\$\{publicAppearanceControlsHTML\(\)\}/g) || []).length >= 8);
  assert.match(app, /public-header-actions[^`]*\$\{themeToggleHTML\(\)\}/);
});

test("settings preview and mobile selectors remain lightweight, accessible, and overflow-safe", async () => {
  const [app, styles] = await Promise.all([
    readFile(new URL("../app.js", import.meta.url), "utf8"),
    readFile(new URL("../styles.css", import.meta.url), "utf8")
  ]);
  assert.match(app, /function appearancePreviewHTML/);
  assert.match(app, /class="appearance-mini-board"/);
  assert.doesNotMatch(app.slice(app.indexOf("function appearancePreviewHTML"), app.indexOf("function settingsContent")), /boardcalls-chessground/);
  assert.match(app, /class="piece-set-gallery" role="radiogroup"/);
  assert.match(app, /data-action="set-piece-set"[\s\S]*role="radio"[\s\S]*aria-checked=/);
  assert.match(app, /\["king","w"\][\s\S]*\["pawn","w"\][\s\S]*\["king","b"\][\s\S]*\["pawn","b"\]/);
  assert.match(app, /\["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"\]/);
  assert.match(app, /PIECE_ROLES\.map\(role => \[\`--piece-\$\{role\}-image\`/);
  assert.match(app, /applyPieceSetAssets\(document\.documentElement, selected\)/);
  assert.match(styles, /mask-image:\s*var\(--piece-image\)/);
  assert.match(styles, /piece\.white[\s\S]*--piece-edge:var\(--piece-white-edge\)/);
  assert.match(styles, /piece\.black[\s\S]*--piece-edge:var\(--piece-black-edge\)/);
  assert.match(styles, /piece::before[\s\S]*transform: scale\(1\.055\)/);
  assert.match(styles, /\.public-appearance-controls \{ position: fixed/);
  assert.match(styles, /\.theme-logo-dark \{ visibility: hidden/);
  assert.match(styles, /data-theme="dark"\] \.theme-logo-dark \{ visibility: visible/);
  assert.match(styles, /@media \(max-width: 620px\)[\s\S]*\.piece-set-gallery \{ grid-template-columns: 1fr/);
  assert.match(styles, /\.settings-layout \{ grid-template-columns: 1fr/);
  assert.match(styles, /overflow-x: clip/);
  assert.match(styles, /@media \(forced-colors: active\)/);
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)/);
});

test("native Android receives the red brand palette while web-only piece preferences stay isolated", async () => {
  const [theme, settings, buildScript, manifest, ...launcherStats] = await Promise.all([
    readFile(new URL("../native-android/app/src/main/kotlin/com/boardcalls/app/BoardCallsTheme.kt", import.meta.url), "utf8"),
    readFile(new URL("../native-android/feature/settings/src/main/kotlin/com/boardcalls/feature/settings/SettingsScreen.kt", import.meta.url), "utf8"),
    readFile(new URL("../scripts/build-android-web.mjs", import.meta.url), "utf8"),
    readFile(new URL("../native-android/app/src/main/AndroidManifest.xml", import.meta.url), "utf8"),
    ...["mdpi", "hdpi", "xhdpi", "xxhdpi", "xxxhdpi"].map((density) =>
      stat(new URL(`../native-android/app/src/main/res/mipmap-${density}/ic_launcher.png`, import.meta.url))
    )
  ]);
  assert.match(theme, /primary = Color\(0xFF9B3537\)/);
  assert.match(theme, /primary = Color\(0xFFE38A86\)/);
  assert.doesNotMatch(settings, /pieceSet|piece set/i);
  assert.match(buildScript, /"piece-sets\.js"/);
  assert.match(buildScript, /cp\(resolve\(root, "assets"\)/);
  assert.match(manifest, /android:icon="@mipmap\/ic_launcher"/);
  assert.ok(launcherStats.every(({ size }) => size > 0));
});
