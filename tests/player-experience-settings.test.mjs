import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { directionForLocale, languageOptions, normalizeLocale, translate } from "../i18n.js";

test("BoardCall exposes exactly the requested 20 real locales with RTL and English fallback", () => {
  assert.deepEqual(languageOptions.map(option => option.code), [
    "en", "ar", "fr", "es", "de", "pt", "it", "nl", "tr", "ru",
    "zh-CN", "hi", "ur", "bn", "ja", "ko", "id", "fa", "pl", "vi"
  ]);
  assert.equal(directionForLocale("ar"), "rtl");
  assert.equal(directionForLocale("fa"), "rtl");
  assert.equal(directionForLocale("ur"), "rtl");
  assert.equal(directionForLocale("fr"), "ltr");
  assert.equal(normalizeLocale("zh-Hans-CN"), "zh-CN");
  assert.equal(translate("fr", "nav.friends"), "Amis");
  assert.equal(translate("ar", "call.deafen") === "Deafen", false);
  assert.equal(translate("vi", "missing.key", "English fallback"), "English fallback");
});

test("Deafen changes actual audio tracks while Leave Call remains secondary", async () => {
  const app = await readFile(new URL("../app.js", import.meta.url), "utf8");
  const deafen = app.slice(app.indexOf("function toggleDeafen"), app.indexOf("function liveLocalCameraTrack"));
  const controls = app.slice(app.indexOf("function callControlsHTML"), app.indexOf("function callHTML"));
  assert.match(controls, /data-action="toggle-deafen"/);
  assert.match(controls, /data-action="open-call-menu"/);
  assert.doesNotMatch(controls, /data-action="leave-call"/);
  assert.match(deafen, /state\.call\.micBeforeDeafen = Boolean\(track\.enabled\)/);
  assert.match(deafen, /track\.enabled = false/);
  assert.match(deafen, /track\.enabled = Boolean\(state\.call\.micBeforeDeafen\)/);
  assert.match(app, /remoteAudio\.muted = state\.call\.deafened/);
  assert.match(app, /state\.modal === "call-menu"[\s\S]*data-action="leave-call"/);
});

test("premoves append with a practical cap and no visible five-move limit", async () => {
  const [app, accounts] = await Promise.all([
    readFile(new URL("../app.js", import.meta.url), "utf8"),
    readFile(new URL("../account-service.mjs", import.meta.url), "utf8")
  ]);
  const queue = app.slice(app.indexOf("function queuePremove"), app.indexOf("const publicRoutes"));
  assert.match(app, /const PREMOVE_QUEUE_CAP = 100/);
  assert.match(queue, /state\.premoves = \[\.\.\.state\.premoves, makeQueuedPremove\(move\)\]/);
  assert.doesNotMatch(queue, /state\.premoves\.push/);
  assert.doesNotMatch(app, /queue up to 5 premoves|Maximum premove queue|maxPremoves/i);
  assert.doesNotMatch(accounts, /maxPremoves/);
  assert.match(app, /async function attemptPremove/);
  assert.match(app, /state\.premoves\.shift\(\)/);
});

test("Light and Midnight appearances plus three piece-animation modes include contrast and reduced-motion safeguards", async () => {
  const [app, styles, themeInit] = await Promise.all([
    readFile(new URL("../app.js", import.meta.url), "utf8"),
    readFile(new URL("../styles.css", import.meta.url), "utf8"),
    readFile(new URL("../theme-init.js", import.meta.url), "utf8")
  ]);
  assert.match(app, /new Set\(\["light", "midnight"\]\)/);
  assert.doesNotMatch(themeInit, /prefers-color-scheme|matchMedia|themeVariant/);
  assert.match(styles, /:root\[data-theme="midnight"\]/);
  assert.doesNotMatch(styles, /data-theme="dark"|data-theme-variant/);
  assert.match(styles, /--timer-bg:/);
  assert.match(styles, /--button-dark-bg:/);
  assert.match(styles, /\.clock\s*\{[^}]*background:\s*var\(--timer-bg\)/);
  assert.match(styles, /\.btn-dark\s*\{[^}]*background:\s*var\(--button-dark-bg\)[^}]*color:\s*var\(--button-dark-text\)/);
  assert.match(app, /new Set\(\["off", "fast", "smooth"\]\)/);
  assert.match(styles, /data-piece-animation="off"/);
  assert.match(styles, /data-piece-animation="fast"/);
  assert.match(styles, /data-piece-animation="smooth"/);
  assert.match(styles, /prefers-reduced-motion: reduce/);
  assert.match(styles, /html\[dir="rtl"\] \.chess-board[\s\S]*direction: ltr/);
});

test("six visual board themes apply globally and auth language switching is real", async () => {
  const [app, styles, themes, themeInit] = await Promise.all([
    readFile(new URL("../app.js", import.meta.url), "utf8"),
    readFile(new URL("../styles.css", import.meta.url), "utf8"),
    readFile(new URL("../board-themes.js", import.meta.url), "utf8"),
    readFile(new URL("../theme-init.js", import.meta.url), "utf8")
  ]);
  for (const id of ["boardcall-red", "classic-green", "wood", "blue", "midnight", "high-contrast"]) {
    assert.match(themes, new RegExp(`id: "${id}"`));
    assert.match(styles, new RegExp(`(?:data-board-theme|data-preview-theme)="${id}"`));
  }
  assert.match(app, /function boardThemeGalleryHTML/);
  assert.match(app, /data-preview-theme=/);
  assert.match(app, /data-action="set-board-theme"/);
  assert.match(app, /auth-language-setting/);
  assert.match(app, /\["language-setting", "auth-language-setting"\]/);
  assert.match(app, /localLanguageExplicit/);
  assert.match(themeInit, /boardcall:board-theme/);
  assert.match(themeInit, /storedBoard === "boardcall-green"/);
  assert.match(styles, /--board-light:/);
  assert.match(styles, /--board-dark:/);
  assert.match(styles, /html\[dir="rtl"\] \.chess-board/);
});

test("profile editing, unlimited practice, and challenge waiting use the focused localized flows", async () => {
  const [app, styles, accounts] = await Promise.all([
    readFile(new URL("../app.js", import.meta.url), "utf8"),
    readFile(new URL("../styles.css", import.meta.url), "utf8"),
    readFile(new URL("../account-service.mjs", import.meta.url), "utf8")
  ]);
  assert.equal(translate("en", "common.edit"), "Edit");
  assert.equal(translate("fr", "common.edit"), "Modifier");
  assert.equal(translate("ar", "common.edit"), "تعديل");
  assert.equal(translate("es", "challenge.cancel"), "Cancelar desafío");
  assert.equal(translate("de", "practice.unlimited"), "Unbegrenzte Zeit");
  assert.equal(translate("ar", "challenge.friend"), "تحدي صديق");
  assert.equal(translate("de", "challenge.send"), "Herausforderung senden");
  assert.equal(translate("fr", "challenge.waiting", "", { username: "Amina" }), "En attente de l’acceptation de Amina…");
  assert.match(app, /data-action="edit-profile"[^>]*>[\s\S]*?t\("common\.edit", "Edit"\)/);
  const practiceModal = app.slice(app.indexOf('state.modal === "practice-setup"'), app.indexOf('state.modal === "challenge"'));
  assert.doesNotMatch(practiceModal, /practiceTime|customMinutes|Time control|No timer|1 min|10 min/);
  assert.match(practiceModal, /practice-unlimited-note/);
  assert.match(app, /const noTimer = true;\s*const minutes = 60;/);
  assert.match(accounts, /minutes: null,\s*noTimer: true/);
  assert.match(styles, /\.practice-setup-backdrop[^}]*overflow-y:auto/);
  assert.match(styles, /\.practice-setup-modal \.modal-actions \{ grid-template-columns:1fr/);
  assert.match(app, /state\.modal === "challenge-waiting"/);
  assert.match(app, /activeChallengeMatchId/);
  assert.match(app, /async function enterChallengeMatch/);
  assert.match(app, /t\("challenge\.communication", "Communication"\)/);
  assert.match(app, /t\("challenge\.send", "Send Challenge"\)/);
});

test("private friend setup opens an available friend picker and sends the selected setup", async () => {
  const app = await readFile(new URL("../app.js", import.meta.url), "utf8");
  const setupView = app.slice(app.indexOf("function setupView()"), app.indexOf("function matchmakingOverlay()"));
  const privateInvite = app.slice(app.indexOf('state.modal === "private-invite"'), app.indexOf('state.modal === "admin-ban"'));
  const privateInviteAction = app.slice(app.indexOf('if (action === "open-private-invite")'), app.indexOf('if (action === "cancel-match")'));

  assert.doesNotMatch(setupView, /Private invites coming soon|setup\.privateComingSoon/);
  assert.match(setupView, /data-action="\$\{state\.setup\.type === "online" \? "start-match" : "open-private-invite"\}"/);
  assert.match(privateInvite, /data-action="send-private-invite"/);
  assert.match(privateInvite, /friend\.online && !friend\.inGame/);
  assert.match(privateInviteAction, /refreshFriends\(\{ rerender: false \}\)/);
  assert.match(privateInviteAction, /createFriendChallenge\(actionEl\.dataset\.friendId/);
  assert.match(privateInviteAction, /mode: state\.setup\.mode/);
  assert.match(privateInviteAction, /rated: false/);
  assert.match(privateInviteAction, /color: "random"/);
});
