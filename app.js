import {
  capturedPieces,
  cloneBoard,
  createGame,
  files,
  fromAlgebraic,
  isInCheck,
  legalMovesFor,
  playCoordinateMove,
  playMove,
  premoveMovesFor,
  resignGame,
  speculativePremoveMovesFor,
  timeoutGame,
  toAlgebraic
} from "./chess-engine.js";
import {
  BOARD_DRAWING_COLOR,
  boardDrawingOverlayHTML,
  toggleBoardDrawing,
  ChessAnnotationController
} from "./board-drawing.js";
import { detectPreferredLocale, directionForLocale, languageOptions, normalizeLocale, translate } from "./i18n.js";
import { boardThemes, DEFAULT_BOARD_THEME, normalizeBoardTheme } from "./board-themes.js";
import { boardToFen, destroyChessgrounds, keyToSquare, squareToKey, syncChessground } from "./assets/chessground/boardcalls-adapter.js";
import {
  BLOCKED_USERNAME_FRAGMENTS,
  USERNAME_ALLOWED_PATTERN,
  USERNAME_MAX_LENGTH,
  normalizeUsernameInput,
  validateUsernameLookup
} from "./username-policy.js";

const app = document.querySelector("#app");
const toastRegion = document.querySelector("#toast-region");
const applicationStartedAt = Date.now();
let premoveSequence = 0;
let friendRequestSubmitting = false;
const nativeConfig = window.__BOARDCALL_NATIVE_CONFIG__ || {};
const apiOrigin = typeof nativeConfig.apiOrigin === "string" ? nativeConfig.apiOrigin.replace(/\/$/, "") : "";
const publicOrigin = typeof nativeConfig.publicOrigin === "string" ? nativeConfig.publicOrigin.replace(/\/$/, "") : window.location.origin;
function getApiBaseUrl() { if (apiOrigin) return apiOrigin; if (nativeConfig.isNative) return "https://boardcalls.com"; return ""; }
const STARTING_RATING = 400;
const THEME_MODES = new Set(["light", "midnight"]);
const PIECE_ANIMATIONS = new Set(["off", "fast", "smooth"]);
const PIECE_ROLE_NAMES = Object.freeze({ p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" });
const PREMOVE_QUEUE_CAP = 100;
const initialThemeMode = THEME_MODES.has(document.documentElement.dataset.themeMode) ? document.documentElement.dataset.themeMode : "midnight";
const initialBoardTheme = (() => {
  try { return normalizeBoardTheme(localStorage.getItem("boardcall:board-theme")); } catch { return DEFAULT_BOARD_THEME; }
})();
let localLanguageExplicit = (() => {
  try { return localStorage.getItem("boardcall:language") !== null; } catch { return false; }
})();
const initialLanguage = (() => {
  try { return normalizeLocale(localStorage.getItem("boardcall:language") || detectPreferredLocale()); } catch { return detectPreferredLocale(); }
})();
const initialSoundEnabled = (() => {
  try { return localStorage.getItem("boardcall:sounds") !== "off"; } catch { return true; }
})();

const state = {
  view: "welcome",
  user: { id: null, username: "Player", email: "", avatar: null, countryCode: null, gender: null, rating: STARTING_RATING, wins: 0, losses: 0, role: "user", accountStatus: "active", suspension: null, createdAt: null, preferences: { premove: true, theme: initialThemeMode, boardTheme: initialBoardTheme, language: initialLanguage, pieceAnimation: "fast" } },
  setup: { type: "online", mode: "chat", minutes: 5, custom: 15 },
  game: null,
  playerColor: "w",
  boardOrientation: "w",
  selected: null,
  legal: [],
  promotion: null,
  premoves: [],
  premoveSelection: null,
  premoveLegal: [],
  boardDrawings: [],
  moveSubmitting: false,
  gameId: null,
  opponent: null,
  matchRevision: -1,
  matchSnapshotRevision: -1,
  matchRatingStart: null,
  ratingResult: null,
  matchPollTimer: null,
  matchPollInFlight: false,
  drawOfferPending: false,
  incomingDrawOffer: false,
  gamePanel: "moves",
  messages: [
    { mine: false, text: "Good luck — have fun!", time: "Now" }
  ],
  call: {
    mic: false,
    deafened: false,
    micBeforeDeafen: false,
    camera: false,
    cameraStatus: "off",
    remoteCamera: false,
    remoteCameraSignaled: false,
    peerPresent: false,
    status: "idle",
    error: "",
    needsPlayback: false,
    needsVideoPlayback: false,
    endedByUser: false,
    turnAvailable: false
  },
  realtime: { status: "offline", latency: null },
  networkOnline: window.__BOARDCALL_NATIVE_NETWORK__?.connected ?? navigator.onLine,
  offlineOnly: false,
  clockSync: null,
  reviewIndex: 0,
  reviewTrial: null,
  reviewAnalysis: null,
  reviewProgress: 0,
  reviewStatus: "idle",
  reviewWorker: null,
  reviewMode: "played",
  modal: null,
  modalData: null,
  rematchRequest: null,
  resultVisible: false,
  challengeTransitionId: null,
  matchmaking: false,
  matchmakingStep: 0,
  practice: {
    bot: null, setup: { time: "none", custom: 15, color: "random", showLegal: true, allowUndo: true, coachHints: false },
    thinking: false, savedId: null, noTimer: true, localOnly: false
  },
  settingsTab: "Account",
  usernameDraft: "",
  authError: "",
  authInfo: "",
  authBusy: false,
  passwordResetEmail: "",
  passwordResetStep: "code",
  passwordResetProof: "",
  passwordResetCooldownUntil: 0,
  passwordChangeStep: "current",
  passwordChangeProof: "",
  passwordChangeCooldownUntil: 0,
  privacyContactEmail: "privacy@boardcalls.com",
  countries: [],
  googleClientId: null,
  onlinePlayers: null,
  friends: [],
  friendsOnline: 0,
  friendRequests: [],
  outgoingRequests: [],
  blockedUsers: [],
  notifications: [],
  unreadNotifications: 0,
  challenges: [],
  activeChallengeMatchId: null,
  friendsTab: "friends",
  conversations: [],
  chatUnread: 0,
  activeConversation: null,
  directMessages: [],
  directChatStatus: "idle",
  admin: { users: [], reports: [], history: [], query: "", status: "idle" },
  publicProfile: null,
  publicProfileStatus: "idle",
  publicProfileError: "",
  recentGames: [],
  practiceHistory: [],
  historySyncedGameId: null,
  soundsEnabled: initialSoundEnabled,
  audioContext: null,
  endSoundForGame: null
};

let recoveryCooldownTimer = null;
const SESSION_TOKEN_KEY = "boardcall:native-session-token";

function persistSessionToken(token) {
  if (!nativeConfig.isNative || !token) return;
  try { localStorage.setItem(SESSION_TOKEN_KEY, token); } catch {}
}
function readSessionToken() {
  if (!nativeConfig.isNative) return "";
  try { return localStorage.getItem(SESSION_TOKEN_KEY) || ""; } catch { return ""; }
}
function clearSessionToken() {
  try { localStorage.removeItem(SESSION_TOKEN_KEY); } catch {}
}

const realtimeRuntime = {
  socket: null,
  matchId: null,
  generation: 0,
  reconnectTimer: null,
  heartbeatTimer: null,
  reconnectAttempts: 0,
  lastPongAt: 0,
  pending: new Map()
};

const socialRuntime = { socket: null, reconnectTimer: null, generation: 0, heartbeatTimer: null };
let onlineCountTimer = null;
const practiceRuntime = { worker: null, engine: null, modulePromise: null, requestId: 0, pending: null };

const callRuntime = {
  peer: null,
  localStream: null,
  remoteStream: null,
  videoSender: null,
  rtcConfig: null,
  pendingCandidates: [],
  makingOffer: false,
  ignoreOffer: false,
  isSettingRemoteAnswerPending: false,
  negotiationRequested: false,
  restartAttempts: 0,
  reconnectTimer: null,
  connectWatchdog: null,
  playbackAttempt: null,
  videoPlaybackAttempt: null,
  starting: null,
  cameraStarting: null,
  cameraDesired: false,
  cameraGeneration: 0,
  cameraMuteTimer: null,
  diagnostics: []
};

const dragRuntime = {
  pointerId: null,
  from: null,
  startX: 0,
  startY: 0,
  sourcePiece: null,
  ghost: null,
  moved: false,
  frame: 0,
  x: 0,
  y: 0,
  suppressClickUntil: 0
};

const boardAnnotation = new ChessAnnotationController();

const iconPaths = {
  home: '<path d="m3 11 9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M9 20v-6h6v6"/>',
  play: '<path d="m8 5 11 7-11 7z"/>',
  swords: '<path d="m14.5 17.5-12-12V2h3.5l12 12"/><path d="m13 19 6-6"/><path d="m17 21 4-4"/><path d="m14 5 3-3h4v4l-3 3"/><path d="m5 14-3 3 4 4 3-3"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-2.83 2.83-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1.03 1.56V21h-4v-.08A1.7 1.7 0 0 0 8.94 19.4a1.7 1.7 0 0 0-1.88.34l-.06.06-2.83-2.83.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.6-1H3v-4h.08A1.7 1.7 0 0 0 4.6 8.94a1.7 1.7 0 0 0-.34-1.88L4.2 7l2.83-2.83.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.6V3h4v.08A1.7 1.7 0 0 0 15.06 4.6a1.7 1.7 0 0 0 1.88-.34L17 4.2 19.83 7l-.06.06A1.7 1.7 0 0 0 19.4 9c.14.61.68 1 1.6 1h.08v4H21a1.7 1.7 0 0 0-1.6 1z"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  at: '<circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/>',
  arrow: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
  chevronLeft: '<path d="m15 18-6-6 6-6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  message: '<path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z"/>',
  phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.13 1 .37 1.96.7 2.88a2 2 0 0 1-.45 2.1L8.1 9.9a16 16 0 0 0 6 6l1.22-1.22a2 2 0 0 1 2.1-.45c.92.33 1.88.57 2.88.7A2 2 0 0 1 22 16.9z"/>',
  video: '<path d="m16 13 5 3V8l-5 3z"/><rect x="3" y="6" width="13" height="12" rx="2"/>',
  videoOff: '<path d="m2 2 20 20"/><path d="M10.7 6H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h11V11.3"/><path d="m16 13 5 3V8l-3.2 1.9"/>',
  mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v5M8 22h8"/>',
  micOff: '<path d="m2 2 20 20M9 9v2a3 3 0 0 0 5.1 2.1M15 9V5a3 3 0 0 0-5.6-1.5M5 10a7 7 0 0 0 11.7 5.2M19 10c0 1-.2 2-.6 2.8M12 19v3M8 22h8"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  wifiOff: '<path d="m2 2 20 20"/><path d="M8.5 8.5A9.8 9.8 0 0 1 12 8c3.4 0 6.4 1.7 8.2 4.2"/><path d="M5 9a13.7 13.7 0 0 1 1.8-1.4M2 5.8A17 17 0 0 1 4 4.6M9 16a4.2 4.2 0 0 1 6-.1M12 20h.01"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10"/><path d="m9 12 2 2 4-4"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.1.1l2-2a5 5 0 0 0-7.1-7.1l-1.1 1.1"/><path d="M14 11a5 5 0 0 0-7.1-.1l-2 2A5 5 0 0 0 12 20l1.1-1.1"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  flag: '<path d="M5 22V4M5 4h12l-2 4 2 4H5"/>',
  rotate: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  send: '<path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/>',
  barChart: '<path d="M3 3v18h18"/><path d="M7 16v-5M12 16V7M17 16v-8"/>',
  sparkles: '<path d="m12 3-1.2 3.8L7 8l3.8 1.2L12 13l1.2-3.8L17 8l-3.8-1.2z"/><path d="m19 15-.7 2.3L16 18l2.3.7L19 21l.7-2.3L22 18l-2.3-.7zM5 2l.5 1.5L7 4l-1.5.5L5 6l-.5-1.5L3 4l1.5-.5z"/>',
  trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H3v2a4 4 0 0 0 4 4M17 6h4v2a4 4 0 0 1-4 4"/>',
  heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8z"/>',
  star: '<path d="m12 2 3 6 7 .9-5 4.9 1.3 7-6.3-3.3-6.3 3.3 1.3-7-5-4.9L9 8z"/>',
  volume: '<path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a9 9 0 0 1 0 14"/>',
  headphones: '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><path d="M4 14h3v7H5a2 2 0 0 1-2-2v-3a2 2 0 0 1 1-2zM20 14h-3v7h2a2 2 0 0 0 2-2v-3a2 2 0 0 0-1-2z"/>',
  headphonesOff: '<path d="m2 2 20 20M4.8 8.8A8 8 0 0 1 20 12v2M4 14h3v7H5a2 2 0 0 1-2-2v-3a2 2 0 0 1 1-2zM17 17v4h2a2 2 0 0 0 2-2v-3"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="m3 3 18 18"/><path d="M10.6 5.2A11.4 11.4 0 0 1 12 5c6.5 0 10 7 10 7a16.8 16.8 0 0 1-2.1 3.1M6.6 6.6C3.7 8.5 2 12 2 12s3.5 7 10 7a10.8 10.8 0 0 0 4.2-.8"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  logOut: '<path d="M10 17l5-5-5-5M15 12H3"/><path d="M15 3h5a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1h-5"/>',
  edit: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  skipBack: '<path d="M19 20 9 12l10-8v16zM5 19V5"/>',
  skipForward: '<path d="m5 4 10 8-10 8zM19 5v14"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.65 17.65l1.42 1.42M2 12h2M20 12h2M4.93 19.07l1.42-1.42M17.65 6.35l1.42-1.42"/>',
  moon: '<path d="M21 12.8A8.7 8.7 0 1 1 11.2 3 6.8 6.8 0 0 0 21 12.8z"/>'
};

function icon(name, size = 20) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name] || iconPaths.star}</svg>`;
}

function passwordInput({ id, name = "password", autocomplete, placeholder = "", minlength = null }) {
  return `<div class="input-wrap password-wrap"><span class="field-icon">${icon("lock",18)}</span><input id="${id}" name="${name}" type="password" autocomplete="${autocomplete}"${placeholder ? ` placeholder="${placeholder}"` : ""}${minlength ? ` minlength="${minlength}"` : ""} required><button class="password-toggle" type="button" data-action="toggle-password" data-password-target="${id}" aria-label="${t("auth.showPassword", "Show password")}" aria-pressed="false">${icon("eye",18)}</button></div>`;
}

function brandMark() {
  return `<span class="brand-mark theme-logo" aria-hidden="true"><img class="theme-logo-light" src="/assets/boardcalls-logo-light-192.webp" alt="" width="192" height="192"><img class="theme-logo-dark" src="/assets/boardcalls-logo-dark-192.webp" alt="" width="192" height="192"></span>`;
}

function brandLogo(_light = false, large = false) {
  return `<span class="brand ${large ? "large" : ""}">${brandMark()}<span class="brand-name">Board<i>Calls</i></span></span>`;
}

function miniBoard(className = "mini-board") {
  return `<div class="${className}" aria-hidden="true">${Array.from({ length: 64 }, (_, i) => `<span class="${(Math.floor(i / 8) + i) % 2 ? "dark" : ""}"></span>`).join("")}</div>`;
}

function initials(name = state.user.username) {
  return name.split(/[_\s-]/).map(part => part[0]).join("").slice(0, 2).toUpperCase();
}

function escapeHTML(value = "") {
  return String(value).replace(/[&<>'"]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#039;", '"': "&quot;" }[char]));
}

function safeRating(value, fallback = STARTING_RATING) {
  const rating = Number(value);
  return Number.isFinite(rating) && rating >= 100 ? Math.round(rating) : fallback;
}

function normalizedCountryCode(value) {
  const code = String(value || "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) && (!state.countries.length || state.countries.some(country => country.code === code)) ? code : null;
}

function countryName(code) {
  const normalized = normalizedCountryCode(code);
  if (!normalized) return "";
  return state.countries.find(country => country.code === normalized)?.name
    || (() => { try { return new Intl.DisplayNames([navigator.language || "en"], { type: "region" }).of(normalized); } catch { return normalized; } })();
}

function countryEmoji(code) {
  const normalized = normalizedCountryCode(code);
  if (!normalized) return "";
  return [...normalized].map(letter => String.fromCodePoint(127397 + letter.charCodeAt(0))).join("");
}

function countryFlag(code) {
  const normalized = normalizedCountryCode(code);
  if (!normalized) return "";
  const flag = countryEmoji(normalized);
  const name = countryName(normalized);
  return `<span class="country-flag" role="img" aria-label="${escapeHTML(name)}" title="${escapeHTML(name)}">${flag}</span>`;
}

function t(key, fallback = key, values = {}) {
  return translate(state.user.preferences?.language || initialLanguage, key, fallback, values);
}

function applyThemePreference(inputMode, { persist = true } = {}) {
  const mode = inputMode === "light" ? "light" : "midnight";
  document.documentElement.dataset.themeMode = mode;
  document.documentElement.dataset.theme = mode;
  document.documentElement.style.colorScheme = mode === "light" ? "light" : "dark";
  document.querySelector("#app-favicon")?.setAttribute("href", `/assets/boardcalls-logo-${mode === "light" ? "light" : "dark"}-64.webp`);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", mode === "midnight" ? "#0c090a" : "#faf7f6");
  if (persist) {
    try { localStorage.setItem("boardcall:theme", mode); } catch {}
  }
  window.dispatchEvent(new CustomEvent("boardcall:theme", { detail: { mode } }));
}

function resolvedTheme() {
  return document.documentElement.dataset.theme === "light" ? "light" : "midnight";
}

function themeToggleHTML() {
  const midnight = resolvedTheme() === "midnight";
  const label = midnight ? t("theme.switchToLight", "Switch to Light appearance") : t("theme.switchToMidnight", "Switch to Midnight appearance");
  return `<button type="button" class="btn btn-icon theme-toggle" data-action="toggle-theme" aria-label="${label}" aria-pressed="${midnight}" title="${label}">${icon(midnight ? "sun" : "moon", 19)}</button>`;
}

function syncThemeToggleControls() {
  const midnight = resolvedTheme() === "midnight";
  const label = midnight ? t("theme.switchToLight", "Switch to Light appearance") : t("theme.switchToMidnight", "Switch to Midnight appearance");
  const theme = state.user.preferences?.theme === "light" ? "light" : "midnight";
  document.querySelectorAll('[data-action="toggle-theme"]').forEach(button => {
    button.setAttribute("aria-label", label);
    button.setAttribute("title", label);
    button.setAttribute("aria-pressed", String(midnight));
    button.innerHTML = icon(midnight ? "sun" : "moon", 19);
  });
  document.querySelectorAll(".appearance-mode-badge").forEach(element => {
    element.innerHTML = `${icon(midnight ? "moon" : "sun", 13)} <span data-current-theme>${midnight ? t("theme.midnight", "Midnight") : t("theme.light", "Light")}</span>`;
  });
  document.querySelectorAll("[data-current-theme]").forEach(element => {
    element.textContent = midnight ? t("theme.midnight", "Midnight") : t("theme.light", "Light");
  });
  const themeSetting = document.querySelector("#theme-setting");
  if (themeSetting) themeSetting.value = theme;
}

function applyLanguagePreference(inputLocale, { persist = true } = {}) {
  const locale = normalizeLocale(inputLocale);
  document.documentElement.lang = locale;
  document.documentElement.dir = directionForLocale(locale);
  if (persist) {
    try { localStorage.setItem("boardcall:language", locale); } catch {}
  }
}

function applyBoardThemePreference(inputTheme, { persist = true } = {}) {
  const boardTheme = normalizeBoardTheme(inputTheme);
  document.documentElement.dataset.boardTheme = boardTheme;
  if (persist) {
    try { localStorage.setItem("boardcall:board-theme", boardTheme); } catch {}
  }
}

function syncBoardThemeControls(boardTheme = normalizeBoardTheme(state.user.preferences?.boardTheme)) {
  const selected = boardThemes.find(theme => theme.id === boardTheme) || boardThemes.find(theme => theme.id === DEFAULT_BOARD_THEME);
  document.querySelectorAll("[data-board-theme-choice]").forEach(card => {
    const active = card.dataset.boardThemeChoice === boardTheme;
    card.classList.toggle("selected", active);
    card.setAttribute("aria-checked", String(active));
    const check = card.querySelector(".board-theme-check");
    if (check) check.innerHTML = active ? icon("check", 13) : "";
  });
  document.querySelectorAll(".appearance-mini-board").forEach(preview => { preview.dataset.previewTheme = boardTheme; });
  document.querySelectorAll("[data-current-board-theme]").forEach(element => { element.textContent = selected?.name || "BoardCalls Red"; });
}

function applyPieceAnimationPreference(inputMode) {
  const mode = PIECE_ANIMATIONS.has(inputMode) ? inputMode : "fast";
  document.documentElement.dataset.pieceAnimation = mode;
}

function avatar(name, extra = "", source = undefined) {
  const avatarSource = source === undefined && name === state.user.username ? state.user.avatar : source;
  const content = avatarSource
    ? `<img src="${escapeHTML(avatarSource)}" alt="" loading="lazy" decoding="async">`
    : `<span class="avatar-default" aria-hidden="true">♜</span><span class="sr-only">Default BoardCalls avatar</span>`;
  return `<span class="avatar ${extra}" title="${escapeHTML(name)}">${content}</span>`;
}

function profileAvatar(name, extra = "", source = undefined) {
  if (!name || /\bBot$/.test(name)) return avatar(name || "Player", extra, source);
  return `<button type="button" class="profile-trigger avatar-trigger" data-profile="${escapeHTML(name)}" aria-label="View ${escapeHTML(name)}'s profile">${avatar(name, extra, source)}</button>`;
}

function knownRole(name, explicitRole = null) {
  if (explicitRole) return explicitRole;
  const normalized = String(name || "").toLowerCase();
  if (state.user.username?.toLowerCase() === normalized) return state.user.role;
  if (state.publicProfile?.username?.toLowerCase() === normalized) return state.publicProfile.role;
  if (opponent()?.username?.toLowerCase() === normalized) return opponent().role;
  for (const player of [...state.friends, ...state.friendRequests.map(request => request.player), ...state.outgoingRequests.map(request => request.player), ...state.conversations.map(conversation => conversation.friend)]) {
    if (player?.username?.toLowerCase() === normalized) return player.role;
  }
  const actor = state.notifications.find(entry => entry.actor?.username?.toLowerCase() === normalized)?.actor;
  return actor?.role || "user";
}

function knownCountry(name, explicitCountry = null) {
  if (normalizedCountryCode(explicitCountry)) return normalizedCountryCode(explicitCountry);
  const normalized = String(name || "").toLowerCase();
  if (state.user.username?.toLowerCase() === normalized) return state.user.countryCode;
  if (state.publicProfile?.username?.toLowerCase() === normalized) return state.publicProfile.countryCode;
  if (opponent()?.username?.toLowerCase() === normalized) return opponent().countryCode;
  const players = [
    ...state.friends,
    ...state.friendRequests.map(request => request.player),
    ...state.outgoingRequests.map(request => request.player),
    ...state.challenges.map(challenge => challenge.player),
    ...state.conversations.map(conversation => conversation.friend),
    ...state.recentGames.map(game => game.opponent),
    ...(state.publicProfile?.recentGames || []).map(game => game.opponent),
    ...state.admin.users
  ];
  const player = players.find(candidate => candidate?.username?.toLowerCase() === normalized);
  const actor = state.notifications.find(entry => entry.actor?.username?.toLowerCase() === normalized)?.actor;
  return normalizedCountryCode(player?.countryCode || actor?.countryCode);
}

function ownerBadge(role, label = "BoardCalls owner") {
  if (role !== "owner") return "";
  return `<span class="owner-badge" title="${escapeHTML(label)}" aria-label="${escapeHTML(label)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8 14.3 5l3-.3.9 2.9 2.7 1.4-1.1 2.8 1.1 2.8-2.7 1.4-.9 2.9-3-.3L12 21l-2.3-2.2-3 .3-.9-2.9-2.7-1.4 1.1-2.8-1.1-2.8 2.7-1.4.9-2.9 3 .3z"/><path class="owner-badge-check" d="m8.2 12.1 2.4 2.4 5.2-5.4"/></svg></span>`;
}

function identityLabel(name, role = null, countryCode = null) {
  return `<span class="player-name-wrap"><span>${escapeHTML(name || "Player")}</span>${countryFlag(knownCountry(name, countryCode))}${ownerBadge(knownRole(name, role))}</span>`;
}

function profileName(name, className = "", role = null, countryCode = null) {
  if (!name || /\bBot$/.test(name)) return `<span class="player-name ${escapeHTML(className)}">${escapeHTML(name || "Player")}</span>`;
  return `<span class="player-name-wrap"><button type="button" class="profile-trigger player-name ${escapeHTML(className)}" data-profile="${escapeHTML(name)}">${escapeHTML(name)}</button>${countryFlag(knownCountry(name, countryCode))}${ownerBadge(knownRole(name, role))}</span>`;
}

function toast(message) {
  const el = document.createElement("div");
  el.className = "toast";
  el.innerHTML = `${icon("check", 17)}<span>${escapeHTML(message)}</span>`;
  toastRegion.appendChild(el);
  setTimeout(() => el.remove(), 2800);
}

async function apiRequest(path, { method = "GET", body, timeoutMs = 20_000 } = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  const headers = body === undefined ? {} : { "Content-Type": "application/json" };
  const storedToken = nativeConfig.isNative ? readSessionToken() : "";
  if (storedToken) headers["X-BoardCalls-Token"] = storedToken;
  const baseUrl = getApiBaseUrl();
  try {
    response = await fetch(baseUrl ? new URL(path, `${baseUrl}/`).href : path, {
      method,
      credentials: baseUrl ? "include" : "same-origin",
      headers: Object.keys(headers).length ? headers : undefined,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal
    });
  } catch (error) {
    if (error?.name === "AbortError") {
      const timeoutError = new Error("BoardCalls is taking longer than expected to load.");
      timeoutError.code = "REQUEST_TIMEOUT";
      throw timeoutError;
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
  let payload = {};
  try { payload = await response.json(); } catch {}
  if (!response.ok) {
    const error = new Error(payload.error || "BoardCalls could not complete that request.");
    error.code = payload.code;
    error.retryAfter = payload.retryAfter;
    error.suspension = payload.suspension || null;
    if (error.code === "ACCOUNT_SUSPENDED" && state.user.id) {
      state.user.accountStatus = error.suspension?.permanent ? "permanently_banned" : "suspended";
      state.user.suspension = error.suspension;
      state.view = "suspended";
      queueMicrotask(render);
    }
    throw error;
  }
  return payload;
}

function applyFriends(result) {
  state.friends = Array.isArray(result?.friends) ? result.friends : [];
  state.friendsOnline = Number(result?.onlineCount) || 0;
}

function applySocial(result) {
  if (!result) return;
  const wasWaitingForChallenge = state.modal === "challenge-waiting";
  applyFriends(result);
  state.friendRequests = Array.isArray(result.incomingRequests) ? result.incomingRequests : [];
  state.outgoingRequests = Array.isArray(result.outgoingRequests) ? result.outgoingRequests : [];
  state.blockedUsers = Array.isArray(result.blocked) ? result.blocked : [];
  state.notifications = Array.isArray(result.notifications) ? result.notifications : [];
  state.unreadNotifications = Number(result.unreadCount) || 0;
  state.challenges = Array.isArray(result.challenges) ? result.challenges : [];
  state.activeChallengeMatchId = typeof result.activeChallengeMatchId === "string" ? result.activeChallengeMatchId : null;
  const pendingOutgoing = state.challenges.find(challenge => challenge.direction === "outgoing" && challenge.status === "pending");
  if (!state.game && pendingOutgoing && !state.activeChallengeMatchId) {
    state.modal = "challenge-waiting";
    state.modalData = { challengeId: pendingOutgoing.id };
  } else if (wasWaitingForChallenge && !pendingOutgoing) {
    state.modal = null;
    state.modalData = null;
  }
  if (state.activeChallengeMatchId && state.gameId !== state.activeChallengeMatchId) void enterChallengeMatch(state.activeChallengeMatchId, { announce: true });
}

function applyConversations(result) {
  state.conversations = Array.isArray(result?.conversations) ? result.conversations : [];
  state.chatUnread = Number(result?.unreadCount) || 0;
  if (state.activeConversation) {
    const updated = state.conversations.find(conversation => conversation.id === state.activeConversation.id);
    if (updated) state.activeConversation = { ...state.activeConversation, ...updated };
  }
}

async function refreshConversations({ rerender = true } = {}) {
  if (!state.user.id || state.user.accountStatus !== "active") {
    applyConversations({ conversations: [], unreadCount: 0 });
    return;
  }
  try { applyConversations(await apiRequest("/api/conversations")); }
  catch (error) { if (error.code === "AUTH_REQUIRED") applyConversations({ conversations: [], unreadCount: 0 }); }
  if (rerender && ["friends", "home"].includes(state.view)) render();
}

async function loadConversation(conversationId, { markRead = true } = {}) {
  state.friendsTab = "chats";
  state.directChatStatus = "loading";
  state.view = "friends";
  if (state.modal === "notifications") state.modal = null;
  render();
  try {
    const result = await apiRequest(`/api/conversations/${conversationId}`);
    state.activeConversation = result.conversation;
    state.directMessages = result.messages || [];
    state.directChatStatus = "ready";
    if (markRead) applyConversations(await apiRequest(`/api/conversations/${conversationId}/read`, { method: "PATCH", body: {} }));
  } catch (error) {
    state.directChatStatus = "error";
    toast(error.message);
  }
  render();
}

async function openFriendChat(friendId) {
  try {
    const result = await apiRequest("/api/conversations", { method: "POST", body: { friendId } });
    await refreshConversations({ rerender: false });
    await loadConversation(result.conversation.id);
  } catch (error) { toast(error.message); }
}

async function createFriendChallenge(friendId, settings) {
  applySocial(await apiRequest("/api/challenges", {
    method: "POST",
    body: { friendId, ...settings }
  }));
  render();
  toast(t("challenge.sent", "Challenge sent"));
}

async function refreshFriends({ rerender = true } = {}) {
  if (!state.user.id) {
    applyFriends({ friends: [], onlineCount: 0 });
    return;
  }
  try {
    applySocial(await apiRequest("/api/social"));
  } catch (error) {
    if (error.code === "AUTH_REQUIRED") applyFriends({ friends: [], onlineCount: 0 });
  }
  if (rerender && (["home", "friends"].includes(state.view) || state.modal === "challenge-waiting")) render();
}

function applyGameHistory(result) {
  state.recentGames = Array.isArray(result?.games) ? result.games : [];
  if (result?.stats) {
    state.user.wins = Number(result.stats.wins) || 0;
    state.user.losses = Number(result.stats.losses) || 0;
    if (Number.isFinite(Number(result.stats.rating))) state.user.rating = Number(result.stats.rating);
  }
}

async function refreshGameHistory({ rerender = true } = {}) {
  if (!state.user.id) {
    applyGameHistory({ games: [], stats: { wins: 0, losses: 0 } });
    return;
  }
  try {
    applyGameHistory(await apiRequest("/api/games?limit=30"));
  } catch (error) {
    if (error.code === "AUTH_REQUIRED") applyGameHistory({ games: [], stats: { wins: 0, losses: 0 } });
  }
  if (rerender && ["home", "profile"].includes(state.view)) render();
}

async function refreshPracticeHistory({ rerender = true } = {}) {
  const localGames = nativeConfig.isNative ? readLocalPracticeGames() : [];
  if (!state.user.id || state.offlineOnly || state.networkOnline === false) {
    state.practiceHistory = localGames;
    if (rerender && ["practice", "profile"].includes(state.view)) render();
    return;
  }
  try {
    const remoteGames = (await apiRequest("/api/practice-games?limit=20")).games || [];
    state.practiceHistory = [...localGames, ...remoteGames.filter(remote => !localGames.some(local => local.id === remote.id))]
      .sort((a, b) => Number(b.completedAt) - Number(a.completedAt)).slice(0, 20);
  } catch (error) {
    state.practiceHistory = localGames;
    if (error.code !== "AUTH_REQUIRED") console.warn("Practice history refresh failed.", { code: error.code || "PRACTICE_HISTORY_FAILED" });
  }
  if (rerender && ["practice", "profile"].includes(state.view)) render();
}

const LOCAL_PRACTICE_HISTORY_KEY = "boardcall:offline-practice-games-v1";

function readLocalPracticeGames() {
  try {
    const games = JSON.parse(localStorage.getItem(LOCAL_PRACTICE_HISTORY_KEY) || "[]");
    return Array.isArray(games) ? games.filter(game => game?.id && Array.isArray(game.moves)).slice(0, 50) : [];
  } catch { return []; }
}

function saveLocalPracticeRecord(record) {
  const games = readLocalPracticeGames().filter(game => game.id !== record.id);
  games.unshift(record);
  try { localStorage.setItem(LOCAL_PRACTICE_HISTORY_KEY, JSON.stringify(games.slice(0, 50))); }
  catch { throw new Error("Offline Practice history could not be saved on this device."); }
  state.practiceHistory = games.slice(0, 20);
}

async function refreshAccountData({ rerender = true } = {}) {
  await Promise.all([refreshFriends({ rerender: false }), refreshConversations({ rerender: false }), refreshGameHistory({ rerender: false }), refreshPracticeHistory({ rerender: false })]);
  if (rerender && ["home", "friends", "profile", "practice"].includes(state.view)) render();
}

function applyUser(user) {
  if (!user) return;
  const theme = user.preferences?.theme === "light" ? "light" : "midnight";
  const language = normalizeLocale(user.preferences?.language || initialLanguage);
  const boardTheme = normalizeBoardTheme(user.preferences?.boardTheme || initialBoardTheme);
  const pieceAnimation = PIECE_ANIMATIONS.has(user.preferences?.pieceAnimation) ? user.preferences.pieceAnimation : "fast";
  state.user = {
    id: user.id,
    username: user.username || "Player",
    email: user.email || "",
    avatar: user.avatar || null,
    countryCode: normalizedCountryCode(user.countryCode),
    gender: ["male", "female"].includes(user.gender) ? user.gender : null,
    rating: safeRating(user.rating),
    wins: Number(user.wins) || 0,
    losses: Number(user.losses) || 0,
    role: ["moderator", "admin", "owner"].includes(user.role) ? user.role : "user",
    accountStatus: ["suspended", "permanently_banned"].includes(user.accountStatus) ? user.accountStatus : "active",
    suspension: user.suspension || null,
    createdAt: Number(user.createdAt) || null,
    preferences: { premove: user.preferences?.premove !== false, theme, boardTheme, language, pieceAnimation }
  };
  applyThemePreference(theme);
  applyLanguagePreference(language);
  applyBoardThemePreference(boardTheme);
  applyPieceAnimationPreference(pieceAnimation);
  syncThemeToggleControls();
  syncBoardThemeControls(boardTheme);
}

function authFeedback() {
  if (state.authError) return `<div class="form-message error" role="alert">${escapeHTML(state.authError)}</div>`;
  if (state.authInfo) return `<div class="form-message success" role="status">${escapeHTML(state.authInfo)}</div>`;
  return "";
}

function cooldownSeconds(field) {
  return Math.max(0, Math.ceil((Number(state[field]) - Date.now()) / 1000));
}

function startRecoveryCooldown(field, seconds = 60) {
  state[field] = Date.now() + Math.max(1, Number(seconds) || 60) * 1000;
  clearTimeout(recoveryCooldownTimer);
  recoveryCooldownTimer = setTimeout(() => {
    state[field] = 0;
    if (state.view === "reset" || state.modal === "password") render();
  }, Math.max(1, Number(seconds) || 60) * 1000 + 50);
}

function audioContext() {
  if (!state.soundsEnabled) return null;
  const AudioContext = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AudioContext) return null;
  if (!state.audioContext) state.audioContext = new AudioContext();
  if (state.audioContext.state === "suspended") state.audioContext.resume().catch(() => {});
  return state.audioContext;
}

function playSound(kind) {
  const context = audioContext();
  if (!context) return;
  const notes = {
    move: [[220, .045], [165, .055]],
    capture: [[150, .055], [105, .08]],
    check: [[330, .055], [440, .08]],
    checkmate: [[440, .07], [330, .07], [220, .13]],
    start: [[220, .06], [330, .07], [440, .1]],
    end: [[330, .08], [247, .08], [196, .13]]
  }[kind] || [[220, .06]];
  if (state.soundsEnabled) {
    const hapticPatterns = { move: [8], capture: [12], check: [15, 30, 15], checkmate: [20, 40, 20, 40, 20], start: [5, 30, 5, 30, 5], end: [30, 50, 30] };
    try { navigator.vibrate?.(hapticPatterns[kind] || [8]); } catch {}
  }
  let start = context.currentTime;
  for (const [frequency, duration] of notes) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(.0001, start);
    gain.gain.exponentialRampToValueAtTime(.075, start + .008);
    gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(start);
    oscillator.stop(start + duration + .01);
    start += duration * .72;
  }
}

function playMoveSound(record) {
  if (!record) return;
  if (record.notation?.endsWith("#")) playSound("checkmate");
  else if (record.notation?.endsWith("+")) playSound("check");
  else if (record.capture) playSound("capture");
  else playSound("move");
}

function updateSoundPreference(enabled) {
  state.soundsEnabled = Boolean(enabled);
  try { localStorage.setItem("boardcall:sounds", state.soundsEnabled ? "on" : "off"); } catch {}
  if (state.soundsEnabled) playSound("move");
}

function setView(view) {
  if (["game", "review"].includes(state.view) && view !== state.view) {
    clearBoardDrawings();
  }
  if (state.view === "game" && view !== "game") {
    cleanupCall({ notify: true });
    disconnectRealtime({ reconnect: false });
    if (state.setup.type === "practice") clearSavedBotGame();
    if (state.setup.type === "practice" && practiceRuntime.worker) {
      practiceRuntime.worker.terminate();
      practiceRuntime.worker = null;
      practiceRuntime.pending = null;
      state.practice.thinking = false;
    }
    if (state.setup.type === "practice" && practiceRuntime.engine) {
      practiceRuntime.engine.terminate();
      practiceRuntime.engine = null;
      practiceRuntime.modulePromise = null;
      state.practice.thinking = false;
    }
  }
  state.view = view;
  state.modal = null;
  state.resultVisible = false;
  state.authError = "";
  state.authInfo = "";
  if (view === "practice" && window.location.pathname !== "/practice") window.history.pushState({ view }, "", "/practice");
  else if (view === "admin" && window.location.pathname !== "/admin") window.history.pushState({ view }, "", "/admin");
  else if (view !== "admin" && window.location.pathname === "/admin") window.history.pushState({ view }, "", "/");
  else if (view !== "practice" && ["/practice", "/classes"].includes(window.location.pathname)) window.history.pushState({ view }, "", "/");
  else if (view !== "publicProfile" && profileUsernameFromPath()) window.history.pushState({ view }, "", "/");
  window.scrollTo({ top: 0, behavior: "smooth" });
  render();
  if (state.user.id && ["home", "friends", "profile"].includes(view)) void refreshAccountData();
  if (view === "admin" && ["admin", "owner"].includes(state.user.role)) void refreshAdmin();
}

function authVisual() {
  return `<section class="auth-visual">
    ${brandLogo(true, true)}
    <div class="hero-copy">
      <div class="eyebrow" style="color:#f2aaa6">${t("hero.eyebrow", "Chess, in good company")}</div>
      <h1>${t("hero.title", "Play sharp. Stay connected.")}</h1>
      <p>${t("hero.body", "Competitive chess meets the way you like to communicate—chat quietly, talk it out, or turn on the camera.")}</p>
      <div class="hero-pills"><span class="hero-pill">${icon("shield",15)} Fair play</span><span class="hero-pill">${icon("phone",15)} Call mode</span><span class="hero-pill">${icon("barChart",15)} Smart review</span></div>
    </div>
    ${miniBoard("hero-board")}
    <div class="auth-proof"><div class="proof-avatars"><span class="proof-avatar">M</span><span class="proof-avatar">R</span><span class="proof-avatar">J</span></div><span>Join BoardCalls players improving together</span></div>
  </section>`;
}

function authLanguageSelectorHTML() {
  const selected = normalizeLocale(state.user.preferences?.language || initialLanguage);
  return `<label class="auth-language-control"><span>${icon("globe", 16)}</span><span class="sr-only">${t("auth.language", "Language")}</span><select id="auth-language-setting" aria-label="${t("auth.language", "Language")}">${languageOptions.map(option => `<option value="${option.code}" ${selected === option.code ? "selected" : ""}>${escapeHTML(option.name)}</option>`).join("")}</select></label>`;
}

function publicAppearanceControlsHTML({ language = true } = {}) {
  return `<div class="public-appearance-controls">${themeToggleHTML()}${language ? authLanguageSelectorHTML() : ""}</div>`;
}

function loadErrorView() {
  const offline = state.networkOnline === false;
  const offlinePractice = nativeConfig.isNative ? `<button class="btn btn-primary" data-action="offline-practice">${t("errors.playOffline", "Play Offline vs Bot")}</button>` : "";
  return `<main class="load-error-page">${publicAppearanceControlsHTML({ language: false })}<section class="load-error-card stack">${brandLogo(false, true)}<span class="load-error-icon">${icon(offline ? "wifiOff" : "clock",26)}</span><div><h1>${offline ? t("errors.youreOffline", "You’re offline.") : t("errors.temporaryUnavailable", "BoardCalls is temporarily unavailable.")}</h1><p>${nativeConfig.isNative ? t("errors.offlineFeaturesNeed", "Online features need a connection. Practice against installed bots remains available.") : offline ? t("errors.reconnectToContinue", "Reconnect to continue. Your account and game data remain safely stored.") : t("errors.serviceRestarting", "The service may be restarting. Your account and game data remain safely stored.")}</p></div>${offlinePractice}<button class="btn btn-light" data-action="retry-app">${t("errors.retryOnline", "Retry online")}</button></section></main>`;
}

function welcomeView() {
  const onlineLabel = Number.isInteger(state.onlinePlayers)
    ? `${state.onlinePlayers} ${t("welcome.playersOnline", "players online")}`
    : t("welcome.playersOnline", "Players online");
  return `<main class="auth-page">${authVisual()}${publicAppearanceControlsHTML()}<section class="auth-side">
    <div class="auth-card">
      <div class="eyebrow">${t("welcome.eyebrow", "Welcome to BoardCalls")}</div>
      <h2>${t("welcome.title", "Your move. Your way to connect.")}</h2>
      <p class="lead">${t("welcome.body", "Find a worthy opponent, choose how you want to communicate, and make every move count.")}</p>
      <div class="auth-actions">
        <button class="btn btn-primary wide" data-view="signup">${t("auth.createAccount")} ${icon("arrow",18)}</button>
        <button class="btn btn-light wide" data-view="login">${t("auth.login")}</button>
      </div>
      ${oauthButtonsHTML()}
      <div class="auth-separator">${t("welcome.presence", "Live BoardCalls presence")}</div>
      <div class="live-player-count" aria-live="polite"><span class="status ${Number(state.onlinePlayers) > 0 ? "online" : ""}"></span><strong>${onlineLabel}</strong><small>${t("welcome.presenceDetail", "Signed-in players currently connected")}</small></div>
      <p class="terms">${t("welcome.termsPrefix", "By continuing, you agree to BoardCalls’")} <a href="/terms-of-play" data-route="termsOfPlay">${t("legal.terms", "Terms of Play")}</a> · <a href="/privacy-policy" data-route="privacyPolicy">${t("legal.privacy", "Privacy Policy")}</a>.</p>
    </div>
  </section></main>`;
}

function oauthButtonsHTML() {
  const googleEnabled = Boolean(state.googleClientId);
  const googleBtn = googleEnabled
    ? `<a class="btn btn-wide oauth-btn google-btn" href="/api/auth/oauth/google/start">
        <svg viewBox="0 0 24 24" width="18" height="18"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>
        ${t("auth.continueWithGoogle", "Continue with Google")}
      </a>`
    : "";
  const buttons = googleBtn;
  if (!buttons) return "";
  return `<div class="auth-separator">${t("auth.or", "or")}</div><div class="auth-provider-buttons">${buttons}</div>`;
}

function signupView() {
  return `<main class="auth-page">${authVisual()}${publicAppearanceControlsHTML()}<section class="auth-side">
    <button class="btn btn-ghost btn-sm back-button" data-view="welcome">${icon("chevronLeft",16)} ${t("common.back", "Back")}</button>
    <form class="auth-card stack" id="signup-form">
      ${authFeedback()}
      <div><div class="eyebrow">${t("signup.eyebrow", "Start playing")}</div><h2>${t("signup.title", "Create your account")}</h2>      <p class="lead">${t("signup.body", "Create your account with email or a social provider.")}</p></div>
      <div class="field"><label for="signup-email">${t("auth.email")}</label><div class="input-wrap"><span class="field-icon">${icon("mail",18)}</span><input id="signup-email" name="email" type="email" autocomplete="email" placeholder="you@example.com" required></div></div>
      <div class="field"><label for="signup-password">${t("auth.password")}</label>${passwordInput({ id: "signup-password", autocomplete: "new-password", placeholder: t("signup.passwordHint", "At least 8 characters"), minlength: 8 })}<span class="field-hint">${t("signup.passwordHint", "Use 8+ characters with a number for a stronger password.")}</span></div>
      <fieldset class="gender-choice"><legend>${t("auth.gender")}</legend><label><input type="radio" name="gender" value="male" required><span>${t("auth.male")}</span></label><label><input type="radio" name="gender" value="female" required><span>${t("auth.female")}</span></label></fieldset>
      <label class="check-row"><input name="terms" type="checkbox" aria-describedby="signup-agreement"><span id="signup-agreement" class="agreement-copy"><span>${t("signup.agree", "I agree to the Terms of Play and Privacy Policy")}</span> (<a href="/terms-of-play" data-route="termsOfPlay">${t("legal.terms", "Terms of Play")}</a> · <a href="/privacy-policy" data-route="privacyPolicy">${t("legal.privacy", "Privacy Policy")}</a>)</span></label>
      <button class="btn btn-primary wide" type="submit" ${state.authBusy ? "disabled" : ""}>${state.authBusy ? t("signup.creating", "Creating account…") : `${t("auth.createAccount")} ${icon("arrow",18)}`}</button>
      <div class="oauth-buttons">${oauthButtonsHTML()}</div>
      <p class="auth-foot">${t("signup.already", "Already a member?")} <button class="link-button" type="button" data-view="login">${t("auth.login")}</button></p>
    </form>
  </section></main>`;
}

function legalHeader() {
  return `<header class="legal-header"><div class="legal-header-inner"><a class="brand" href="/" data-route="welcome" aria-label="BoardCalls home">${brandMark()}<span class="brand-name">Board<i>Calls</i></span></a><div class="public-header-actions">${themeToggleHTML()}<a class="btn btn-light btn-sm legal-back" href="/" data-route="welcome">${icon("chevronLeft",16)} ${t("legal.backToBoardCalls", "Back to BoardCalls")}</a></div></div></header>`;
}

function policyList(items) {
  return `<ul class="legal-list">${items.map(item => `<li>${item}</li>`).join("")}</ul>`;
}

function cookieBannerHTML() {
  return `<div class="cookie-banner" role="dialog" aria-labelledby="cookie-banner-title" aria-describedby="cookie-banner-description">
    <div class="cookie-banner-content">
      <p id="cookie-banner-title"><strong>Cookies & Privacy</strong></p>
      <p id="cookie-banner-description">BoardCalls uses essential cookies and local storage to keep you signed in, remember your preferences, and keep the service secure. We do not use tracking or advertising cookies.</p>
      <div class="cookie-banner-actions">
        <a href="/cookies" data-route="cookieNotice" class="btn btn-ghost btn-sm">${t("legal.learnMore", "Learn More")}</a>
        <button type="button" class="btn btn-primary btn-sm" data-action="dismiss-cookie-banner">${t("common.gotIt", "Got it")}</button>
      </div>
    </div>
  </div>`;
}

function shouldShowCookieBanner() {
  try {
    return localStorage.getItem("boardcalls.cookieNotice.v1") !== "acknowledged";
  } catch {
    return false;
  }
}

function dismissCookieBanner() {
  try {
    localStorage.setItem("boardcalls.cookieNotice.v1", "acknowledged");
  } catch {
    console.warn("Could not save cookie banner dismissal.");
  }
  const banner = document.querySelector(".cookie-banner");
  if (banner) {
    banner.classList.add("cookie-banner-dismissed");
    setTimeout(() => banner.remove(), 300);
  }
}

function renderCookieBanner() {
  if (!shouldShowCookieBanner()) return;
  const existing = document.querySelector(".cookie-banner");
  if (existing) return;
  const banner = document.createElement("div");
  banner.innerHTML = cookieBannerHTML();
  const app = document.getElementById("app");
  if (app) {
    app.appendChild(banner.firstElementChild);
  }
}

function privacyPolicyView() {
  const email = escapeHTML(state.privacyContactEmail || "privacy@boardcalls.com");
  const emailLink = `<a href="mailto:${email}">${email}</a>`;
  return `<div class="legal-page">
    ${legalHeader()}
    <main class="legal-main">
      <section class="legal-hero">
        <div class="eyebrow">${t("legal.yourPrivacy", "Your privacy")}</div>
        <h1>${t("legal.privacyPolicy", "Privacy policy")}</h1>
        <p>${t("legal.privacySubtitle", "How BoardCalls handles your data")}</p>
<span class="legal-updated">${t("legal.lastUpdated", "Last updated")}: July 31, 2026</span>
      </section>
      <article class="legal-content">
        <p>Welcome to <strong>BoardCalls</strong>.</p>
        <p>BoardCalls is an online chess platform that allows users to create an account, play chess, communicate through chat, audio calls, optional video calls, add friends, view game history, and use chess learning features.</p>
        <p>This Privacy Policy explains how BoardCalls collects, uses, stores, and protects your personal information when you use our website or app.</p>
        <p>By using BoardCalls, you agree to the collection and use of information described in this Privacy Policy.</p>

        <section class="legal-section"><h2>1. Definitions</h2>
          <p>For clarity, the following terms are used throughout this Privacy Policy:</p>
          ${policyList([
            "<strong>Service:</strong> The BoardCalls website, app, and related online chess platform features",
            "<strong>Account:</strong> A registered user profile on BoardCalls",
            "<strong>User:</strong> Any person who accesses or uses the Service",
            "<strong>Personal Data:</strong> Information that identifies or can identify an individual user",
            "<strong>Usage Data:</strong> Information automatically collected about how the Service is used",
            "<strong>Cookies:</strong> Small data files stored by your browser to maintain sessions and preferences"
          ])}
        </section>

        <section class="legal-section"><h2>2. Who We Are</h2>
          <p>BoardCalls is the operator of the BoardCalls website and app.</p>
          <p>BoardCalls is the data controller for personal information processed through the Service.</p>
          <p><strong>Website:</strong> <a href="https://boardcalls.com/">https://boardcalls.com</a><br><strong>Contact email:</strong> ${emailLink}</p>
        </section>

        <section class="legal-section"><h2>3. Information We Collect</h2>
          <p>We collect information that is necessary to create accounts, run online chess games, protect users, and improve the Service.</p>
          <h3>Account Information</h3><p>When you create an account, we may collect:</p>${policyList(["Email address","Password authentication data","Username","Account creation date","Login/session information"])}
          <p>Passwords are never stored in plain text. BoardCalls uses secure password hashing or the existing authentication provider.</p>
          <h3>Profile Information</h3><p>If users choose to add profile details, we may collect:</p>${policyList(["Profile picture","Display name or username","Rating","Wins and losses","Match history","Friends list","Practice history or learning progress"])}
          <h3>Chess Gameplay Information</h3><p>When users play chess, we may collect:</p>${policyList(["Moves played","Game result","Time controls","Match history","Rating changes","Game review data","Premove data","Draw offers","Resignations","Rematches"])}
          <p>This is needed to run matches, prevent cheating, calculate ratings, and provide game review features.</p>
          <h3>Communication Information</h3><p>BoardCalls includes chat, audio call, and optional video call features. We may process:</p>${policyList(["Chat messages","Call connection status","Microphone/camera preference","Technical metadata needed to connect calls"])}
          <p>If BoardCalls uses real-time audio/video technology such as WebRTC, audio and video are transmitted only for the purpose of connecting players during a match.</p>
          <p>BoardCalls does not record or permanently store audio or video calls unless this is explicitly implemented and clearly disclosed to users.</p>
          <h3>Technical Information</h3><p>When users access BoardCalls, we may collect technical information such as:</p>${policyList(["IP address","Device type","Browser type","Operating system","Approximate location based on IP","Log data","Error reports","Security events","Performance data"])}
          <p>This helps us keep the app secure, fix bugs, prevent abuse, and improve performance.</p>
          <h3>Cookies and Local Storage</h3>
          <p>BoardCalls uses cookies and browser local storage to provide and improve the Service.</p>
          <h4>Essential Cookies</h4>
          <p>These cookies are necessary for the Service to function and cannot be disabled:</p>
          ${policyList(["Authentication tokens","Session management","Security and CSRF protection","Login state"])}
          <h4>Functional Storage</h4>
          <p>We use browser local storage to remember your preferences:</p>
          ${policyList(["Theme preference (light/dark mode)","Chess board appearance","Language preference","User interface settings","Other application preferences"])}
          <h4>Important Notes</h4>
          ${policyList(["Neither cookies nor local storage are used to record audio or video","We do not use advertising or tracking cookies","If analytics, advertising, or other non-essential tracking technologies are introduced in the future, this Privacy Policy will be updated. Where applicable, any legally required consent mechanism will be implemented before such technologies are enabled"])}
        </section>

        <section class="legal-section"><h2>4. What We Do Not Do</h2>
          <p>BoardCalls is committed to protecting user privacy. We do not:</p>
          ${policyList([
            "Sell personal information to third parties",
            "Sell or share chat messages for advertising purposes",
            "Sell or share gameplay history for advertising purposes",
            "Record audio calls",
            "Record video calls",
            "Store passwords in plain text",
            "Share personal data with advertisers"
          ])}
        </section>

        <section class="legal-section"><h2>5. How We Use Your Information</h2><p>BoardCalls uses personal information to:</p>${policyList(["Create and manage user accounts","Allow users to log in securely","Run online chess matches","Match players with opponents","Show usernames, ratings, profiles, and match history","Enable friends, chat, audio calls, and optional video calls","Provide chess game review and learning features","Prevent cheating, spam, fraud, and abuse","Improve app performance and reliability","Send account-related emails such as welcome messages and password reset/change codes","Provide customer support","Comply with legal obligations"])}</section>

        <section class="legal-section"><h2>6. Third-Party Authentication (OAuth)</h2>
          <p>BoardCalls offers the option to sign in using a Google account as a third-party authentication provider.</p>
          <p>When you use this authentication method:</p>
          ${policyList([
            "Authentication is handled securely by Google",
            "BoardCalls never receives or stores your Google password",
            "We only receive the information necessary to create and authenticate your Account (such as email address and basic profile information)",
            "Google's own privacy policy governs how they handle your authentication data"
          ])}
          <p>You can review Google's privacy policy on their website.</p>
        </section>

        <section class="legal-section"><h2>7. Fair Play and Anti-Cheat Processing</h2>
          <p>To maintain the integrity of chess games and provide a fair playing environment, BoardCalls may process gameplay information to:</p>
          ${policyList([
            "Detect cheating and unauthorized assistance",
            "Detect automated play (bots)",
            "Prevent abuse and exploitation",
            "Investigate user reports",
            "Maintain rating system integrity",
            "Improve matchmaking quality"
          ])}
          <p>This processing may involve analysis of game moves, timing patterns, and other gameplay metrics. We do not disclose specific anti-cheat methods to preserve their effectiveness.</p>
          <p>BoardCalls does not make decisions that produce legal or similarly significant effects based solely on automated processing. Automated systems may assist with spam prevention, abuse detection, security monitoring, and fair-play analysis, but relevant enforcement or account actions may be reviewed where appropriate.</p>
        </section>

        <section class="legal-section"><h2>8. Legal Basis for Processing</h2><p>Where required by privacy law, BoardCalls processes personal data based on one or more of the following legal bases:</p>${policyList(["<strong>Contract:</strong> to provide the BoardCalls service to users","<strong>Consent:</strong> when users choose optional features or agree to certain processing","<strong>Legitimate interests:</strong> to secure the app, prevent abuse, improve performance, and operate the platform","<strong>Legal obligation:</strong> when we must comply with applicable laws"])}</section>

        <section class="legal-section"><h2>9. Password Reset and Account Emails</h2><p>BoardCalls may send emails for:</p>${policyList(["Welcome messages after account creation","Password reset","Password change confirmation","Security alerts","Important account notifications"])}<p>Welcome messages do not verify the account or block access. Password reset and change codes are used to protect user accounts, expire after a limited time, and should not be shared with anyone.</p></section>

        <section class="legal-section"><h2>10. Sharing of Information</h2><p>BoardCalls does not sell personal information.</p><p>We may share limited information with trusted service providers only when needed to operate the app, such as:</p>          ${policyList(["Hosting providers","Database providers","Authentication services","Email delivery providers","Profile picture storage and processing","Real-time communication services (WebRTC signaling)","Security and monitoring tools"])}
          <p>These providers should only process data as needed to provide their services.</p><p>We may also share information if required by law, court order, or to protect the rights, safety, and security of BoardCalls, our users, or others.</p></section>

        <section class="legal-section"><h2>11. Public Information</h2><p>Some information may be visible to other users, including:</p>${policyList(["Username","Profile picture","Rating","Online/offline status","Match results","Public game-related information","Chat messages sent during a match","Friend status where applicable"])}<p>Users should not share private or sensitive information in usernames, profile pictures, or chat.</p></section>

        <section class="legal-section"><h2>12. Data Retention</h2>
          <p>BoardCalls retains personal information only as long as necessary for the purposes described in this Privacy Policy.</p>
          <p>Retention practices:</p>
          ${policyList([
            "Account information is retained while the account is active",
            "Match history is retained to maintain ratings, game review features, and fair-play records",
            "Security logs are retained for a limited time to prevent abuse and investigate incidents",
            "Password reset and change codes expire quickly and are deleted or invalidated after use",
            "Chat messages may be retained for moderation and user safety purposes"
          ])}
          <p>If a user deletes their account, BoardCalls will delete or anonymize personal data unless retention is required for legal compliance, security, fraud prevention, or legitimate operational reasons.</p>
        </section>

        <section class="legal-section"><h2>13. Security</h2>
          <p>BoardCalls implements reasonable technical and organizational security measures to protect user information against unauthorized access, loss, or misuse.</p>
          <p>Security measures include:</p>
          ${policyList([
            "HTTPS/TLS encryption for data in transit",
            "Secure authentication mechanisms",
            "Password hashing (passwords are never stored in plain text)",
            "Server-side validation and input sanitization",
            "Access controls and authorization checks",
            "Rate limiting on sensitive operations",
            "Secure API communication",
            "Monitoring for suspicious activity and abuse",
            "Regular security reviews and improvements"
          ])}
          <p>While we take security seriously and continuously work to improve our protections, no online service can guarantee absolute security. Users should protect their account credentials and report any suspicious activity immediately.</p>
        </section>

        <section class="legal-section"><h2>14. User Responsibilities and Account Security</h2>
          <p>Users are responsible for taking reasonable steps to protect their accounts. This includes using a secure password, keeping login details private, and avoiding the disclosure of sensitive personal information in chats.</p>
          <p>Users should choose a strong, unique password that is not reused on other services. If BoardCalls introduces additional account-security features, users are encouraged to enable them where available.</p>
          <p>If you suspect unauthorized access to your account, please contact BoardCalls immediately.</p>
        </section>

        <section class="legal-section"><h2>15. Data Breach Response</h2>
          <p>BoardCalls investigates suspected security incidents and takes reasonable steps to contain and address them. Where required by applicable law, affected users and relevant authorities will be notified.</p>
        </section>

        <section class="legal-section"><h2>16. Do Not Track</h2>
          <p>Some browsers provide a “Do Not Track” setting. BoardCalls does not currently respond to these signals through a separate technical process. If our use of tracking technologies changes, this policy and any required consent controls will be updated.</p>
        </section>

        <section class="legal-section"><h2>17. User Rights</h2><p>Depending on where you live, you may have rights over your personal data, including the right to:</p>${policyList(["Access your personal data","Correct inaccurate data","Delete your data","Restrict certain processing","Object to certain processing","Withdraw consent where processing is based on consent","Lodge a complaint with a relevant data protection supervisory authority"])}<p>Where required by applicable law, you may request a copy of your personal data in a structured, commonly used, and machine-readable format.</p><p>To exercise any of these rights, please contact BoardCalls at ${emailLink}.</p></section>

        <section class="legal-section"><h2>18. Account Deletion</h2><p>To request deletion of your account, please contact BoardCalls at ${emailLink}. Account deletion is currently handled manually.</p><p>When an account is deleted:</p>${policyList(["Personal profile data will be removed or anonymized","Profile picture will be removed where possible","Information required for legal compliance, security, or fraud prevention will be retained as required by law","Game records may be kept in anonymized form to preserve historical game integrity, ratings, and match history"])}</section>

        <section class="legal-section"><h2>19. Children and Age Requirements</h2><p>BoardCalls is intended for users who are at least 13 years old. If you are between 13 and the age of legal majority in your country, you must have the permission of a parent or legal guardian.</p><p>BoardCalls does not knowingly collect personal information from children under the applicable minimum age. If we learn that we have collected personal information from a child without appropriate consent, we will take steps to delete that information.</p><p>If you believe a child using BoardCalls is below the required age, please contact BoardCalls at ${emailLink}.</p></section>

        <section class="legal-section"><h2>20. International Users and Data Transfers</h2>
          <p>BoardCalls may be accessed by users in different countries around the world.</p>
          <p>User information may be processed, stored, or transferred to countries where BoardCalls or its service providers operate, which may have different data protection laws than your country of residence.</p>
          <p>When required by applicable law, BoardCalls uses appropriate legal safeguards for international data transfers, such as standard contractual clauses or other recognized transfer mechanisms.</p>
        </section>

        <section class="legal-section"><h2>21. Business Transfers</h2>
          <p>If BoardCalls is involved in a merger, acquisition, asset sale, or other business transaction, user information may be transferred as part of that transaction.</p>
          <p>In such cases, we will provide notice before your personal information is transferred and becomes subject to a different privacy policy. Any acquirer or successor will be bound to honor the commitments made in this Privacy Policy.</p>
        </section>

        <section class="legal-section"><h2>22. Links to Other Websites</h2>
          <p>The Service may contain links to third-party websites, services, or resources that are not operated by BoardCalls.</p>
          <p>BoardCalls is not responsible for the privacy practices or content of external sites. We encourage users to review the privacy policies of any third-party sites they visit.</p>
        </section>

        <section class="legal-section"><h2>23. Changes to This Privacy Policy</h2><p>BoardCalls may update this Privacy Policy from time to time.</p><p>When changes are made:</p>${policyList(["Update the “Last updated” date","Notify users if the changes are important","Keep the latest version available at <code>/privacy-policy</code>"])}</section>

        <section class="legal-section"><h2>24. Contact</h2><p><strong>BoardCalls Privacy Team</strong><br>Email: ${emailLink}<br>Website: <a href="https://boardcalls.com/">https://boardcalls.com</a></p></section>

      </article>
    </main>
    <footer class="legal-footer"><span>© 2026 BoardCalls</span><a href="/terms-of-play" data-route="termsOfPlay">Terms of Play</a><a href="/privacy-policy" data-route="privacyPolicy">Privacy Policy</a><a href="/cookies" data-route="cookieNotice">Cookie Notice</a></footer>
  </div>`;
}

function termsOfPlayView() {
  const email = escapeHTML(state.privacyContactEmail || "privacy@boardcalls.com");
  const emailLink = `<a href="mailto:${email}">${email}</a>`;
  return `<div class="legal-page">
    ${legalHeader()}
    <main class="legal-main">
      <section class="legal-hero"><div class="eyebrow">${t("legal.playingTogether", "Playing together")}</div><h1>${t("legal.termsOfPlay", "Terms of play")}</h1><p>${t("legal.termsSubtitle", "Guidelines for a fair and respectful community")}</p><span class="legal-updated">${t("legal.lastUpdated", "Last updated")}: July 31, 2026</span></section>
      <article class="legal-content">
        <p>Welcome to <strong>BoardCalls</strong>. These Terms of Play govern your access to and use of the BoardCalls website, mobile application, and related services.</p>
        <p>By creating an account or using BoardCalls, you agree to these Terms. If you do not agree, do not use the Service.</p>

        <section class="legal-section"><h2>1. Service and Eligibility</h2>
          <p>BoardCalls is an online chess platform. Users can create an account, play chess against other people or practice bots, communicate through chat and audio or optional video calls, add friends, view game and match history, and use chess learning features.</p>
          <p>To use BoardCalls, you must be at least 13 years old. If you are between 13 and the age of legal majority in your country, you must have the permission of a parent or legal guardian to use BoardCalls. By creating an account, you confirm that you meet these requirements.</p>
          <p>You are responsible for complying with all applicable laws in your country when using BoardCalls. The Service is available in regions where we provide it, and access may not be available in all locations.</p>
        </section>

        <section class="legal-section"><h2>2. Accounts and Security</h2>
          <p>When you create an account, you must provide accurate and complete information. You are responsible for keeping your login credentials confidential and for all activity that occurs under your account.</p>
          <p>You must not share your password, allow anyone else to access your account, or use an account that you are not authorized to use. If you suspect that your account has been compromised, you should contact BoardCalls promptly.</p>
          <p>BoardCalls may restrict, suspend, or close accounts that appear to be compromised or that are used in ways that violate these Terms. Where technically feasible, we will try to notify you before taking action.</p>
        </section>

        <section class="legal-section"><h2>3. Fair Play</h2>
          <p>BoardCalls is committed to fair and competitive chess. The following are prohibited:</p>
          ${policyList([
            "Using chess engines, computer assistance, or analysis tools during rated or unrated human-vs-human play",
            "Running automated programs, scripts, or bots that play or interact with the Service without authorization",
            "Manipulating ratings, match results, or leaderboard standings",
            "Match fixing or colluding with another player to influence the outcome of a game",
            "Sandbagging (intentionally losing to lower your rating)",
            "Creating or using multiple accounts to circumvent fair-play rules or restrictions",
            "Exploiting bugs, glitches, or errors in the Service for unfair advantage",
            "Receiving assistance from another person during a rated game",
            "Attempting to circumvent fair-play detection or security controls"
          ])}
          <p>If BoardCalls determines that a user has violated these fair-play rules, we may take proportionate enforcement actions, including:</p>
          ${policyList([
            "Issuing a warning",
            "Adjusting game results or ratings",
            "Restricting access to certain features",
            "Suspending the account for a period of time",
            "Permanently closing the account"
          ])}
          <p>BoardCalls uses technical analysis and behavioral data to help detect potential fair-play violations. The specific detection methods are not disclosed to preserve their effectiveness.</p>
        </section>

        <section class="legal-section"><h2>4. User Conduct</h2>
          <p>BoardCalls is a community platform. When using the Service, you must not:</p>
          ${policyList([
            "Harass, threaten, bully, or intimidate other users",
            "Post, send, or share hate speech, discriminatory content, or content that incites violence",
            "Engage in sexual harassment, exploitation, or share sexually explicit content",
            "Impersonate BoardCalls staff, other users, or any person or entity",
            "Send spam, phishing messages, or unsolicited promotional content",
            "Scam, defraud, or deceive other users",
            "Post or share the personal information of others without their consent (doxxing)",
            "Distribute malware, viruses, or other harmful code",
            "Post or share content that is illegal under applicable law",
            "Abuse the reporting system by submitting false or frivolous reports",
            "Attempt to disrupt, degrade, or impair the Service or its infrastructure"
          ])}
          <p>BoardCalls reserves the right to remove content and take action against accounts that violate these conduct rules.</p>
        </section>

        <section class="legal-section"><h2>5. Chat, Calls, and User Content</h2>
          <p>BoardCalls allows users to communicate through match chat and direct messaging, and through audio and optional video calls during matches.</p>
          <p>You are solely responsible for the content you send or share through the Service. You must not share private or sensitive personal information in chat messages, calls, or your public profile.</p>
          <p>BoardCalls does not permanently record or store the audio or video content of calls. However, other participants in a call may independently record communications where their local technology and law allow. BoardCalls cannot prevent or control such independent recording.</p>
          <p>BoardCalls may monitor, review, or moderate chat messages and other content to enforce these Terms and applicable laws. We do not monitor all communications, but we may take action on content that is reported to us or that we otherwise become aware of.</p>
        </section>

        <section class="legal-section"><h2>6. License to Your Content</h2>
          <p>You retain ownership of the content you submit to BoardCalls, including chat messages, profile information, and any other user-generated content. By submitting content, you grant BoardCalls a limited, non-exclusive, worldwide license to host, store, display, transmit, moderate, and back up your content as necessary to operate and provide the Service. This license ends when you delete your content or close your account, except to the extent that copies are retained for legal, security, or operational purposes.</p>
          <p>BoardCalls does not claim ownership of your content and does not use it for purposes unrelated to the Service.</p>
        </section>

        <section class="legal-section"><h2>7. Intellectual Property</h2>
          <p>The BoardCalls name, brand, logo, software, website design, and related materials are the property of BoardCalls or its licensors. You may not use BoardCalls branding without permission.</p>
          <p>If you believe that content on BoardCalls infringes your copyright, you may contact BoardCalls to report it. BoardCalls will review and respond to copyright notices as appropriate.</p>
        </section>

        <section class="legal-section"><h2>8. Availability and Changes</h2>
          <p>BoardCalls may update, modify, or discontinue the Service or any feature at any time. Maintenance, upgrades, or other factors may cause interruptions. BoardCalls does not guarantee uninterrupted or error-free operation of the Service.</p>
          <p>Nothing in these Terms limits any consumer rights that cannot lawfully be excluded under applicable law.</p>
        </section>

        <section class="legal-section"><h2>9. Enforcement and Appeals</h2>
          <p>BoardCalls may restrict access to the Service or suspend or close accounts for violations of these Terms, security concerns, or legal requirements. Where practical and consistent with user safety and security, we will provide notice and an opportunity to address the issue before taking permanent action.</p>
          <p>If your account has been restricted and you believe the action was taken in error, you may contact BoardCalls to request a review. Urgent security actions, such as suspending a compromised account, may be taken before notice is possible.</p>
        </section>

        <section class="legal-section"><h2>10. Account Closure</h2>
          <p>You may stop using BoardCalls at any time. To request deletion of your account, contact BoardCalls at ${emailLink}. Account deletion is handled manually.</p>
          <p>When an account is deleted, BoardCalls will remove or anonymize personal data where possible. Some information, such as game records needed to maintain historical ratings and game integrity, may be retained in anonymized form. Data that must be retained for legal compliance, security, or fraud prevention will be kept as required by law.</p>
          <p>Sections of these Terms that by their nature should survive termination — including disclaimers, limitations of liability, and governing law — will continue to apply after your account is closed.</p>
        </section>

        <section class="legal-section"><h2>11. Disclaimers and Liability</h2>
          <p>The Service is provided on an "as is" and "as available" basis. BoardCalls does not make any warranties about the completeness, reliability, or availability of the Service, to the extent permitted by applicable law.</p>
          <p>Nothing in these Terms excludes or limits any liability that cannot lawfully be excluded or limited under applicable law, including liability for death or personal injury caused by negligence, fraud, or any other liability that cannot be excluded by law.</p>
          <p>To the maximum extent permitted by law, BoardCalls’ total liability for any claim arising from or related to these Terms or the Service will not exceed the amount you have paid to BoardCalls in the 12 months before the claim. Since the Service is free, this means liability is limited to the minimum permitted by applicable law.</p>
        </section>

        <section class="legal-section"><h2>12. Governing Law and Disputes</h2>
          <p>These Terms are governed by the laws of the country where BoardCalls is established. Contact BoardCalls for the applicable jurisdiction.</p>
          <p>Nothing in this section limits your right to bring proceedings in your local courts where mandatory consumer-protection laws give you that right. If you are a consumer resident in the European Union or other jurisdiction with mandatory protections, you retain all protections that cannot be waived.</p>
        </section>

        <section class="legal-section"><h2>13. Changes to These Terms</h2>
          <p>BoardCalls may update these Terms from time to time. When changes are made, the "Last updated" date at the top of this page will be revised.</p>
          <p>If the changes are significant, BoardCalls will notify users through the Service or by other reasonable means. Continued use of BoardCalls after changes take effect indicates acceptance of the updated Terms, where this is permitted by law. If you do not agree to the changes, you should stop using the Service.</p>
        </section>

        <section class="legal-section"><h2>14. Contact</h2>
          <p>If you have questions about these Terms, please contact:</p>
          <p><strong>BoardCalls Support</strong><br>Email: ${emailLink}<br>Website: <a href="https://boardcalls.com/">https://boardcalls.com</a></p>
        </section>

      </article>
    </main>
    <footer class="legal-footer"><span>© 2026 BoardCalls</span><a href="/terms-of-play" data-route="termsOfPlay">Terms of Play</a><a href="/privacy-policy" data-route="privacyPolicy">Privacy Policy</a><a href="/cookies" data-route="cookieNotice">Cookie Notice</a></footer>
  </div>`;
}

function cookieNoticeView() {
  return `<div class="legal-page">
    ${legalHeader()}
    <main class="legal-main">
      <section class="legal-hero">
        <div class="eyebrow">${t("legal.cookies", "Cookies & Storage")}</div>
        <h1>${t("legal.cookieNotice", "Cookie notice")}</h1>
        <p>${t("legal.cookieSubtitle", "How BoardCalls uses cookies and browser storage")}</p>
        <span class="legal-updated">${t("legal.lastUpdated", "Last updated")}: July 31, 2026</span>
      </section>
      <article class="legal-content">
        <p>This Cookie Notice explains how BoardCalls uses cookies and browser storage to provide and improve our Service.</p>

        <section class="legal-section"><h2>1. What Are Cookies?</h2>
          <p>Cookies are small text files stored by your web browser when you visit a website. They help websites remember information about your visit, such as your login status and preferences.</p>
        </section>

        <section class="legal-section"><h2>2. How BoardCalls Uses Cookies</h2>
          <p>BoardCalls uses cookies to provide essential functionality and improve your experience on our platform.</p>
          <h3>Essential Cookies</h3>
          <p>These cookies are necessary for the Service to function properly. They cannot be disabled without breaking core functionality.</p>
          ${policyList([
            "<strong>Authentication:</strong> Keeps you logged in to your account",
            "<strong>Session management:</strong> Maintains your active session while playing",
            "<strong>Security:</strong> Protects against unauthorized access and security threats",
            "<strong>CSRF protection:</strong> Prevents cross-site request forgery attacks"
          ])}
          <p>Without these cookies, you would not be able to log in, play games, or use most features of BoardCalls.</p>
        </section>

        <section class="legal-section"><h2>3. Browser Local Storage</h2>
          <p>In addition to cookies, BoardCalls uses browser local storage to remember your preferences and settings.</p>
          <h3>Functional Storage</h3>
          <p>Local storage helps us remember your choices so you don't have to set them every time you visit:</p>
          ${policyList([
            "Theme preference (light mode or dark mode)",
            "Chess board appearance and colors",
            "Language preference",
            "User interface settings",
            "Other application preferences"
          ])}
          <p>These preferences are stored locally in your browser. Some preferences may be sent to our servers to enable account-wide sync if you use BoardCalls on multiple devices.</p>
        </section>

        <section class="legal-section"><h2>4. What We Don't Use Cookies For</h2>
          <p>BoardCalls is committed to respecting your privacy. We do not use cookies or local storage to:</p>
          ${policyList([
            "Record audio or video calls",
            "Track your browsing activity on other websites",
            "Show you targeted advertising",
            "Sell your data to third parties",
            "Build advertising profiles"
          ])}
        </section>

        <section class="legal-section"><h2>5. Analytics and Tracking</h2>
          <p>BoardCalls currently does not use analytics cookies or third-party tracking tools.</p>
          <p>If we add analytics tools in the future to help us understand how users interact with the Service and improve performance, we will:</p>
          ${policyList([
            "Update this Cookie Notice",
            "Update our Privacy Policy",
            "Implement appropriate cookie consent mechanisms where required by law",
            "Provide you with clear information about what analytics data is collected"
          ])}
        </section>

        <section class="legal-section"><h2>6. Managing Cookies</h2>
          <p>You can control and manage cookies through your browser settings:</p>
          ${policyList([
            "<strong>Block all cookies:</strong> You can set your browser to refuse all cookies, but this will prevent you from using BoardCalls",
            "<strong>Delete cookies:</strong> You can delete cookies already stored on your device, but you will be logged out and your preferences will be reset",
            "<strong>Clear local storage:</strong> You can clear browser local storage through your browser's developer tools or privacy settings"
          ])}
          <p>Most browsers provide help documentation on how to manage cookies and storage. Visit your browser's support website for instructions.</p>
        </section>

        <section class="legal-section"><h2>7. Third-Party Cookies</h2>
          <p>BoardCalls may use third-party services that set their own cookies, such as:</p>
          ${policyList([
            "<strong>Authentication providers:</strong> Google authentication services may set cookies when you use OAuth login",
            "<strong>Content delivery:</strong> Services that help deliver the website content quickly and reliably"
          ])}
          <p>These third parties have their own privacy policies and cookie practices. We recommend reviewing their policies to understand how they use cookies.</p>
        </section>

        <section class="legal-section"><h2>8. Updates to This Notice</h2>
          <p>We may update this Cookie Notice from time to time to reflect changes in our practices or legal requirements.</p>
          <p>When we make significant changes, we will update the "Last updated" date at the top of this page.</p>
        </section>

        <section class="legal-section"><h2>9. Questions?</h2>
          <p>If you have questions about how BoardCalls uses cookies or browser storage, please contact us:</p>
          <p><strong>Privacy Contact:</strong> <a href="mailto:privacy@boardcalls.com">privacy@boardcalls.com</a></p>
          <p><strong>More Information:</strong> <a href="/privacy-policy" data-route="privacyPolicy">Read our full Privacy Policy</a></p>
        </section>
      </article>
    </main>
    <footer class="legal-footer"><span>© 2026 BoardCalls</span><a href="/terms-of-play" data-route="termsOfPlay">Terms of Play</a><a href="/privacy-policy" data-route="privacyPolicy">Privacy Policy</a><a href="/cookies" data-route="cookieNotice">Cookie Notice</a></footer>
  </div>`;
}

function loginView() {
  return `<main class="auth-page">${authVisual()}${publicAppearanceControlsHTML()}<section class="auth-side">
    <button class="btn btn-ghost btn-sm back-button" data-view="welcome">${icon("chevronLeft",16)} ${t("common.back", "Back")}</button>
    <form class="auth-card stack" id="login-form">
      ${authFeedback()}
      <div><div class="eyebrow">${t("login.eyebrow", "Welcome back")}</div><h2>${t("login.title", "Ready for your next game?")}</h2><p class="lead">${t("login.body", "Log in with the email you used to create your account.")}</p></div>
      <div class="field"><label for="login-email">${t("auth.email")}</label><div class="input-wrap"><span class="field-icon">${icon("mail",18)}</span><input id="login-email" name="email" type="email" autocomplete="email" placeholder="you@example.com" required></div></div>
      <div class="field"><div class="row between"><label for="login-password">${t("auth.password")}</label><button class="link-button" type="button" data-action="forgot">${t("login.forgot", "Forgot password?")}</button></div>${passwordInput({ id: "login-password", autocomplete: "current-password", placeholder: t("auth.password", "Password") })}</div>
      <label class="check-row"><input name="remember" type="checkbox"> ${t("login.remember", "Remember me on this device")}</label>
      <button class="btn btn-primary wide" type="submit" ${state.authBusy ? "disabled" : ""}>${state.authBusy ? t("login.logging", "Logging in…") : `${t("auth.login")} ${icon("arrow",18)}`}</button>
      <div class="oauth-buttons">${oauthButtonsHTML()}</div>
      <p class="auth-foot">${t("login.new", "New to BoardCalls?")} <button class="link-button" type="button" data-view="signup">${t("auth.createAccount")}</button></p>
    </form>
  </section></main>`;
}

function forgotPasswordView() {
  return `<main class="auth-page">${authVisual()}${publicAppearanceControlsHTML()}<section class="auth-side">
    <button class="btn btn-ghost btn-sm back-button" data-view="login">${icon("chevronLeft",16)} ${t("common.back", "Back")}</button>
    <form class="auth-card stack" id="forgot-form">
      <div><div class="eyebrow">${t("recovery.title", "Account recovery")}</div><h2>${t("login.forgot", "Reset your password")}</h2><p class="lead">${t("recovery.body", "We’ll email a secure 4-digit code if an account uses this address.")}</p></div>
      ${authFeedback()}
      <div class="field"><label for="forgot-email">${t("auth.email")}</label><div class="input-wrap"><span class="field-icon">${icon("mail",18)}</span><input id="forgot-email" name="email" type="email" autocomplete="email" value="${escapeHTML(state.passwordResetEmail)}" required></div></div>
      <button class="btn btn-primary wide" type="submit" ${state.authBusy ? "disabled" : ""}>${state.authBusy ? t("auth.sending", "Sending…") : t("recovery.sendCode", "Send reset code")}</button>
    </form>
  </section></main>`;
}

function resetPasswordView() {
  if (state.passwordResetStep === "success") return `<main class="auth-page">${authVisual()}${publicAppearanceControlsHTML()}<section class="auth-side">
    <section class="auth-card stack recovery-success"><span class="recovery-success-icon">${icon("check",28)}</span><div><div class="eyebrow">${t("reset.passwordUpdated", "Password updated")}</div><h2>${t("reset.readyToPlay", "You're ready to play")}</h2><p class="lead">${t("reset.passwordUpdatedSuccess", "Your BoardCalls password was updated successfully. Log in with your new password.")}</p></div><button class="btn btn-primary wide" data-view="login">${t("reset.backToLogin", "Back to login")} ${icon("arrow",18)}</button></section>
  </section></main>`;
  if (state.passwordResetStep === "password") return `<main class="auth-page">${authVisual()}${publicAppearanceControlsHTML()}<section class="auth-side">
    <button class="btn btn-ghost btn-sm back-button" data-view="forgot">${icon("chevronLeft",16)} ${t("reset.startOver", "Start over")}</button>
    <form class="auth-card stack" id="reset-password-form">
      <div><div class="eyebrow">${t("reset.codeConfirmed", "Code confirmed")}</div><h2>${t("reset.createNewPassword", "Create a new password")}</h2><p class="lead">${t("reset.securityNote", "Use at least 8 characters. Your other signed-in sessions will be ended for security.")}</p></div>
      ${authFeedback()}
      <div class="field"><label for="reset-password">${t("recovery.newPassword", "New password")}</label>${passwordInput({ id: "reset-password", autocomplete: "new-password", placeholder: t("signup.passwordHint", "At least 8 characters"), minlength: 8 })}</div>
      <button class="btn btn-primary wide" type="submit" ${state.authBusy ? "disabled" : ""}>${state.authBusy ? t("reset.updating", "Updating…") : t("reset.setPassword", "Set new password")}</button>
    </form>
  </section></main>`;
  const resetCooldown = cooldownSeconds("passwordResetCooldownUntil");
  return `<main class="auth-page">${authVisual()}${publicAppearanceControlsHTML()}<section class="auth-side">
    <button class="btn btn-ghost btn-sm back-button" data-view="forgot">${icon("chevronLeft",16)} ${t("reset.back", "Back")}</button>
    <form class="auth-card stack" id="reset-code-form">
      <div><div class="eyebrow">${t("reset.checkYourEmail", "Check your email")}</div><h2>${t("reset.enterCode", "Enter your 4-digit code")}</h2><p class="lead">Enter the password reset code sent to ${escapeHTML(state.passwordResetEmail)}. ${t("reset.expiresIn10Min", "It expires in 10 minutes.")}</p></div>
      ${authFeedback()}
      <div class="field"><label for="reset-code">${t("reset.passwordResetCode", "Password reset code")}</label><input id="reset-code" name="code" class="code-input" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{4}" maxlength="4" placeholder="0000" required></div>
      <button class="btn btn-primary wide" type="submit" ${state.authBusy ? "disabled" : ""}>${state.authBusy ? t("reset.checking", "Checking…") : t("common.continue", "Continue")}</button>
      <div class="recovery-actions"><span>${t("reset.didntReceive", "Didn\u2019t receive it?")}</span><button class="link-button" type="button" data-action="resend-reset-code" ${resetCooldown ? "disabled" : ""}>${resetCooldown ? t("reset.resendIn", "Resend in {seconds}s", { seconds: resetCooldown }) : t("reset.resendCode", "Resend Code")}</button></div>
    </form>
  </section></main>`;
}

function validateUsername(value, role = null) {
  const name = normalizeUsernameInput(value).toLowerCase();
  const letters = (name.match(/[a-z]/gi) || []).length;
  const adjacency = /\._|_\./.test(name);
  const allowed = !name || USERNAME_ALLOWED_PATTERN.test(name);
  const offensive = BLOCKED_USERNAME_FRAGMENTS.some(word => name.includes(word));
  const isAdmin = role === "admin" || role === "owner";
  return {
    letters: isAdmin ? letters >= 1 : letters >= 3,
    notNumbers: !/^\d+$/.test(name) && name.length > 0,
    adjacency: !adjacency,
    allowed,
    length: isAdmin ? (name.length >= 1 && name.length <= USERNAME_MAX_LENGTH) : (name.length >= 3 && name.length <= USERNAME_MAX_LENGTH),
    respectful: !offensive,
    valid: (isAdmin ? letters >= 1 : letters >= 3) && !/^\d+$/.test(name) && !adjacency && allowed && (isAdmin ? name.length >= 1 : name.length >= 3) && name.length <= USERNAME_MAX_LENGTH && !offensive
  };
}

function usernameView() {
  const value = state.usernameDraft;
  const rules = validateUsername(value);
  const rule = (ok, label) => `<span class="rule ${value ? (ok ? "ok" : "bad") : ""}">${icon(ok && value ? "check" : "more", 12)} ${label}</span>`;
  return `<main class="auth-page">${authVisual()}${publicAppearanceControlsHTML()}<section class="auth-side">
    <form class="auth-card" id="username-form">
      <div class="eyebrow">${t("username.oneLastThing", "One last thing")}</div><h2>${t("username.chooseName", "Choose your player name")}</h2><p class="lead">${t("username.howTheyFindYou", "This is how opponents and friends will find you. You can change it later.")}</p>
      <div class="username-preview">${avatar(value || t("username.newPlayer", "New player"))}<div><strong>${escapeHTML(value || t("username.yourUsername", "Your username"))}</strong><div class="muted" style="font-size:11px">${t("username.startingRating", "Starting rating \u00b7 {rating}", { rating: STARTING_RATING })}</div></div></div>
      <div class="field"><label for="username">${t("username.label", "Username")}</label><div class="input-wrap"><span class="field-icon">${icon("at",18)}</span><input id="username" class="${value && !rules.valid ? "input-error" : ""}" name="username" value="${escapeHTML(value)}" maxlength="20" autocomplete="username" placeholder="${t("username.placeholder", "e.g. mok_a")}" required></div>${value && !rules.valid ? `<span class="field-error">${t("username.doesntMeetReqs", "That username doesn't meet the requirements below.")}</span>` : `<span class="field-hint">${t("username.uniqueRespectful", "Usernames are unique and checked for respectful play.")}</span>`}</div>
      <div class="rule-list">${rule(rules.letters,t("username.atLeast3Letters", "At least 3 letters"))}${rule(rules.notNumbers,t("username.notOnlyNumbers", "Not only numbers"))}${rule(rules.adjacency,t("username.noDotUnderscore", "No ._ or _."))}${rule(rules.allowed,t("username.lettersNumbers", "Letters, numbers, _ or ."))}${rule(rules.length,t("username.chars3to20", "3\u201320 characters"))}${rule(rules.respectful,t("username.respectfulLanguage", "Respectful language"))}</div>
      <button class="btn btn-primary wide" style="margin-top:22px" type="submit" ${rules.valid ? "" : "disabled"}>${t("username.enterBoardCalls", "Enter BoardCalls")} ${icon("arrow",18)}</button>
      <p class="terms">${t("username.chooseThoughtfully", "Choose thoughtfully. Your username is always subject to community guidelines.")}</p>
    </form>
  </section></main>`;
}

const navItems = [
  ["home", "home", "Home"], ["gameSetup", "play", "Play"], ["friends", "users", "Friends"],
  ["practice", "book", "Practice"], ["profile", "user", "Profile"], ["settings", "settings", "Settings"]
];

const navTranslationKeys = { home: "nav.home", gameSetup: "nav.play", friends: "nav.friends", practice: "nav.practice", profile: "nav.profile", settings: "nav.settings" };
function navLabel(view, fallback) { return navTranslationKeys[view] ? t(navTranslationKeys[view], fallback) : fallback; }

function pageMeta() {
  const data = {
    home: [`${t("home.greeting", "Good afternoon")}, ${state.user.username}`, t("home.readyNext", "Ready to make your next move?")], gameSetup: [t("nav.play", "Play"), t("home.readyNext", "Ready to make your next move?")],
    game: state.setup.type === "practice" ? ["Practice game", `${state.practice.bot?.name || "BoardCalls Bot"} · No rating impact`] : [t("game.liveMatch", "Live match"), "Ranked rapid · Fair-play monitored"], review: [t("game.review", "Game review"), "Replay the game and learn from every move"],
    friends: [t("nav.friends", "Friends"), t("friends.add", "Add friend")], practice: [`BoardCalls ${t("nav.practice", "Practice")}`, t("nav.practice", "Practice")],
    profile: [state.user.username, t("profile.history", "Your rating, results, and progress")], publicProfile: [state.publicProfile?.username || t("nav.profile", "Profile"), t("nav.profile", "Profile")], settings: [t("nav.settings", "Settings"), t("nav.settings", "Manage your BoardCalls experience")],
    admin: ["Moderation", "Secure BoardCalls owner and admin controls"]
  };
  return data[state.view] || ["BoardCalls", "Play. Talk. Improve."];
}

function activeNav(view) {
  if (["game", "review"].includes(state.view)) return view === (state.setup.type === "practice" ? "practice" : "gameSetup");
  return state.view === view;
}

function challengeDetailsHTML(challenge) {
  return `${challenge.settings.minutes} ${t("challenge.minutes", "minutes")} · ${challenge.settings.mode === "call" ? t("challenge.call", "Call Mode") : t("challenge.chat", "Chat Only")} · ${challenge.settings.rated ? t("challenge.rated", "Rated") : t("challenge.casual", "Casual")}`;
}

function incomingChallengeAlertHTML() {
  const challenge = state.challenges.find(candidate => candidate.direction === "incoming");
  if (!challenge) return "";
  const username = challenge.player?.username || "Player";
  return `<aside class="challenge-alert" role="alert" aria-live="assertive"><div class="challenge-alert-player">${profileAvatar(username,"",challenge.player?.avatar)}<div><strong>${t("challenge.received", "{username} challenged you to a game", { username })}</strong><span>${challengeDetailsHTML(challenge)}</span></div></div><div class="challenge-alert-actions"><button class="btn btn-light btn-sm" data-action="view-challenge">${t("challenge.view", "View challenge")}</button><button class="btn btn-light btn-sm" data-action="challenge-response" data-challenge-id="${challenge.id}" data-response="decline">${t("common.decline", "Decline")}</button><button class="btn btn-primary btn-sm" data-action="challenge-response" data-challenge-id="${challenge.id}" data-response="accept">${t("common.accept", "Accept")}</button></div></aside>`;
}

function shell(content) {
  const [title, subtitle] = pageMeta();
  const localizedNavItems = navItems.map(([view, iconName, label]) => [view, iconName, navLabel(view, label)]);
  const visibleNavItems = ["admin", "owner"].includes(state.user.role) ? [...localizedNavItems, ["admin", "shield", t("shell.moderation", "Moderation")]] : localizedNavItems;
  const mobileNavItems = localizedNavItems.filter(([view]) => ["home", "gameSetup", "friends", "profile"].includes(view));
  const mobileMoreActive = ["practice", "settings", "admin"].includes(state.view) || state.modal === "mobile-menu";
  return `<div class="app-shell ${state.view === "game" ? "is-game-view" : ""}">
    <aside class="sidebar">
      <button class="brand" data-view="home" aria-label="${t("shell.boardCallsHome", "BoardCalls home")}">${brandMark()}<span class="brand-name">Board<i>Calls</i></span></button>
      <nav class="nav-list" aria-label="Main navigation">${visibleNavItems.map(([view, ico, label]) => `<button class="nav-item ${activeNav(view) ? "active" : ""}" aria-label="${label}" data-view="${view}">${icon(ico,19)}<span>${label}</span>${view === "friends" && state.chatUnread ? `<b class="nav-unread">${Math.min(99,state.chatUnread)}</b>` : ""}</button>`).join("")}</nav>
      <div class="nav-spacer"></div>
      <div class="sidebar-rating"><small>${t("profile.rating", "Rating")}</small><strong>${state.user.rating.toLocaleString()}</strong><div class="rating-progress"><span></span></div></div>
    </aside>
    <header class="app-topbar"><div class="page-title"><h1>${escapeHTML(title)}${state.view === "home" ? ownerBadge(state.user.role) : ""}</h1><p>${escapeHTML(subtitle)}</p></div><div class="top-actions"><span class="online-dot" title="${t("shell.online", "Online")}"></span>${themeToggleHTML()}<button class="btn btn-light btn-icon notification-bell" data-action="notifications" aria-label="${t("shell.notifications", "Notifications")}">${icon("bell",18)}${state.unreadNotifications ? `<span>${Math.min(99,state.unreadNotifications)}</span>` : ""}</button><button class="btn btn-light btn-sm desktop-only" data-view="profile">${avatar(state.user.username)} ${identityLabel(state.user.username, state.user.role)}</button></div></header>
    <main class="content ${state.view === "game" ? "game-content" : ""}">${content}</main>${incomingChallengeAlertHTML()}
    <nav class="mobile-nav" aria-label="Mobile navigation">${mobileNavItems.map(([view, ico, label]) => `<button class="${activeNav(view) ? "active" : ""}" aria-label="${label}" data-view="${view}">${icon(ico,18)}<span>${label}</span>${view === "friends" && state.chatUnread ? `<b class="mobile-nav-badge">${Math.min(99,state.chatUnread)}</b>` : ""}</button>`).join("")}<button class="${mobileMoreActive ? "active" : ""}" aria-label="${t("common.more", "More")}" data-action="open-mobile-menu">${icon("more",18)}<span>${t("common.more", "More")}</span>${state.unreadNotifications ? `<b class="mobile-nav-badge">${Math.min(99,state.unreadNotifications)}</b>` : ""}</button></nav>
  </div>${state.modal ? modalView() : ""}${state.resultVisible ? resultOverlay() : ""}`;
}

function homeView() {
  const onlineFriends = state.friends.filter(friend => friend.online);
  const finishedGames = state.user.wins + state.user.losses;
  const winRate = finishedGames ? Math.round((state.user.wins / finishedGames) * 100) : 0;
  const friendSummary = state.friends.length
    ? `${state.friends.length} ${t("nav.friends", "friends")} · ${onlineFriends.length} ${t("common.online", "online")}`
    : `0 ${t("nav.friends", "friends")}`;
  const friendRows = onlineFriends.length
    ? onlineFriends.slice(0, 2).map(friend => `<div class="friend-row">${profileAvatar(friend.username, "", friend.avatar)}<span class="status online"></span><div class="grow">${profileName(friend.username)}<div class="muted" style="font-size:10px">${friend.rating} · ${t("common.online", "Online")}</div></div><button class="btn btn-light btn-sm" data-profile="${escapeHTML(friend.username)}">${t("nav.profile", "Profile")}</button></div>`).join("")
    : `<div class="empty-state" style="padding:22px 10px">${icon("users",28)}<h3 style="margin:10px 0 4px;color:var(--ink)">${t("nav.friends", "Friends")}</h3><p>${t("friends.add", "Add a registered player by username.")}</p><button class="btn btn-light btn-sm" data-view="friends">${state.friends.length ? t("nav.friends", "Friends") : t("friends.add", "Add friend")}</button></div>`;
  return shell(`<section class="home-hero">
    <div class="home-hero-copy"><div class="eyebrow" style="color:#f2aaa6">${t("home.boardReady", "Your board is ready")}</div><h2>${t("home.heroTitle", "Every great game starts with a call.")}</h2><p>${t("home.heroBody", "Match with a player near your rating, choose chat or call mode, and make the first move.")}</p><div class="hero-quick-actions"><button class="btn btn-primary" data-action="quick-match">${icon("swords",18)} ${t("nav.play", "Play online")}</button><button class="btn btn-light" data-action="friend-setup">${icon("users",18)} ${t("nav.friends", "Play with a friend")}</button></div></div>${miniBoard()}
  </section>
  <div class="home-grid">
    <div class="stack">
      <section class="card card-pad"><div class="section-head"><div><h2>${t("nav.play", "Play")}</h2><p class="muted">${t("home.heroBody", "Choose how you want to play.")}</p></div></div><div class="play-modes">
        <button class="play-mode" data-action="quick-match"><span class="play-mode-icon">${icon("globe",22)}</span><h3>${t("nav.play", "Play")} · ${t("common.online", "Online")}</h3><p>${t("home.readyNext", "Ready for your next move?")}</p></button>
        <button class="play-mode" data-action="friend-setup"><span class="play-mode-icon">${icon("users",22)}</span><h3>${t("challenge.friend", "Challenge Friend")}</h3><p>${t("nav.friends", "Friends")}</p></button>
      </div></section>
      <section class="card card-pad"><div class="section-head"><div><h3>${t("profile.history", "Match history")}</h3><p class="muted">BoardCalls</p></div><button class="link-button" data-view="profile">${t("common.more", "More")}</button></div>
        ${gameHistoryRows(state.recentGames.slice(0, 3), { compact: true })}
      </section>
    </div>
    <aside class="stack">
      <section class="card card-pad"><div class="section-head"><div><h3>${t("profile.history", "Match history")}</h3><p class="muted">BoardCalls</p></div><span class="badge">${state.recentGames.length}</span></div><div class="stats-row"><div class="stat"><small>${t("profile.rating", "Rating")}</small><strong>${state.user.rating}</strong></div><div class="stat"><small>${t("profile.wins", "Wins")}</small><strong>${state.user.wins}</strong></div><div class="stat"><small>${t("profile.games", "Games")}</small><strong>${finishedGames}</strong></div></div></section>
      <section class="card daily-lesson"><div class="lesson-art">${icon("play",32)}</div><div class="card-pad"><span class="badge orange">${t("nav.practice", "Practice")}</span><h3 style="margin:12px 0 5px">${t("nav.practice", "Practice")}</h3><p class="muted" style="font-size:12px">${t("practice.unlimited", "Unlimited time")}</p><button class="btn btn-dark wide btn-sm" data-view="practice">${t("nav.practice", "Practice")}</button></div></section>
      <section class="card card-pad"><div class="section-head"><div><h3>${t("nav.friends", "Friends")}</h3><p class="muted">${friendSummary}</p></div><button class="link-button" data-view="friends">${t("common.more", "More")}</button></div>${friendRows}</section>
    </aside>
  </div>`);
}

function setupView() {
  const modeDescriptions = {
    chat: [t("setup.chatLabel", t("game.chatOnly","Chat only")), t("setup.chatOnlyDesc", "Play with text chat. No audio and no video.")],
    call: [t("setup.callLabel", "Call mode"), t("setup.callModeDesc", "Voice is included. Camera and mic can be toggled anytime.")]
  };
  return shell(`<div class="setup-layout">
    <section class="card setup-card stack" style="gap:30px">
      <div><div class="eyebrow">${t("setup.step1Game", "1 · Game")}</div><div class="section-head"><div><h2>${t("setup.whoPlaying", "Who are you playing?")}</h2><p class="muted">${t("setup.whoPlayingDesc", "Rated matchmaking or a relaxed private game.")}</p></div></div><div class="choice-grid">
        <button class="choice-card ${state.setup.type === "online" ? "selected" : ""}" data-setup-type="online"><span class="choice-check">${icon("check",13)}</span><span class="choice-icon">${icon("globe",23)}</span><h3>${t("setup.competitiveOnline", "Competitive online")}</h3><p>${t("setup.competitiveOnlineDesc", "Match with a similarly rated player. Rating changes apply.")}</p></button>
        <button class="choice-card ${state.setup.type === "friend" ? "selected" : ""}" data-setup-type="friend"><span class="choice-check">${icon("check",13)}</span><span class="choice-icon">${icon("users",23)}</span><h3>${t("setup.playFriend", "Play with a friend")}</h3><p>${t("setup.playFriendDesc", "Invite a friend or share a private game link.")}</p></button>
      </div></div>
      <div><div class="eyebrow">${t("setup.step2Comm", "2 · Communication")}</div><div class="section-head"><div><h2>${t("setup.howConnect", "How do you want to connect?")}</h2><p class="muted">${t("setup.howConnectDesc", "Choose before the match. Call settings stay in your control.")}</p></div></div><div class="choice-grid">
        <button class="choice-card ${state.setup.mode === "chat" ? "selected" : ""}" data-setup-mode="chat"><span class="choice-check">${icon("check",13)}</span><span class="choice-icon">${icon("message",23)}</span><h3>${t("setup.chatOnly", t("game.chatOnly","Chat only"))}</h3><p>${t("setup.chatOnlyDesc", "Play with text chat. No audio and no video.")}</p></button>
        <button class="choice-card ${state.setup.mode === "call" ? "selected" : ""}" data-setup-mode="call"><span class="choice-check">${icon("check",13)}</span><span class="choice-icon">${icon("phone",23)}</span><h3>${t("setup.callMode", "Call mode")}</h3><p>${t("setup.callModeDesc", "Voice is included. Camera and mic can be toggled anytime.")}</p></button>
      </div></div>
      <div><div class="eyebrow">${t("setup.step3Time", "3 · Time control")}</div><div class="section-head"><div><h2>${t("setup.choosePace", "Choose your pace")}</h2><p class="muted">${t("setup.choosePaceDesc", "Each player gets the selected amount of time.")}</p></div></div><div class="time-grid">
        ${[[1,t("setup.bullet","Bullet")],[3,t("setup.blitz","Blitz")],[5,t("setup.blitz","Blitz")],[10,t("setup.rapid","Rapid")],["custom",t("setup.custom","Custom")]].map(([value,label]) => `<button class="time-choice ${state.setup.minutes === value ? "selected" : ""}" data-time="${value}">${value === "custom" ? icon("settings",18) : `${value} ${t("setup.minutes","min")}`}<small>${label}</small></button>`).join("")}
      </div>${state.setup.minutes === "custom" ? `<div class="field" style="margin-top:12px"><label for="custom-time">${t("setup.minutesPerPlayer", "Minutes per player")}</label><input id="custom-time" type="number" min="1" max="60" value="${state.setup.custom}"></div>` : ""}</div>
    </section>
    <aside class="card setup-summary"><div class="section-head"><div><div class="eyebrow">${t("setup.matchSummary", "Match summary")}</div><h3>${t("setup.readyWhenYouAre", "Ready when you are")}</h3></div></div>
      <div class="summary-line"><span>${t("setup.gameType", "Game type")}</span><strong>${state.setup.type === "online" ? t("setup.ratedOnline", "Rated online") : t("setup.privateFriend", "Private friend game")}</strong></div>
      <div class="summary-line"><span>${t("setup.communication", "Communication")}</span><strong>${modeDescriptions[state.setup.mode][0]}</strong></div>
      <div class="summary-line"><span>${t("setup.time", "Time")}</span><strong>${state.setup.minutes === "custom" ? state.setup.custom : state.setup.minutes} ${t("setup.minutes", "minutes")}</strong></div>
      <div class="summary-line"><span>${t("setup.color", "Color")}</span><strong>${t("setup.assignedRandomly", "Assigned randomly")}</strong></div>
      <div class="privacy-note">${icon("shield",17)}<span>${state.setup.mode === "call" ? t("setup.callPrivacyNote", "Your camera starts off. You choose when to turn it on.") : t("setup.chatPrivacyNote", "Chat is moderated to keep games respectful.")}</span></div>
      <button class="btn btn-primary wide" data-action="${state.setup.type === "online" ? "start-match" : "open-private-invite"}">${state.setup.type === "online" ? `${icon("search",18)} ${t("setup.findRealPlayer", "Find a real player")}` : `${icon("users",18)} ${t("challenge.friend", "Challenge Friend")}`}</button>
      <button class="btn btn-ghost wide btn-sm" data-view="home">${t("setup.cancel", "Cancel")}</button>
    </aside>
  </div>${state.matchmaking ? matchmakingOverlay() : ""}`);
}

function matchmakingOverlay() {
  return `<div class="matchmaking"><div class="matchmaking-card">
    <div class="radar">${icon("search",34)}</div>
    <div class="matchmaking-avatars">${avatar(state.user.username, "lg")}${avatar(t("setup.registeredPlayer", "Registered player"), "lg dark", null)}</div>
    <h2>${t("setup.waitingForPlayer", "Waiting for a real player…")}</h2>
    <p class="muted">${t("setup.searchingFor", "Searching for a signed-in BoardCalls member who chose the same {n}-minute game.", { n: state.setup.minutes === "custom" ? state.setup.custom : state.setup.minutes })}</p>
    <div class="row" style="justify-content:center"><span class="spinner" style="border-color:var(--accent-soft);border-top-color:var(--accent-primary)"></span><small class="muted">${t("setup.noComputerAdded", "No computer opponent will be added")}</small></div>
    <button class="btn btn-ghost btn-sm" data-action="cancel-match">${t("setup.cancel", "Cancel")}</button>
  </div></div>`;
}

function formatClock(total) {
  const safe = Math.max(0, Math.ceil(total));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function visibleClock(color) {
  if (!state.game) return 0;
  if (state.game.status !== "active" || state.game.turn !== color || !state.clockSync?.turnDeadlineAt) {
    return state.game.clocks[color];
  }
  const serverNow = Date.now() + state.clockSync.offsetMs;
  return Math.max(0, (state.clockSync.turnDeadlineAt - serverNow) / 1000);
}

function opponent() { return state.opponent || { username: t("game.opponent","Opponent"), avatar: null, rating: "—" }; }

function chessPieceHTML(roleOrType, color = "w", extraClass = "") {
  const role = PIECE_ROLE_NAMES[roleOrType] || roleOrType;
  const colorName = color === "b" || color === "black" ? "black" : "white";
  return `<span class="chess-piece-icon ${role} ${colorName} ${extraClass}" aria-hidden="true"></span>`;
}

function playerRow(color, isOpponent = false) {
  const data = isOpponent ? opponent() : state.user;
  const game = state.game;
  const active = game?.turn === color && game.status === "active";
  const caps = capturedPieces(game.history)[color];
  return `<div class="card player-card" data-player-color="${color}">
    ${isOpponent && state.setup.type !== "practice" ? profileAvatar(data.username, "dark", data.avatar) : avatar(data.username, isOpponent ? "dark" : "", data.avatar)}
    <div class="player-meta"><strong>${profileName(data.username, "", data.role, data.countryCode)} ${!isOpponent ? `<span class="badge" style="margin-left:4px">${t("game.youBadge", "You")}</span>` : ""}</strong><small>${data.rating} · ${color === "w" ? t("game.white","White") : t("game.black","Black")}</small><div class="captured">${caps.map(piece => chessPieceHTML(piece.type, piece.color, "captured-piece")).join("") || "&nbsp;"}</div></div>
    <time class="clock ${active ? "active" : ""}" data-clock-color="${color}">${state.setup.type === "practice" && state.practice.noTimer ? "∞" : formatClock(visibleClock(color))}</time>
  </div>`;
}

function boardHTML(board, {
  interactive = true,
  orientation = state.boardOrientation,
  review = false,
  interactionAttr = "data-square",
  selection = state.game?.turn === state.playerColor ? state.selected : state.premoveSelection,
  legalMoves = state.game?.turn === state.playerColor ? state.legal : state.premoveLegal,
  gameContext = state.game,
  highlightMove = null,
  reviewMarker = null
} = {}) {
  const currentCheck = !review && gameContext && isInCheck(board, gameContext.turn) ? gameContext.turn : null;
  const markedMove = highlightMove || (!review ? gameContext?.lastMove : null);
  const mode = interactionAttr === "data-trial-square" ? "trial" : interactive && !review ? "live" : "static";
  const overlays = [];
  const backgroundSquares = [];
  const keyboardSquares = [];
  const rowOrder = orientation === "w" ? [0,1,2,3,4,5,6,7] : [7,6,5,4,3,2,1,0];
  const colOrder = orientation === "w" ? [0,1,2,3,4,5,6,7] : [7,6,5,4,3,2,1,0];
  rowOrder.forEach(row => colOrder.forEach(col => {
    const piece = board[row][col];
    backgroundSquares.push(`<span class="board-theme-square ${(row + col) % 2 ? "dark" : ""}"></span>`);
    keyboardSquares.push(`<button type="button" class="board-keyboard-square" data-board-square="${row},${col}" ${interactive ? `${interactionAttr}="${row},${col}"` : 'tabindex="-1" aria-disabled="true"'} aria-label="${piece ? `${piece.color === "w" ? "White" : "Black"} ${piece.type} on ` : "Square "}${toAlgebraic(row,col)}"></button>`);
  }));
  for (let displayRow = 0; displayRow < 8; displayRow += 1) {
    const logicalRow = orientation === "w" ? displayRow : 7 - displayRow;
    const logicalCol = orientation === "w" ? 0 : 7;
    overlays.push(`<span class="board-square-overlay board-coordinate-overlay ${(logicalRow + logicalCol) % 2 ? "dark" : ""}" style="--board-row:${displayRow};--board-col:0"><span class="coord rank">${8 - logicalRow}</span></span>`);
  }
  for (let displayCol = 0; displayCol < 8; displayCol += 1) {
    const logicalCol = orientation === "w" ? displayCol : 7 - displayCol;
    const logicalRow = orientation === "w" ? 7 : 0;
    overlays.push(`<span class="board-square-overlay board-coordinate-overlay ${(logicalRow + logicalCol) % 2 ? "dark" : ""}" style="--board-row:7;--board-col:${displayCol}"><span class="coord file">${files[logicalCol]}</span></span>`);
  }
  if (!review) {
    state.premoves.forEach((move, index) => {
      const row = orientation === "w" ? move.to.row : 7 - move.to.row;
      const col = orientation === "w" ? move.to.col : 7 - move.to.col;
      overlays.push(`<span class="board-square-overlay premove-order" style="--board-row:${row};--board-col:${col}"><span class="premove-number">${index + 1}</span></span>`);
    });
  }
  if (reviewMarker?.to) {
    const row = orientation === "w" ? reviewMarker.to.row : 7 - reviewMarker.to.row;
    const col = orientation === "w" ? reviewMarker.to.col : 7 - reviewMarker.to.col;
    overlays.push(`<span class="board-square-overlay review-marker-overlay" style="--board-row:${row};--board-col:${col}">${qualityMarkerHTML(reviewMarker.label, true)}</span>`);
  }
  const lastMove = markedMove ? `${squareToKey(markedMove.from)},${squareToKey(markedMove.to)}` : "";
  return `<div class="chess-board" data-board-mode="${mode}"><span class="board-theme-grid" aria-hidden="true">${backgroundSquares.join("")}</span><div class="boardcalls-chessground" data-fen="${boardToFen(board)}" data-orientation="${orientation}" data-turn="${gameContext?.turn || "w"}" data-check="${currentCheck || ""}" data-last-move="${lastMove}"></div><span class="board-keyboard-grid" role="grid" aria-label="Chessboard">${keyboardSquares.join("")}</span>${overlays.join("")}${boardDrawingOverlayHTML(state.boardDrawings, orientation)}</div>${state.view === "game" ? promotionSelectorHTML() : ""}`;
}

function drawingSquareFromElement(element) {
  const square = element?.closest?.("[data-board-square]");
  if (!square) return null;
  const [row, col] = String(square.dataset.boardSquare || "").split(",").map(Number);
  if (!Number.isInteger(row) || !Number.isInteger(col)) return null;
  return { row, col };
}

function drawingSquareAtPoint(x, y) {
  const fromElement = drawingSquareFromElement(document.elementFromPoint(x, y));
  if (fromElement) return fromElement;
  const board = document.elementFromPoint(x, y)?.closest?.(".chess-board")?.querySelector(".boardcalls-chessground");
  if (!board) return null;
  const bounds = board.getBoundingClientRect();
  if (!bounds.width || !bounds.height || x < bounds.left || x >= bounds.right || y < bounds.top || y >= bounds.bottom) return null;
  let displayCol = Math.floor(((x - bounds.left) / bounds.width) * 8);
  let displayRow = Math.floor(((y - bounds.top) / bounds.height) * 8);
  if (state.boardOrientation === "b") {
    displayCol = 7 - displayCol;
    displayRow = 7 - displayRow;
  }
  return { row: displayRow, col: displayCol };
}

function desktopBoardDrawingAvailable(pointerType = "") {
  const desktopLayout = typeof window.matchMedia !== "function" || window.matchMedia("(min-width: 901px)").matches;
  const finePointer = typeof window.matchMedia !== "function" || window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  return desktopLayout && finePointer && (!pointerType || pointerType === "mouse");
}

function renderBoardDrawingLayer(preview = null) {
  const current = document.querySelector(".board-drawing-layer");
  if (!current) return;
  const replacement = elementFromHTML(boardDrawingOverlayHTML(state.boardDrawings, state.boardOrientation, preview), ".board-drawing-layer");
  if (replacement) current.replaceWith(replacement);
}

function clearBoardDrawings({ refresh = true } = {}) {
  state.boardDrawings = [];
  boardAnnotation.setAnnotations([]);
  if (refresh) renderBoardDrawingLayer();
}

function clearBoardDrawingsOnPrimaryPointer(event) {
  if (!["game", "review"].includes(state.view) || !state.game) return;
  if (!desktopBoardDrawingAvailable(event.pointerType)) return;
  if (!state.boardDrawings.length) return;
  if (event.button !== 0 || !event.target.closest(".chess-board")) return;
  clearBoardDrawings();
  toast(t("toast.drawingsCleared", "Drawings cleared"));
}

function beginBoardDrawing(event) {
  if (!["game", "review"].includes(state.view) || !state.game) return;
  if (!desktopBoardDrawingAvailable(event.pointerType)) return;
  const from = drawingSquareFromElement(event.target) || drawingSquareAtPoint(event.clientX, event.clientY);
  if (!from) return;
  const rightMouse = event.pointerType === "mouse" && event.button === 2;
  if (!rightMouse) return;
  if (boardAnnotation.hasActiveGesture()) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  boardAnnotation.pointerDown(event, from);
  renderBoardDrawingLayer({ from, to: from, color: BOARD_DRAWING_COLOR });
}

function moveBoardDrawing(event) {
  if (!boardAnnotation.hasActiveGesture()) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  const square = drawingSquareAtPoint(event.clientX, event.clientY);
  const preview = boardAnnotation.pointerMove(event, square);
  if (preview) renderBoardDrawingLayer(preview);
}

function finishBoardDrawing(event) {
  if (!boardAnnotation.hasActiveGesture()) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  const square = drawingSquareAtPoint(event.clientX, event.clientY);
  const result = boardAnnotation.pointerUp(event, square);
  if (result !== null) state.boardDrawings = result;
  renderBoardDrawingLayer();
}

function cancelBoardDrawing(event) {
  if (!boardAnnotation.hasActiveGesture()) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  boardAnnotation.pointerCancel();
  renderBoardDrawingLayer();
}

function promotionSelectorHTML() {
  if (!state.promotion) return "";
  const color = state.promotion.color;
  const choices = [["q",t("game.queen","Queen")],["r",t("game.rook","Rook")],["b",t("game.bishop","Bishop")],["n",t("game.knight","Knight")]];
  return `<div class="promotion-backdrop" role="dialog" aria-modal="true" aria-labelledby="promotion-title"><section class="promotion-menu"><div><span class="eyebrow">${t("game.pawnPromotion2", "Pawn promotion")}</span><h3 id="promotion-title">${state.moveSubmitting ? t("game.confirmingPromotion","Confirming promotion…") : t("game.chooseNewPiece","Choose your new piece")}</h3><p>${t("game.promotionPaused2", "The move is paused until a valid choice is confirmed.")}</p></div><div class="promotion-choices">${choices.map(([piece,label]) => `<button data-promotion-piece="${piece}" aria-label="${t("game.promoteToLabel", "Promote to")} ${label}" ${state.moveSubmitting ? "disabled" : ""}>${chessPieceHTML(piece, color)}<small>${label}</small></button>`).join("")}</div></section></div>`;
}

function moveHistoryHTML() {
  if (!state.game.history.length) return `<div class="empty-state">${icon("clock",30)}<p style="margin:10px 0 0">${t("game.yourMovesWillAppear", "Your moves will appear here.")}</p></div>`;
  let rows = "";
  for (let i = 0; i < state.game.history.length; i += 2) {
    rows += `<div class="move-no">${i / 2 + 1}.</div><div class="move-cell">${state.game.history[i]?.notation || ""}</div><div class="move-cell">${state.game.history[i + 1]?.notation || ""}</div>`;
  }
  return `<div class="move-table">${rows}</div>`;
}

function chatHTML() {
  return `<div class="panel-body" id="message-list">${state.messages.map(message => `<div class="message-row ${message.mine ? "mine" : ""}">${message.mine ? avatar(state.user.username, "chat-avatar", state.user.avatar) : profileAvatar(opponent().username, "chat-avatar", opponent().avatar)}<div class="message ${message.mine ? "mine" : ""}"><div class="message-bubble">${escapeHTML(message.text)}</div><div class="message-time">${message.time}</div></div></div>`).join("")}</div>
  <form class="chat-compose" id="chat-form"><input name="message" maxlength="180" autocomplete="off" placeholder="${t("game.chatPlaceholder","Write a respectful message…")}" aria-label="${t("game.chatMessageAria","Chat message")}"><button class="btn btn-primary" aria-label="${t("game.send2", "Send")}">${icon("send",16)}</button></form>`;
}

function cameraControlLabel() {
  return {
    starting: "Starting camera…",
    on: "Camera On",
    reconnecting: "Camera reconnecting…",
    unavailable: "Camera unavailable",
    off: "Camera Off"
  }[state.call.cameraStatus] || "Camera Off";
}

function callControlsHTML({ mobile = false } = {}) {
  const controlsDisabled = !callRuntime.localStream || state.call.endedByUser;
  const cameraBusy = ["starting", "reconnecting"].includes(state.call.cameraStatus);
  const size = mobile ? 17 : 18;
  const label = (key, fallback) => typeof t === "function" ? t(key) : fallback;
  return `<div class="call-controls ${mobile ? "mobile-call-controls" : ""}">
    <button class="call-control ${state.call.mic ? "active" : "off"}" data-action="toggle-mic" ${controlsDisabled || state.call.deafened ? "disabled" : ""} aria-label="${state.call.mic ? label("call.micOn", "Mic On") : label("call.micMuted", "Mic Muted")}" aria-pressed="${state.call.mic}">${icon(state.call.mic ? "mic" : "micOff",size)}<small>${state.call.mic ? label("call.micOn", "Mic On") : label("call.micMuted", "Mic Muted")}</small></button>
    <button class="call-control ${state.call.camera ? "active" : "off"}" data-action="toggle-camera" ${controlsDisabled || cameraBusy ? "disabled" : ""} aria-label="${cameraControlLabel()}" aria-pressed="${state.call.camera}" aria-busy="${cameraBusy}">${icon(state.call.camera ? "video" : "videoOff",size)}<small>${state.call.camera ? label("call.cameraOn", "Camera On") : label("call.cameraOff", "Camera Off")}</small></button>
    <button class="call-control ${state.call.deafened ? "deafened" : "active"}" data-action="toggle-deafen" ${controlsDisabled ? "disabled" : ""} aria-label="${state.call.deafened ? label("call.deafened", "Deafened") : label("call.deafen", "Deafen")}" aria-pressed="${state.call.deafened}">${icon(state.call.deafened ? "headphonesOff" : "headphones",size)}<small>${state.call.deafened ? label("call.deafened", "Deafened") : label("call.deafen", "Deafen")}</small></button>
    <button class="call-more-control" data-action="open-call-menu" aria-label="Call options">${icon("more",size)}</button>
  </div>`;
}

function callHTML() {
  const statusLabel = {
    idle: "Call unavailable",
    connecting: "Connecting…",
    connected: "Connected",
    reconnecting: "Reconnecting…",
    unavailable: "Call unavailable"
  }[state.call.status] || "Call unavailable";
  return `<div class="panel-body"><div class="call-view">
    <div class="call-status ${state.call.status}"><span class="call-status-dot"></span><strong>${statusLabel}</strong>${state.call.peerPresent ? "" : "<small>Waiting for your opponent’s call</small>"}</div>
    <div class="video-tile remote ${state.call.remoteCamera ? "has-video" : ""}"><video id="remote-call-media" class="call-video-media" data-call-media="remote" autoplay playsinline webkit-playsinline muted></video><div class="video-fallback">${profileAvatar(opponent().username,"dark",opponent().avatar)}</div><span class="video-label">${profileName(opponent().username)} · ${state.call.remoteCamera ? "camera on" : "camera off"}</span></div>
    <div class="video-tile you ${state.call.camera ? "has-video" : ""}"><video id="local-call-media" class="call-video-media" data-call-media="local" autoplay playsinline webkit-playsinline muted></video><div class="video-fallback">${avatar(state.user.username)}</div><span class="video-label">You · ${state.call.camera ? "camera on" : "camera off"}</span></div>
    ${state.call.needsPlayback ? `<button class="btn btn-primary wide btn-sm" data-action="resume-call-media">Tap to enable call audio</button>` : ""}
    ${state.call.needsVideoPlayback ? `<button class="btn btn-primary wide btn-sm" data-action="resume-call-media">Tap to resume video</button>` : ""}
    ${state.call.error ? `<div class="call-error" role="alert">${escapeHTML(state.call.error)}</div>` : ""}
    ${state.call.endedByUser ? `<button class="btn btn-primary wide btn-sm" data-action="rejoin-call">Rejoin call</button>` : callControlsHTML()}
    <div class="privacy-note">${icon("shield",16)} <span>Media is peer-to-peer and is not recorded or stored by BoardCalls.</span></div>
  </div></div>`;
}

function mobileCallStageHTML() {
  if (state.setup.type === "practice" || state.setup.mode !== "call") return "";
  const statusLabel = {
    idle: "Call unavailable",
    connecting: "Connecting…",
    connected: "Connected",
    reconnecting: "Reconnecting…",
    unavailable: "Call unavailable"
  }[state.call.status] || "Call unavailable";
  const remoteActive = Boolean(state.call.remoteCamera);
  const localActive = Boolean(state.call.camera);
  const videoActive = remoteActive || localActive;
  const remoteVideo = remoteActive ? `<div class="video-tile mobile-call-video remote has-video"><video id="mobile-remote-call-media" class="call-video-media" data-call-media="remote" autoplay playsinline webkit-playsinline muted></video><div class="video-fallback">${profileAvatar(opponent().username,"dark",opponent().avatar)}</div><span class="video-label">${profileName(opponent().username)}</span></div>` : "";
  const localVideo = localActive ? `<div class="video-tile mobile-call-video you has-video"><video id="mobile-local-call-media" class="call-video-media" data-call-media="local" autoplay playsinline webkit-playsinline muted></video><div class="video-fallback">${avatar(state.user.username)}</div><span class="video-label">You</span></div>` : "";
  const callControls = state.call.endedByUser
    ? `<button class="btn btn-primary btn-sm mobile-call-rejoin" data-action="rejoin-call">Rejoin call</button>`
    : callControlsHTML({ mobile: true });
  return `<section class="mobile-call-stage ${videoActive ? "video-active" : "audio-only"} ${localActive && !remoteActive ? "local-only" : ""}" aria-label="Call status and controls">
    <div class="mobile-call-bar"><div class="call-status mobile-call-status ${state.call.status}"><span class="call-status-dot"></span><strong>${statusLabel}</strong>${state.call.peerPresent ? "" : "<small>Waiting for opponent</small>"}</div>${callControls}</div>
    ${videoActive ? `<div class="mobile-call-video-stage ${localActive && remoteActive ? "two-up" : "single"}">${remoteVideo}${localVideo}</div>` : ""}
    ${state.call.needsPlayback ? `<button class="btn btn-primary btn-sm mobile-call-message" data-action="resume-call-media">Tap to enable call audio</button>` : ""}
    ${state.call.needsVideoPlayback ? `<button class="btn btn-primary btn-sm mobile-call-message" data-action="resume-call-media">Tap to resume video</button>` : ""}
    ${state.call.error ? `<div class="call-error mobile-call-message" role="alert">${escapeHTML(state.call.error)}</div>` : ""}
  </section>`;
}

function connectionIndicatorHTML() {
  let label = "Reconnecting";
  let quality = "reconnecting";
  if (state.realtime.status === "connected") {
    const unstable = Number.isFinite(state.realtime.latency) && state.realtime.latency > 500;
    label = unstable ? "Unstable" : "Good";
    quality = unstable ? "unstable" : "good";
  }
  return `<span class="connection-quality ${quality}" title="Game connection: ${label}"><span></span>${label}</span>`;
}

function gamePanelHTML() {
  if (state.setup.type === "practice") return `<section class="card game-panel"><div class="panel-tabs"><button class="panel-tab active">${icon("clock",14)} ${t("game.moves")}</button></div><div class="panel-body">${moveHistoryHTML()}${state.practice.setup.coachHints ? `<div class="privacy-note">${icon("sparkles",16)} ${t("game.coachHintsNote","Coach hints are enabled. Review highlights appear after the game.")}</div>` : ""}</div></section>`;
  const commLabel = state.setup.mode === "call" ? "Call" : "Chat";
  return `<section class="card game-panel"><div class="panel-tabs"><button class="panel-tab ${state.gamePanel === "moves" ? "active" : ""}" data-game-panel="moves">${icon("clock",14)} ${t("game.moves")}</button><button class="panel-tab ${state.gamePanel === "comm" ? "active" : ""}" data-game-panel="comm">${icon(state.setup.mode === "call" ? "phone" : "message",14)} ${commLabel}</button></div>
    ${state.gamePanel === "moves" ? `<div class="panel-body">${moveHistoryHTML()}</div>` : (state.setup.mode === "call" ? callHTML() : chatHTML())}
  </section>`;
}

function gameStatusText() {
  if (!state.game) return "";
  if (state.game.status !== "active") return t("game.complete","Game complete");
  const check = isInCheck(state.game.board, state.game.turn);
  if (check) return `${state.game.turn === state.playerColor ? t("game.yourKing","Your king") : t("game.opponentsKing","Opponent's king")} ${t("game.isInCheck2", "is in check")}`;
  if (state.premoves.length) return `${state.premoves.length} ${state.premoves.length === 1 ? t("game.premove2", "premove") : t("game.premoves2", "premoves")} ${t("game.queued", "queued")}`;
  return state.game.turn === state.playerColor ? t("game.yourTurn", "Your turn — take your time") : `${opponent().username} · ${t("game.opponentThinking", "Opponent is thinking…")}`;
}

function turnBannerContentHTML() {
  if (state.setup.type === "practice") return `<span><strong>${state.practice.thinking ? `${escapeHTML(opponent().username)} ${t("game.isThinking2", "is thinking…")}` : gameStatusText()}</strong></span><span class="game-live-states"><span class="connection-quality good"><span></span>${t("game.practice2", "Practice")}</span>${icon("sparkles",14)} ${escapeHTML(state.practice.bot?.level || "Bot")}</span>`;
  const callLabel = { connecting: t("call.connecting","Connecting…"), connected: t("call.connected","Connected"), reconnecting: t("call.reconnecting","Reconnecting…"), unavailable: t("call.unavailable","Call unavailable"), idle: t("call.unavailable","Call unavailable") }[state.call.status];
  return `<span><strong>${gameStatusText()}</strong></span><span class="game-live-states">${connectionIndicatorHTML()}${icon(state.setup.mode === "call" ? "phone" : "message",14)} ${state.setup.mode === "call" ? callLabel : t("game.chatOnly","Chat only")}</span>`;
}

function gameView() {
  if (!state.game) return setupView();
  const otherColor = state.playerColor === "w" ? "b" : "w";
  return shell(`<div class="game-layout">
    <aside class="game-info">
      ${playerRow(otherColor, true)}
      <div class="card card-pad captured-card"><div class="row between"><strong style="font-size:12px">${t("game.match","Match")}</strong><span class="badge">${state.setup.type === "online" ? t("game.rated","Rated") : state.setup.type === "practice" ? t("nav.practice","Practice") : t("game.private","Private")}</span></div><div class="summary-line"><span>${t("game.mode","Mode")}</span><strong>${state.setup.type === "practice" ? `${escapeHTML(state.practice.bot?.level || "Bot")} ${t("game.training"," training")}` : state.setup.mode === "call" ? t("game.voiceVideo","Voice + optional video") : t("game.textChat","Text chat")}</strong></div><div class="summary-line"><span>${t("game.color","Color")}</span><strong>${t("game.you","You")} ${state.playerColor === "w" ? t("game.white","White") : t("game.black","Black")}</strong></div>${state.setup.type === "practice" ? `<div class="summary-line"><span>${t("game.ratingImpact","Rating impact")}</span><strong>${t("game.none","None")}</strong></div>` : `<button class="btn btn-ghost wide btn-sm" data-action="report">${icon("shield",15)} ${t("game.safetyTools","Safety tools")}</button>`}</div>
      <div class="game-status">${gameStatusText()}</div>
      ${playerRow(state.playerColor, false)}
    </aside>
    ${mobileCallStageHTML()}
    <section class="board-wrap"><div class="turn-banner">${turnBannerContentHTML()}</div>${boardHTML(state.game.board)}<div class="board-actions">${state.setup.type === "practice" ? `<button class="btn btn-light btn-sm" data-action="practice-undo" ${!state.practice.setup.allowUndo || state.game.history.length < 2 ? "disabled" : ""}>${t("game.undo","Undo")}</button>` : `<button class="btn btn-light btn-sm" data-action="offer-draw" ${state.drawOfferPending ? "disabled" : ""}>${state.drawOfferPending ? t("game.drawOffered","Draw offered") : `½ ${t("game.offerDraw")}`}</button>`}${state.premoves.length ? `<button class="btn btn-light btn-sm" data-action="undo-premove">${t("game.undoPremove", "Undo premove")}</button><button class="btn btn-light btn-sm" data-action="cancel-premove">${t("game.clearPremoves2", "Clear premoves ({count})", { count: state.premoves.length })}</button>` : ""}<button class="btn btn-danger btn-sm" data-action="resign">${icon("flag",14)} ${t("game.resign")}</button><button class="btn btn-light btn-icon btn-sm" data-action="flip-board" aria-label="${t("game.flipBoard","Flip board")}">${icon("rotate",15)}</button></div></section>
    ${gamePanelHTML()}${state.setup.type !== "practice" && state.setup.mode === "call" ? '<audio id="remote-call-audio" class="visually-hidden" autoplay playsinline webkit-playsinline></audio>' : ""}
  </div>`);
}

function elementFromHTML(markup, selector) {
  const template = document.createElement("template");
  template.innerHTML = markup.trim();
  return selector ? template.content.querySelector(selector) : template.content.firstElementChild;
}

function allBoardMoves(game, color, { premove = false } = {}) {
  if (!game) return [];
  const moves = [];
  for (let row = 0; row < 8; row += 1) {
    for (let col = 0; col < 8; col += 1) {
      if (game.board[row][col]?.color !== color) continue;
      moves.push(...(premove ? speculativePremoveMovesFor(game, row, col) : legalMovesFor(game, row, col)));
    }
  }
  return moves;
}

function chessgroundAnimationDuration() {
  if (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return 0;
  return { off: 0, fast: 110, smooth: 200 }[state.user.preferences?.pieceAnimation] ?? 110;
}

function boardSquareClasses({ premoves = [] } = {}) {
  const classes = new Map();
  const add = (square, className) => {
    const key = squareToKey(square);
    if (key) classes.set(key, `${classes.get(key) || ""} ${className}`.trim());
  };
  premoves.forEach(move => {
    add(move.from, "premove-from");
    add(move.to, "premove-to");
  });
  return classes;
}

function handleChessgroundDrag(from, to, handler = handleSquare) {
  if (!from || !to) return;
  const selection = state.game?.turn === state.playerColor ? state.selected : state.premoveSelection;
  if (!selection || selection.row !== from.row || selection.col !== from.col) handler(from.row, from.col);
  handler(to.row, to.col);
}

function syncChessgroundBoards() {
  document.querySelectorAll(".boardcalls-chessground").forEach(element => {
    const mode = element.closest(".chess-board")?.dataset.boardMode || "static";
    const lastKeys = String(element.dataset.lastMove || "").split(",");
    const staticLastMove = lastKeys.length === 2 && lastKeys.every(Boolean)
      ? { from: keyToSquare(lastKeys[0]), to: keyToSquare(lastKeys[1]) }
      : null;
    if (mode === "live" && state.game) {
      const premove = state.game.turn !== state.playerColor;
      const projected = premove ? projectedPremoveGame() : state.game;
      syncChessground(element, {
        board: state.game.board,
        orientation: state.boardOrientation,
        turn: state.game.turn,
        playerColor: state.playerColor,
        interactive: state.game.status === "active",
        disabled: state.moveSubmitting || Boolean(state.promotion),
        moves: allBoardMoves(projected, state.playerColor, { premove }),
        selected: premove ? state.premoveSelection : state.selected,
        lastMove: state.game.lastMove,
        checkColor: isInCheck(state.game.board, state.game.turn) ? state.game.turn : null,
        showDests: state.setup.type !== "practice" || state.practice.setup.showLegal,
        squareClasses: boardSquareClasses({ premoves: state.premoves }),
        animationDuration: chessgroundAnimationDuration(),
        premoveResetKey: `${state.gameId || "local"}:${state.playerColor}:${state.game.status === "active" ? "active" : "ended"}`
      }, {
        onSelect: square => square && handleSquare(square.row, square.col),
        onDragMove: (from, to) => handleChessgroundDrag(from, to),
        onPremove: (from, to) => handleChessgroundDrag(from, to)
      });
      return;
    }
    if (mode === "trial" && state.reviewTrial) {
      const trial = state.reviewTrial;
      syncChessground(element, {
        board: trial.game.board,
        orientation: state.boardOrientation,
        turn: trial.game.turn,
        playerColor: trial.game.turn,
        interactive: !trial.complete,
        disabled: trial.complete,
        moves: allBoardMoves(trial.game, trial.game.turn),
        selected: trial.selected,
        lastMove: trial.complete ? trial.game.lastMove : null,
        checkColor: isInCheck(trial.game.board, trial.game.turn) ? trial.game.turn : null,
        showDests: true,
        squareClasses: new Map(),
        animationDuration: chessgroundAnimationDuration()
      }, {
        onSelect: square => square && handleReviewTrialSquare(square.row, square.col),
        onDragMove: (from, to) => {
          if (!from || !to) return;
          if (!trial.selected || trial.selected.row !== from.row || trial.selected.col !== from.col) handleReviewTrialSquare(from.row, from.col);
          handleReviewTrialSquare(to.row, to.col);
        }
      });
      return;
    }
    syncChessground(element, {
      fen: element.dataset.fen,
      board: [],
      orientation: element.dataset.orientation || "w",
      turn: element.dataset.turn || "w",
      playerColor: element.dataset.turn || "w",
      interactive: false,
      moves: [],
      selected: null,
      lastMove: staticLastMove,
      checkColor: element.dataset.check || null,
      showDests: false,
      squareClasses: new Map(),
      animationDuration: chessgroundAnimationDuration()
    }, {});
  });
}

function renderGameLiveUpdate() {
  if (state.view !== "game" || !state.game || !document.querySelector(".game-layout")) {
    render();
    return;
  }
  syncChessgroundBoards();
  const currentBoard = document.querySelector(".chess-board");
  const boardMarkup = boardHTML(state.game.board);
  const replacementBoard = elementFromHTML(boardMarkup, ".chess-board");
  currentBoard?.querySelectorAll(".board-square-overlay").forEach(overlay => overlay.remove());
  if (currentBoard && replacementBoard) {
    for (const selector of [".board-theme-grid", ".board-keyboard-grid"]) {
      const currentLayer = currentBoard.querySelector(selector);
      const replacementLayer = replacementBoard.querySelector(selector);
      if (currentLayer && replacementLayer) currentLayer.replaceWith(replacementLayer);
    }
    const drawingLayer = currentBoard.querySelector(".board-drawing-layer");
    replacementBoard.querySelectorAll(".board-square-overlay").forEach(overlay => currentBoard.insertBefore(overlay, drawingLayer));
    const replacementDrawing = replacementBoard.querySelector(".board-drawing-layer");
    if (drawingLayer && replacementDrawing) drawingLayer.replaceWith(replacementDrawing);
  }
  document.querySelector(".promotion-backdrop")?.remove();
  const promotion = elementFromHTML(promotionSelectorHTML(), ".promotion-backdrop");
  if (promotion) document.querySelector(".board-wrap")?.append(promotion);

  for (const [color, isOpponent] of [[state.playerColor === "w" ? "b" : "w", true], [state.playerColor, false]]) {
    const current = document.querySelector(`[data-player-color="${color}"]`);
    const replacement = elementFromHTML(playerRow(color, isOpponent));
    if (current && replacement) current.replaceWith(replacement);
  }
  const status = document.querySelector(".game-status");
  if (status) status.textContent = gameStatusText();
  const banner = document.querySelector(".turn-banner");
  if (banner) banner.innerHTML = turnBannerContentHTML();
  if (state.gamePanel !== "comm" || state.setup.mode !== "call") {
    const panel = document.querySelector(".game-panel");
    const replacement = elementFromHTML(gamePanelHTML());
    if (panel && replacement) panel.replaceWith(replacement);
  }
  const draw = document.querySelector('[data-action="offer-draw"]');
  if (draw) {
    draw.disabled = state.drawOfferPending;
    draw.textContent = state.drawOfferPending ? t("game.drawOffered","Draw offered") : `½ ${t("game.offerDraw")}`;
  }
  syncCallMediaElements();
}

function ensureDemoGame() {
  if (state.game?.history.length) return;
  state.game = createGame(10);
  const sequence = [
    ["e2","e4"],["d7","d6"],["g1","f3"],["d6","d5"],["f3","g5"],["d5","e4"],
    ["d1","h5"],["d8","d2"],["c1","d2"],["c8","g4"],["h5","f7"],["e8","d8"],
    ["f1","b5"],["e7","e5"],["f7","e8"]
  ];
  sequence.forEach(([from,to]) => playCoordinateMove(state.game, from, to));
  const queenGrab = state.game.history[7];
  if (queenGrab) Object.assign(queenGrab, {
    classification: "Blunder",
    reviewNote: "This queen capture wins a pawn, but the queen is immediately lost to Bxd2.",
    bestAlternative: "Nf6",
    suggestion: { from: "g8", to: "f6" }
  });
  const pawnPush = state.game.history[13];
  if (pawnPush) Object.assign(pawnPush, {
    classification: "Mistake",
    reviewNote: "This opens the e-file and allows checkmate on e8 on the very next move.",
    bestAlternative: "c6",
    suggestion: { from: "c7", to: "c6" }
  });
  if (state.game.status === "active") {
    state.game.status = "resigned";
    state.game.winner = "w";
  }
  state.playerColor = "w";
  state.boardOrientation = "w";
  state.reviewIndex = state.game.history.length;
  state.reviewTrial = null;
}

function classificationMeta(label) {
  const map = {
    "Brilliant": ["✦", "#8b5bd6"], "Brilliant Move": ["✦", "#8b5bd6"],
    "Great Move": ["▲", "#0c9f88"], "Best Move": ["★", "#079864"],
    "Excellent": ["✓+", "#18a9a0"], "Excellent Move": ["✓+", "#18a9a0"],
    "Good": ["✓", "#5f9740"], "Good Move": ["✓", "#5f9740"], "Book": ["B", "#6175b5"],
    "Inaccuracy": ["?!", "#d8a021"], "Mistake": ["!", "#e1782c"], "Blunder": ["×", "#d94743"],
    "Missed Win": ["◇", "#bd741f"]
  };
  return map[label] || ["✓", "#5f9740"];
}

function classificationSlug(label = "Good") {
  return label.toLowerCase().replace(/\s+/g, "-");
}

function qualityMarkerHTML(label, board = false) {
  const [symbol, color] = classificationMeta(label);
  return `<span class="quality-marker quality-${classificationSlug(label)} ${board ? "on-board" : ""}" style="--quality-color:${color}" title="${escapeHTML(label)}" aria-label="${escapeHTML(label)}">${symbol}</span>`;
}

function reviewExplanation(record, index) {
  if (!record) return [t("explanation.gameStart", "Game start"), t("explanation.gameStartBody", "Both players are set. Good luck!")];
  const label = record.classification;
  if (label === "Blunder") return [t("explanation.costlyBlunder", "Costly blunder"), t("explanation.blunderBody", "This move gave your opponent a big advantage.")];
  if (label === "Mistake") return [t("explanation.losesMomentum", "Loses momentum"), t("explanation.momentumBody", "This move lets your opponent take the initiative.")];
  if (["Brilliant", "Brilliant Move"].includes(label)) return [t("explanation.brilliantIdea", "Brilliant idea"), t("explanation.brilliantBody", "A creative and strong move that shows deep understanding.")];
  if (record.capture) return [`${label}: ${record.notation}`, t("explanation.sensibleBody", "A solid, practical choice that keeps the position balanced.")];
  if (index === 8) return [t("explanation.kingSafety", "King safety"), t("explanation.kingSafetyBody", "This move weakens the defense around your king.")];
  return [`${label}: ${record.notation}`, t("explanation.sensibleBody", "A solid, practical choice that keeps the position balanced.")];
}

function reviewMoveList() {
  return state.game.history.map((record, index) => {
    const [symbol,color] = classificationMeta(record.classification);
    return `<button class="review-move ${state.reviewIndex === index + 1 ? "active" : ""}" data-review-index="${index + 1}" style="width:100%;border:0;background:${state.reviewIndex === index + 1 ? "" : "transparent"};text-align:left"><span>${Math.floor(index / 2) + 1}${record.color === "w" ? "." : "..."}</span><strong>${record.notation}</strong><span class="row"><span class="classification" style="background:${color};width:20px;height:20px;font-size:9px">${symbol}</span>${record.classification}</span></button>`;
  }).join("");
}

function legacyReviewView() {
  ensureDemoGame();
  const index = Math.min(state.reviewIndex, state.game.snapshots.length - 1);
  const board = state.game.snapshots[index];
  const record = index ? state.game.history[index - 1] : null;
  const evaluation = state.game.evaluations[index] || 0;
  const whiteShare = Math.max(8, Math.min(92, 50 + evaluation * 6));
  const [title, explanation] = reviewExplanation(record, index - 1);
  const [symbol, color] = classificationMeta(record?.classification || "Best Move");
  return shell(`<div class="review-layout">
    <section class="review-board"><div class="eval-wrap"><div class="eval-bar"><span class="eval-score top">${evaluation < 0 ? Math.abs(evaluation).toFixed(1) : ""}</span><div class="eval-white" style="height:${whiteShare}%"></div><span class="eval-score bottom">${evaluation >= 0 ? `+${evaluation.toFixed(1)}` : ""}</span></div>${boardHTML(board,{ interactive:false, review:true })}</div>
      <div class="review-controls"><button class="btn btn-light" data-action="review-start" aria-label="First move">${icon("skipBack",16)}</button><button class="btn btn-light" data-action="review-prev" aria-label="Previous move">${icon("chevronLeft",18)}</button><input class="move-slider" aria-label="Move in game" type="range" min="0" max="${state.game.history.length}" value="${index}" id="review-slider"><button class="btn btn-light" data-action="review-next" aria-label="Next move">${icon("chevronRight",18)}</button><button class="btn btn-light" data-action="review-end" aria-label="Last move">${icon("skipForward",16)}</button></div>
    </section>
    <aside class="stack">
      <section class="card card-pad"><div class="section-head"><div><div class="eyebrow">${t("review.performance", "Performance")}</div><h2>${t("review.gameSummary", "Game summary")}</h2></div><span class="badge">1–0</span></div><div class="accuracy-grid"><div class="accuracy-card white"><small>You · White</small><strong>89.4%</strong><div class="accuracy-bar"><span style="width:89.4%"></span></div></div><div class="accuracy-card"><small>${escapeHTML(opponent().username)} · Black</small><strong>81.7%</strong><div class="accuracy-bar"><span style="width:81.7%"></span></div></div></div><div class="stats-row" style="margin-top:12px"><div class="stat"><small>${t("review.inaccuracies", "Inaccuracies")}</small><strong>1</strong></div><div class="stat"><small>${t("review.moveQuality", "Move quality")}</small><strong>2</strong></div><div class="stat"><small>${t("review.bestMove", "Best move")}</small><strong style="font-size:16px">Re1</strong></div></div></section>
      <section class="review-callout ${["Brilliant", "Brilliant Move"].includes(record?.classification) ? "brilliant" : ""}" style="border-left-color:${color}"><h3><span class="classification" style="background:${color}">${symbol}</span>${title}</h3><p>${explanation}</p>${["Mistake","Blunder","Inaccuracy"].includes(record?.classification) ? `<button class="btn btn-dark btn-sm" style="margin-top:13px" data-action="try-again">${t("review.tryBetterMove", "Try a better move")}</button>` : ""}</section>
      <section class="card card-pad"><div class="section-head"><div><h3>${t("review.moveByMove", "Move by move")}</h3><p class="muted">${t("review.selectAnyMove", "Select any move to see its review.")}</p></div></div><div class="review-list">${reviewMoveList()}</div></section>
      <div class="row"><button class="btn btn-primary grow" data-action="${state.setup.type === "practice" ? "practice-rematch" : "rematch"}">${icon("rotate",16)} ${state.setup.type === "practice" ? t("practice.rematchBot","Rematch Bot") : t("game.rematch","Rematch")}</button><button class="btn btn-light grow" data-view="${state.setup.type === "practice" ? "practice" : "home"}">${state.setup.type === "practice" ? t("practice.backToPractice","Back to Practice") : t("review.backHome2", "Go back home")}</button></div>
    </aside>
  </div>`);
}

function effectiveReviewClassification(record) {
  if (!record) return "Best Move";
  return record.analysis?.classification || (record.notation?.endsWith("#") ? "Best Move" : record.classification);
}

function reviewGameSignature() {
  return JSON.stringify(state.game.history.map(move => [move.from.row, move.from.col, move.to.row, move.to.col, move.promotion || ""]));
}

function analysisCacheKey(signature) {
  let hash = 2166136261;
  for (let index = 0; index < signature.length; index++) hash = Math.imul(hash ^ signature.charCodeAt(index), 16777619);
  return `boardcall-review-v2-${(hash >>> 0).toString(16)}`;
}

function startReviewAnalysis(force = false) {
  if (!state.game?.history.length || state.reviewStatus === "analyzing") return;
  const signature = reviewGameSignature();
  const cacheKey = analysisCacheKey(signature);
  if (!force) {
    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey) || "null");
      if (cached?.signature === signature && cached.analysis?.version === 3) {
        state.reviewAnalysis = cached.analysis;
        state.reviewProgress = 100;
        state.reviewStatus = "complete";
        render();
        return;
      }
    } catch {}
  }
  state.reviewWorker?.terminate();
  state.reviewAnalysis = { records: [], summary: null, engine: "BoardCalls Search 2.0" };
  state.reviewProgress = 0;
  state.reviewStatus = "analyzing";
  const worker = new Worker(new URL("./analysis-worker.js", import.meta.url), { type: "module" });
  state.reviewWorker = worker;
  worker.addEventListener("message", event => {
    const message = event.data;
    if (message.type === "progress") {
      state.reviewProgress = message.progress;
      state.reviewAnalysis.records[message.partial.index] = message.partial;
      if (state.view === "review") render();
      return;
    }
    if (message.type === "complete") {
      state.reviewAnalysis = message.analysis;
      state.reviewProgress = 100;
      state.reviewStatus = "complete";
      state.reviewWorker = null;
      worker.terminate();
      try { localStorage.setItem(cacheKey, JSON.stringify({ signature, analysis: message.analysis })); } catch {}
      if (state.view === "review") render();
      return;
    }
    if (message.type === "error") {
      state.reviewStatus = "error";
      state.reviewWorker = null;
      worker.terminate();
      if (state.view === "review") render();
    }
  });
  const ratings = state.playerColor === "w"
    ? { w: safeRating(state.user.rating), b: safeRating(opponent().rating) }
    : { w: safeRating(opponent().rating), b: safeRating(state.user.rating) };
  worker.postMessage({ type: "analyze", signature, minutes: 10, ratings, moves: state.game.history.map(move => ({ from: move.from, to: move.to, promotion: move.promotion || null, color: move.color })) });
  render();
}

function engineSuggestion(move) {
  if (!move || move.length < 4) return null;
  return { from: move.slice(0,2), to: move.slice(2,4), promotion: move[4] || null };
}

function reviewAnalytics() {
  const engineRecords = state.reviewAnalysis?.records || [];
  if (state.reviewStatus === "complete" && state.reviewAnalysis?.summary) {
    const records = state.game.history.map((move, index) => {
      const analysis = engineRecords[index];
      return {
        ...move,
        classification: analysis?.classification || t("game.connectionGood","Good"),
        analysis,
        bestAlternative: analysis?.bestNotation || null,
        suggestion: engineSuggestion(analysis?.bestMove)
      };
    });
    const playerMoves = records.filter(move => move.color === state.playerColor);
    const summary = state.reviewAnalysis.summary;
    return {
      records,
      accuracy: summary.accuracy,
      counts: summary.counts,
      averageCentipawnLoss: summary.averageCentipawnLoss,
      gameRating: summary.gameRating,
      phases: summary.phases,
      result: state.game.winner === "w" ? "1–0" : state.game.winner === "b" ? "0–1" : "½–½",
      blunders: summary.counts[state.playerColor].Blunder,
      mistakes: summary.counts[state.playerColor].Mistake,
      bestMove: playerMoves.find(move => move.analysis?.index === summary.bestMoveIndex)?.notation || playerMoves.find(move => ["Brilliant", "Great Move", "Best Move"].includes(move.classification))?.notation || "—",
      turningPoint: records[summary.turningPointIndex] || null,
      biggestMiss: records[summary.missedOpportunityIndex] || null
    };
  }
  const weights = { Brilliant: 100, "Brilliant Move": 100, "Great Move": 100, "Best Move": 100, Excellent: 96, "Excellent Move": 96, Good: 88, "Good Move": 88, Book: 96, Inaccuracy: 67, Mistake: 42, Blunder: 12, "Missed Win": 30 };
  const records = state.game.history.map(record => ({ ...record, classification: effectiveReviewClassification(record) }));
  const accuracy = color => {
    const moves = records.filter(move => move.color === color);
    if (!moves.length) return 100;
    return Math.round((moves.reduce((sum, move) => sum + (weights[move.classification] ?? 82), 0) / moves.length) * 10) / 10;
  };
  const playerMoves = records.filter(move => move.color === state.playerColor);
  const biggestMiss = records.find(move => move.classification === "Missed Win");
  let turningPoint = null;
  let largestSwing = 0;
  records.forEach((move, index) => {
    const before = state.game.evaluations[index] || 0;
    const after = state.game.evaluations[index + 1] || 0;
    if (Math.abs(after - before) > largestSwing) {
      largestSwing = Math.abs(after - before);
      turningPoint = move;
    }
  });
  return {
    records,
    accuracy: { w: accuracy("w"), b: accuracy("b") },
    counts: {
      w: Object.fromEntries(["Brilliant","Great Move","Best Move","Excellent",t("game.connectionGood","Good"),"Book","Inaccuracy","Mistake","Blunder","Missed Win"].map(category => [category, records.filter(move => move.color === "w" && move.classification === category).length])),
      b: Object.fromEntries(["Brilliant","Great Move","Best Move","Excellent",t("game.connectionGood","Good"),"Book","Inaccuracy","Mistake","Blunder","Missed Win"].map(category => [category, records.filter(move => move.color === "b" && move.classification === category).length]))
    },
    averageCentipawnLoss: { w: 0, b: 0 },
    gameRating: { w: null, b: null },
    phases: { w: {}, b: {} },
    result: state.game.winner === "w" ? "1–0" : state.game.winner === "b" ? "0–1" : "½–½",
    blunders: playerMoves.filter(move => move.classification === "Blunder").length,
    mistakes: playerMoves.filter(move => move.classification === "Mistake").length,
    bestMove: playerMoves.find(move => ["Brilliant Move", "Best Move"].includes(move.classification))?.notation || "—",
    turningPoint,
    biggestMiss
  };
}

function effectiveReviewExplanation(record) {
  if (!record) return [t("explanation.gameStart", "Game start"), t("explanation.gameStartBody", "Both players are set. Good luck!")];
  const label = effectiveReviewClassification(record);
  if (record.notation?.endsWith("#")) return [t("explanation.checkmate", "Checkmate"), t("explanation.checkmateBody", "This move ends the game.")];
  if (record.analysis?.explanation) return [`${label}: ${record.notation}`, record.analysis.explanation];
  if (record.reviewNote) return [`${label}: ${record.notation}`, record.reviewNote];
  if (label === "Blunder") return [t("explanation.costlyBlunder", "Costly blunder"), t("explanation.blunderBody", "This move gave your opponent a big advantage.")];
  if (label === "Mistake") return [t("explanation.betterMoveAvailable", "Better move available"), t("explanation.betterMoveBody", "There was a stronger move you could have played.")];
  if (label === "Inaccuracy") return [t("explanation.slightlyImprecise", "Slightly imprecise"), t("explanation.impreciseBody", "This move is okay but not the most accurate.")];
  if (record.castle) return [t("explanation.kingSafety", "King safety"), t("explanation.kingSafetyBody", "This move weakens the defense around your king.")];
  if (record.capture) return [`${label}: ${record.notation}`, t("explanation.sensibleBody", "A solid, practical choice that keeps the position balanced.")];
  return [`${label}: ${record.notation}`, t("explanation.soundBody", "A solid move that maintains your position.")];
}

function effectiveReviewMoveList(analysis) {
  return analysis.records.map((record, index) => {
    const active = !state.reviewTrial && state.reviewIndex === index + 1;
    return `<button class="review-move ${active ? "active" : ""}" data-review-index="${index + 1}" style="width:100%;border:0;background:${active ? "" : "transparent"};text-align:left"><span>${Math.floor(index / 2) + 1}${record.color === "w" ? "." : "..."}</span><strong>${record.notation}</strong><span class="row review-quality-label">${qualityMarkerHTML(record.classification)}<span>${record.classification}</span></span></button>`;
  }).join("");
}

function createReviewTrial(targetIndex) {
  const targetRecord = reviewAnalytics().records[targetIndex];
  if (!targetRecord) return;
  const trialGame = createGame(10);
  state.game.history.slice(0, targetIndex).forEach(move => playMove(trialGame, { from: move.from, to: move.to, promotion: move.promotion }));
  state.reviewTrial = { targetIndex, targetRecord, game: trialGame, selected: null, legal: [], complete: false, feedback: "" };
}

function handleReviewTrialSquare(row, col) {
  const trial = state.reviewTrial;
  if (!trial || trial.complete) return;
  const chosen = trial.legal.find(move => move.to.row === row && move.to.col === col);
  if (trial.selected && chosen) {
    clearBoardDrawings({ refresh: false });
    const played = playMove(trial.game, chosen);
    const repeated = chosen.from.row === trial.targetRecord.from.row && chosen.from.col === trial.targetRecord.from.col && chosen.to.row === trial.targetRecord.to.row && chosen.to.col === trial.targetRecord.to.col;
    const suggestion = trial.targetRecord.suggestion;
    const foundSuggestion = suggestion && toAlgebraic(chosen.from.row, chosen.from.col) === suggestion.from && toAlgebraic(chosen.to.row, chosen.to.col) === suggestion.to && (chosen.promotion || null) === (suggestion.promotion || null);
    const attemptKey = `${toAlgebraic(chosen.from.row, chosen.from.col)}${toAlgebraic(chosen.to.row, chosen.to.col)}${chosen.promotion || ""}`;
    const alternative = trial.targetRecord.analysis?.alternatives?.find(candidate => candidate.move === attemptKey);
    const bestAlternative = trial.targetRecord.analysis?.alternatives?.[0];
    const strongAlternative = alternative && bestAlternative && alternative.evaluation.type === "cp" && bestAlternative.evaluation.type === "cp" && Math.abs(alternative.evaluation.pawns - bestAlternative.evaluation.pawns) <= .35;
    trial.complete = true;
    trial.selected = null;
    trial.legal = [];
    trial.feedback = repeated
      ? `${played.notation} repeats the game move. Reset the position and look for a safer option.`
      : foundSuggestion
        ? `Great find — ${played.notation} avoids the problem and matches the suggested move.`
        : strongAlternative
          ? `Strong alternative — ${played.notation} is close to the engine's best move.`
          : `${played.notation} is legal, but the engine still prefers ${trial.targetRecord.bestAlternative || "another continuation"}.`;
    render();
    return;
  }
  const piece = trial.game.board[row][col];
  if (piece?.color === trial.game.turn) {
    trial.selected = { row, col };
    trial.legal = legalMovesFor(trial.game, row, col);
  } else {
    trial.selected = null;
    trial.legal = [];
  }
  render();
}

function playReviewSuggestion() {
  const targetIndex = state.reviewTrial?.targetIndex ?? state.reviewIndex - 1;
  const targetRecord = reviewAnalytics().records[targetIndex];
  if (!targetRecord?.suggestion) return;
  clearBoardDrawings({ refresh: false });
  createReviewTrial(targetIndex);
  const played = playCoordinateMove(state.reviewTrial.game, targetRecord.suggestion.from, targetRecord.suggestion.to, targetRecord.suggestion.promotion);
  if (!played) return;
  state.reviewTrial.complete = true;
  state.reviewTrial.feedback = `${played.notation} is the suggested move because it avoids the tactical problem.`;
  render();
}

function evaluationDisplay(payload) {
  if (!payload) return { score: 0, text: "0.0" };
  if (payload.type === "mate") return { score: payload.mate > 0 ? 12 : -12, text: `M${Math.abs(payload.mate)}` };
  return { score: payload.pawns || 0, text: `${payload.pawns > 0 ? "+" : ""}${(payload.pawns || 0).toFixed(1)}` };
}

function bestMovePosition(index, record) {
  if (!record?.suggestion || index <= 0) return null;
  const game = createGame(10);
  state.game.history.slice(0, index - 1).forEach(move => playMove(game, { from: move.from, to: move.to, promotion: move.promotion }));
  const played = playCoordinateMove(game, record.suggestion.from, record.suggestion.to, record.suggestion.promotion);
  return played ? { board: game.board, lastMove: game.lastMove, game } : null;
}

function reviewTimeline(records) {
  const important = new Set(["Brilliant", "Great Move", "Inaccuracy", "Mistake", "Blunder", "Missed Win"]);
  return `<div class="review-timeline" aria-label="${t("review.importantTimeline", "Important moment in the game timeline")}">${records.map((move,index) => important.has(move.classification) ? `<button data-review-index="${index + 1}" class="timeline-marker marker-${move.classification.toLowerCase().replace(/\s+/g,"-")}" style="left:${((index + 1) / records.length) * 100}%" aria-label="Move ${index + 1}: ${move.classification}" title="${move.notation} · ${move.classification}"></button>` : "").join("")}</div>`;
}

function analysisProgressView(board, index) {
  const failed = state.reviewStatus === "error";
  return shell(`<div class="review-layout"><section class="review-board"><div class="review-position-head"><div><span class="eyebrow">${t("review.position", "Position")}</span><strong>${t("review.moveOf", "Move {i} of {total}", { i: index, total: state.game.history.length })}</strong></div><span class="review-board-tools"><button class="btn btn-light btn-sm" data-action="review-flip">${icon("rotate",14)} ${t("review.flipBoard", "Flip board")}</button></span></div><div class="eval-wrap"><div class="eval-side"><span>${t("review.black", "Black")}</span><div class="eval-bar"><div class="eval-white" style="height:50%"></div></div><span>${t("review.white", "White")}</span></div>${boardHTML(board,{ interactive:false, review:true, orientation:state.boardOrientation })}</div></section><aside class="stack"><section class="card analysis-progress-card"><div class="analysis-orb">${failed ? icon("x",24) : icon("sparkles",24)}</div><div><div class="eyebrow">${t("review.boardCallsEngine", "BoardCalls engine")}</div><h2>${failed ? t("review.analysisInterrupted", "Analysis interrupted") : `${t("review.analyzingGame", "Analyzing game…")} ${state.reviewProgress}%`}</h2><p>${failed ? t("review.savedGameIntact", "Game saved, analysis may resume later.") : t("review.evaluatingEvery", "Evaluating every move…")}</p></div><div class="analysis-progress"><span style="width:${state.reviewProgress}%"></span></div>${failed ? `<button class="btn btn-primary wide" data-action="retry-analysis">${t("review.retryAnalysis", "Retry analysis")}</button>` : `<small>${t("review.canLeaveScreen", "You can safely leave this screen.")}</small>`}</section></aside></div>`);
}

function reviewSummaryTable(analysis) {
  const categories = ["Brilliant", "Great Move", "Best Move", "Excellent", t("game.connectionGood","Good"), "Book", "Inaccuracy", "Mistake", "Blunder", "Missed Win"];
  return `<section class="card card-pad classification-summary"><div class="summary-table-head"><strong>${t("review.moveQuality", "Move quality")}</strong><span>${t("review.white", "White")}</span><span>${t("review.black", "Black")}</span></div>${categories.map(category => `<div class="summary-table-row"><span class="summary-quality-name">${qualityMarkerHTML(category)}${category}</span>${["w","b"].map(color => { const count = analysis.counts[color]?.[category] || 0; return `<button data-review-category="${category}" data-review-color="${color}" ${count ? "" : "disabled"}>${count}</button>`; }).join("")}</div>`).join("")}</section>`;
}

function phaseIndicator(metrics) {
  if (!metrics) return `<span class="phase-indicator none" title="This phase did not occur">—</span>`;
  const symbol = metrics.score >= 90 ? "★" : metrics.score >= 75 ? "✓" : "!";
  const level = metrics.score >= 90 ? "strong" : metrics.score >= 75 ? "good" : "weak";
  return `<span class="phase-indicator ${level}" title="${metrics.accuracy}% accuracy · ${metrics.averageCentipawnLoss} average centipawn loss">${symbol}<small>${metrics.score}</small></span>`;
}

function gameRatingHTML(analysis) {
  const whiteName = state.playerColor === "w" ? state.user.username : opponent().username;
  const blackName = state.playerColor === "b" ? state.user.username : opponent().username;
  return `<section class="card card-pad game-rating-card"><div class="section-head"><div><div class="eyebrow">${t("review.enginePerformance", "Engine performance")}</div><h2>${t("review.estimatedPerformance", "Estimated performance")}</h2></div><span class="badge">${t("review.basedOnAccuracy", "Based on accuracy")}</span></div>
    <div class="game-rating-players"><div class="white">${profileName(whiteName)}<small>${t("review.white", "White")}</small><strong>${analysis.gameRating.w ?? "—"}</strong><span>${analysis.accuracy.w}% ${t("review.accuracy", "accuracy")} · ${analysis.averageCentipawnLoss.w} ACPL</span></div><div class="black">${profileName(blackName)}<small>${t("review.black", "Black")}</small><strong>${analysis.gameRating.b ?? "—"}</strong><span>${analysis.accuracy.b}% ${t("review.accuracy", "accuracy")} · ${analysis.averageCentipawnLoss.b} ACPL</span></div></div>
    <p class="muted" style="margin:8px 0 0"><small>${t("review.ratingDisclaimer", "Estimated from accuracy score using a standard performance rating formula. Not a FIDE rating.")}</small></p>
    <div class="phase-rating-table"><div class="phase-rating-head"><strong>${t("review.phase", "Phase")}</strong><span>${t("review.white", "White")}</span><span>${t("review.black", "Black")}</span></div>${[["opening",t("review.opening", "Opening")],["middlegame",t("review.middlegame", "Middlegame")],["endgame",t("review.endgame", "Endgame")]].map(([phase,label]) => `<div class="phase-rating-row"><strong>${label}</strong>${phaseIndicator(analysis.phases.w?.[phase])}${phaseIndicator(analysis.phases.b?.[phase])}</div>`).join("")}</div>
  </section>`;
}

function engineRecommendationHTML(record) {
  if (!record?.analysis) return "";
  const principalVariation = record.analysis.principalVariation?.join(" ") || "No reliable continuation available.";
  return `<section class="card card-pad engine-recommendation"><div class="section-head"><div><div class="eyebrow">Engine recommendation</div><h3>${record.analysis.bestNotation || "No legal move"}</h3></div><span class="badge">${record.analysis.moveAccuracy.toFixed(1)}% move accuracy</span></div><div class="line-toggle"><button class="${state.reviewMode === "played" ? "active" : ""}" data-action="review-show-played">Played · ${record.notation}</button><button class="${state.reviewMode === "best" ? "active" : ""}" data-action="review-show-best" ${record.suggestion ? "" : "disabled"}>Best · ${record.analysis.bestNotation || "—"}</button></div><p><strong>Best continuation:</strong> ${principalVariation}</p><small>${state.reviewAnalysis.engine} · depth ${state.reviewAnalysis.depth}</small></section>`;
}

function reviewView() {
  if (!state.game?.history?.length) return shell(`<section class="card card-pad empty-state">${icon("barChart",36)}<h2 style="margin:12px 0 5px;color:var(--ink)">${t("review.noSavedMoves", "No saved moves to review")}</h2><p>${t("review.finishGameFirst", "Finish the game first to review it.")}</p><button class="btn btn-primary btn-sm" data-view="home">${t("review.backHome2", "Go back home")}</button></section>`);
  const index = Math.min(state.reviewIndex, state.game.snapshots.length - 1);
  const board = state.game.snapshots[index];
  if (state.reviewStatus === "idle") queueMicrotask(() => startReviewAnalysis());
  if (state.reviewStatus !== "complete") return analysisProgressView(board, index);
  const analysis = reviewAnalytics();
  const record = index ? analysis.records[index - 1] : null;
  const evaluationPayload = index ? record?.analysis?.evaluationAfter : analysis.records[0]?.analysis?.evaluationBefore;
  const evaluation = evaluationDisplay(evaluationPayload);
  const whiteShare = Math.max(8, Math.min(92, 50 + evaluation.score * 6));
  const [title, explanation] = effectiveReviewExplanation(record);
  const label = effectiveReviewClassification(record);
  const [symbol, color] = classificationMeta(label);
  const trial = state.reviewTrial;
  const playerColorName = state.playerColor === "w" ? "White" : "Black";
  const opponentColorName = state.playerColor === "w" ? "Black" : "White";
  const playerAccuracy = analysis.accuracy[state.playerColor];
  const opponentAccuracy = analysis.accuracy[state.playerColor === "w" ? "b" : "w"];
  const recommendedPosition = state.reviewMode === "best" ? bestMovePosition(index, record) : null;
  const reviewBoard = recommendedPosition?.board || board;
  const reviewHighlight = recommendedPosition?.lastMove || (record ? { from:record.from, to:record.to } : null);
  const reviewMarker = reviewHighlight ? { to: reviewHighlight.to, label: recommendedPosition ? "Best Move" : label } : null;
  const trialBoard = trial ? boardHTML(trial.game.board, {
    interactive: !trial.complete,
    review: false,
    orientation: state.boardOrientation,
    interactionAttr: "data-trial-square",
    selection: trial.selected,
    legalMoves: trial.legal,
    gameContext: trial.game,
    highlightMove: trial.complete ? trial.game.lastMove : null
  }) : "";
  return shell(`<div class="review-layout">
    <section class="review-board">
      <div class="review-position-head"><div><span class="eyebrow">${t("review.position", "Position")}</span><strong>${trial ? t("review.tryAgainBefore", "Try again before the game ends") : index ? t("review.moveOf", "Move {i} of {total}", { i: index, total: state.game.history.length }) : t("review.startingPosition", "Starting position")}</strong></div><span class="review-board-tools"><button class="btn btn-light btn-sm" data-action="review-flip">${icon("rotate",14)} ${t("review.flipBoard", "Flip board")}</button></span></div>
      ${trial ? `<div class="review-trial-banner"><div><strong>${t("review.findBetterMove", "Find a better move")}</strong><p>${trial.complete ? trial.feedback : t("review.selectPieceThen", "Select a piece then click a square to move it")}</p></div><div class="trial-actions">${trial.complete ? `<button class="btn btn-light btn-sm" data-action="reset-review-trial">${t("review.reset", "Reset")}</button>` : ""}${trial.targetRecord.suggestion ? `<button class="btn btn-dark btn-sm" data-action="show-review-answer">${t("review.showSuggestion", "Show suggestion")}</button>` : ""}<button class="btn btn-ghost btn-sm" data-action="exit-review-trial">${t("review.exit", "Exit")}</button></div></div>` : ""}
      <div class="eval-wrap"><div class="eval-side"><span>${t("review.black", "Black")}</span><div class="eval-bar"><span class="eval-score top">${evaluation.score < 0 ? evaluation.text : ""}</span><div class="eval-white" style="height:${whiteShare}%"></div><span class="eval-score bottom">${evaluation.score >= 0 ? evaluation.text : ""}</span></div><span>${t("review.white", "White")}</span></div>${trial ? trialBoard : boardHTML(reviewBoard,{ interactive:false, review:true, orientation:state.boardOrientation, highlightMove:reviewHighlight, reviewMarker })}</div>
      <div class="review-controls"><button class="btn btn-light" data-action="review-start" aria-label="First move" ${index === 0 || trial ? "disabled" : ""}>${icon("skipBack",16)}</button><button class="btn btn-light" data-action="review-prev" aria-label="Previous move" ${index === 0 || trial ? "disabled" : ""}>${icon("chevronLeft",18)}</button><input class="move-slider" aria-label="Move in game" type="range" min="0" max="${state.game.history.length}" value="${index}" id="review-slider" ${trial ? "disabled" : ""}><button class="btn btn-light" data-action="review-next" aria-label="Next move" ${index === state.game.history.length || trial ? "disabled" : ""}>${icon("chevronRight",18)}</button><button class="btn btn-light" data-action="review-end" aria-label="Last move" ${index === state.game.history.length || trial ? "disabled" : ""}>${icon("skipForward",16)}</button></div>${reviewTimeline(analysis.records)}
    </section>
    <aside class="stack">
      ${reviewSummaryTable(analysis)}
      ${engineRecommendationHTML(record)}
      ${gameRatingHTML(analysis)}
      <section class="card card-pad"><div class="section-head"><div><div class="eyebrow">${t("review.performance", "Performance")}</div><h2>${t("review.gameSummary", "Game summary")}</h2></div><span class="badge">${analysis.result}</span></div><div class="accuracy-grid"><div class="accuracy-card white"><small>${identityLabel(state.user.username, state.user.role)} · ${playerColorName}${t("review. · You", " · You")}</small><strong>${playerAccuracy}%</strong><div class="accuracy-bar"><span style="width:${playerAccuracy}%"></span></div></div><div class="accuracy-card"><small>${identityLabel(opponent().username, opponent().role)} · ${opponentColorName}</small><strong>${opponentAccuracy}%</strong><div class="accuracy-bar"><span style="width:${opponentAccuracy}%"></span></div></div></div><div class="review-stat-grid"><div class="stat"><small>${t("review.blunder", "Blunders")}</small><strong>${analysis.counts[state.playerColor]?.Blunder || 0}</strong></div><div class="stat"><small>${t("review.mistake", "Mistakes")}</small><strong>${analysis.counts[state.playerColor]?.Mistake || 0}</strong></div><div class="stat"><small>${t("review.inaccuracies", "Inaccuracies")}</small><strong>${analysis.counts[state.playerColor]?.Inaccuracy || 0}</strong></div><div class="stat"><small>${t("review.best", "Best moves")}</small><strong>${analysis.counts[state.playerColor]?.["Best Move"] || 0}</strong></div><div class="stat"><small>${t("review.brilliant", "Brilliant")}</small><strong>${analysis.counts[state.playerColor]?.Brilliant || 0}</strong></div><div class="stat"><small>${t("review.yourBestMove", "Your best move")}</small><strong class="compact-value">${analysis.bestMove}</strong></div></div></section>
    <section class="review-callout ${["Brilliant", "Brilliant Move"].includes(label) ? "brilliant" : ""} ${record?.notation?.endsWith("#") ? "success" : ""}" style="border-left-color:${color}"><h3><span class="classification" style="background:${color}">${symbol}</span>${title}</h3><p>${explanation}</p>${["Mistake","Blunder","Inaccuracy","Missed Win"].includes(label) && record ? `<button class="btn btn-dark btn-sm" style="margin-top:13px" data-action="try-again">${t("review.tryBetterMove", "Try a better move")}${record.bestAlternative ? ` · ${record.bestAlternative}` : ""}</button>` : ""}</section>
      <section class="card card-pad review-insights"><div><small>${t("review.biggestTurningPoint", "Biggest turning point")}</small><strong>${analysis.turningPoint ? `${analysis.turningPoint.notation} · ${analysis.turningPoint.classification}` : t("review.noMajorSwing", "No major swing")}</strong></div><div><small>${t("review.biggestMissedWin", "Biggest missed win")}</small><strong>${analysis.biggestMiss ? `${analysis.biggestMiss.notation} · ${analysis.biggestMiss.classification}` : t("review.none", "None")}</strong></div></section>
      <section class="card card-pad"><div class="section-head"><div><h3>${t("review.moveByMove", "Move by move")}</h3><p class="muted">${t("review.selectAnyMove", "Select any move to see its review.")}</p></div></div><div class="review-list">${effectiveReviewMoveList(analysis)}</div></section>
      <div class="row"><button class="btn btn-primary grow" data-action="rematch">${icon("rotate",16)} ${t("review.rematch", "Rematch")}</button><button class="btn btn-light grow" data-view="home">${t("review.backHome2", "Go back home")}</button></div>
    </aside>
  </div>`);
}

function signedRatingChange(change) {
  if (!change) return t("result.noChange","No change");
  return `${change > 0 ? "+" : "−"}${Math.abs(change)}`;
}

function ratedResultHTML() {
  const current = safeRating(state.user.rating);
  const starting = Number(state.matchRatingStart) || current;
  const result = state.ratingResult || { before: starting, after: current, change: current - starting };
  const tone = result.change > 0 ? "gain" : result.change < 0 ? "loss" : "neutral";
  return `<div class="rating-change rating-result">
    <div class="rating-result-head"><small>${t("result.rapidRating", "Rapid rating")}</small><span class="rating-delta ${tone}">${signedRatingChange(result.change)}</span></div>
    <div class="rating-result-values"><div><small>${t("result.before2", "Before")}</small><strong>${result.before}</strong></div><span class="rating-result-arrow" aria-hidden="true">${icon("arrow",20)}</span><div><small>${t("result.newRating2", "New rating")}</small><strong>${result.after}</strong></div></div>
  </div>`;
}

function rematchSettingsHTML(request = state.rematchRequest) {
  const settings = request?.settings || {
    minutes: Number(state.setup.minutes === "custom" ? state.setup.custom : state.setup.minutes) || 5,
    mode: state.setup.mode,
    rated: state.setup.rated !== false
  };
  return `<div class="rematch-settings"><span>${settings.minutes} min</span><span>${settings.mode === "call" ? t("result.callMode", "Call mode") : t("result.chatOnly", "Chat only")}</span><span>${settings.rated === false ? t("result.casual2", "Casual") : t("result.rated2", "Rated")}</span><span>${t("result.colorsSwap", "Colors swap")}</span></div>`;
}

function onlineResultActionsHTML() {
  const request = state.rematchRequest;
  if (request?.direction === "outgoing" || request?.status === "sending") {
    return `<div class="rematch-pending"><strong>${t("result.rematchRequestSent", "Rematch request sent")}</strong><p>${t("result.waitingFor", "Waiting for")} ${identityLabel(request.player?.username || opponent().username, request.player?.role || opponent().role)} ${t("result.toRespond2", "to respond")}</p>${rematchSettingsHTML(request)}</div><div class="row"><button class="btn btn-light grow" data-action="cancel-rematch" ${request.id ? "" : "disabled"}>${t("result.cancelRequest", "Cancel request")}</button><button class="btn btn-dark grow review-game-cta" data-action="open-review">${icon("barChart",16)} ${t("game.review")}</button></div>`;
  }
  if (request?.direction === "incoming") {
    return `<div class="rematch-pending incoming"><strong>${identityLabel(request.player?.username || opponent().username, request.player?.role || opponent().role)} ${t("result.wantsRematch2", "Wants rematch")}</strong>${rematchSettingsHTML(request)}</div><div class="row"><button class="btn btn-primary grow" data-action="open-rematch-request">${t("result.respond2", "Respond")}</button><button class="btn btn-dark grow review-game-cta" data-action="open-review">${icon("barChart",16)} ${t("game.review")}</button></div>`;
  }
  return `<div class="row"><button class="btn btn-primary grow" data-action="rematch">${icon("rotate",16)} ${t("review.rematch", "Rematch")}</button><button class="btn btn-dark grow review-game-cta" data-action="open-review">${icon("barChart",16)} ${t("game.review")}</button></div>`;
}

function resultOverlay() {
  const won = state.game?.winner === state.playerColor;
  const draw = !state.game?.winner;
  const practice = state.setup.type === "practice";
  const winner = won ? state.user : opponent();
  const reason = state.game?.status === "resigned" ? t("result.byResignation","by resignation") : state.game?.status === "timeout" ? t("result.onTime","on time") : state.game?.status === "checkmate" ? t("result.byCheckmate","by checkmate") : state.game?.status === "stalemate" ? t("result.byStalemate","by stalemate") : t("result.byDraw","by draw");
  return `<div class="result-overlay"><section class="result-card"><div class="result-head"><div class="trophy">${icon(draw ? "shield" : "trophy",34)}</div><div class="result-avatars">${avatar(state.user.username, "lg")}${practice ? avatar(opponent().username, "lg dark", opponent().avatar) : profileAvatar(opponent().username, "lg dark", opponent().avatar)}</div><h2>${draw ? t("result.drawn", "Game drawn") : won ? t("result.victory", "Victory!") : t("result.defeat", "Good game")}</h2><p>${draw ? t("result.evenBattle","An even battle.") : `${identityLabel(winner.username, winner.role)} wins ${reason}.`}</p>${practice ? "" : `<button class="result-profile-link" data-profile="${escapeHTML(opponent().username)}">View ${identityLabel(opponent().username, opponent().role)}'s profile</button>`}</div><div class="result-body stack">
    ${practice ? `<div class="rating-change"><div><small class="muted">${t("result.practiceGame", "Practice game")}</small><strong>${escapeHTML(state.practice.bot?.name || "Bot")}</strong></div><span class="badge">${t("result.noRatingChange", "No rating change")}</span></div>` : state.setup.rated === false ? `<div class="rating-change"><div><small class="muted">${t("result.casualGame", "Casual game")}</small><strong>${t("result.noRatingImpact", "No rating impact")}</strong></div><span class="badge">±0</span></div>` : ratedResultHTML()}
    <div class="stats-row"><div class="stat"><small>${t("result.movesStat", "Moves stat")}</small><strong>${state.game.history.length}</strong></div><div class="stat"><small>${t("result.engineReview", "Engine review")}</small><strong style="font-size:16px">${t("result.ready2", "Ready")}</strong></div><div class="stat"><small>${t("result.timeLeft", "Time left")}</small><strong style="font-size:16px">${formatClock(state.game.clocks[state.playerColor])}</strong></div></div>
    ${practice ? `<div class="row"><button class="btn btn-primary grow" data-action="practice-rematch">${icon("rotate",16)} ${t("result.rematchBot", "Rematch bot")}</button><button class="btn btn-dark grow review-game-cta" data-action="open-review">${icon("barChart",16)} ${t("game.review")}</button></div><div class="row"><button class="btn btn-light grow" data-view="practice">${t("result.changeBot", "Change bot")}</button><button class="btn btn-ghost grow" data-view="practice">${t("result.backToPractice", "Back to practice")}</button></div>` : `${onlineResultActionsHTML()}<button class="btn btn-ghost wide btn-sm" data-view="home">${t("result.backToHome", "Back to home")}</button>`}
  </div></section></div>`;
}

function legacyFriendsView() {
  const friendCards = state.friends.length
    ? state.friends.map(friend => `<article class="friend-card" data-friend-name="${escapeHTML(friend.username.toLowerCase())}">${profileAvatar(friend.username, "", friend.avatar)}<span class="status ${friend.online ? "online" : ""}"></span><div class="grow">${profileName(friend.username)}<div class="muted" style="font-size:11px">${friend.rating} rating · ${friend.inGame ? "In a game" : friend.online ? "Online" : "Offline"}</div></div><div class="actions"><button class="btn btn-primary btn-sm" data-action="challenge-friend" data-friend-id="${friend.id}" ${friend.online && !friend.inGame ? "" : "disabled"}>${icon("play",13)} ${friend.inGame ? "In game" : "Challenge"}</button><button class="btn btn-light btn-sm" data-action="remove-friend" data-friend-id="${friend.id}" data-name="${escapeHTML(friend.username)}">Remove</button><button class="btn btn-ghost btn-sm" data-action="block-user" data-user-id="${friend.id}" data-name="${escapeHTML(friend.username)}">Block</button></div></article>`).join("")
    : `<div class="empty-state">${icon("users",32)}<h3 style="margin:12px 0 4px;color:var(--ink)">0 friends</h3><p>Your account starts with no friends. Add a registered BoardCalls player by their exact username.</p></div>`;
  const requests = state.friendRequests.length ? `<section class="card card-pad"><div class="section-head"><div><h2>Friend Requests</h2><p class="muted">Accept, decline, or block the sender</p></div><span class="badge">${state.friendRequests.length}</span></div><div class="stack">${state.friendRequests.map(request => `<article class="friend-card">${profileAvatar(request.player.username,"",request.player.avatar)}<div class="grow">${profileName(request.player.username)}<div class="muted" style="font-size:11px">${request.player.rating} rating</div></div><div class="actions"><button class="btn btn-primary btn-sm" data-action="friend-request" data-request-id="${request.id}" data-response="accept">Accept</button><button class="btn btn-light btn-sm" data-action="friend-request" data-request-id="${request.id}" data-response="decline">Decline</button><button class="btn btn-ghost btn-sm" data-action="friend-request" data-request-id="${request.id}" data-response="block">Block</button></div></article>`).join("")}</div></section>` : "";
  const outgoing = state.outgoingRequests.length ? `<section class="card card-pad"><h3>Sent requests</h3>${state.outgoingRequests.map(request => `<div class="friend-row">${profileAvatar(request.player.username,"",request.player.avatar)}<div class="grow">${profileName(request.player.username)}<div class="muted" style="font-size:11px">Awaiting response</div></div><span class="badge">Pending</span></div>`).join("")}</section>` : "";
  const challengeCards = state.challenges.length ? `<section class="card card-pad"><div class="section-head"><div><h2>Game challenges</h2><p class="muted">Challenges expire after 60 seconds</p></div></div>${state.challenges.map(challenge => `<article class="friend-card">${profileAvatar(challenge.player?.username || "Player","",challenge.player?.avatar)}<div class="grow">${profileName(challenge.player?.username || "Player")}<div class="muted" style="font-size:11px">${challenge.settings.minutes} min · ${challenge.settings.mode === "call" ? "Call Mode" : "Chat Only"} · ${challenge.settings.rated ? "Rated" : "Casual"}</div></div><div class="actions">${challenge.direction === "incoming" ? `<button class="btn btn-primary btn-sm" data-action="challenge-response" data-challenge-id="${challenge.id}" data-response="accept">Accept</button><button class="btn btn-light btn-sm" data-action="challenge-response" data-challenge-id="${challenge.id}" data-response="decline">Decline</button>` : `<button class="btn btn-light btn-sm" data-action="cancel-challenge" data-challenge-id="${challenge.id}">Cancel challenge</button>`}</div></article>`).join("")}</section>` : "";
  return shell(`<div class="page-grid"><div class="stack">
    ${requests}${challengeCards}<section class="card card-pad"><div class="section-head"><div><h2>Your friends</h2><p class="muted">Only accepted friends appear in this list.</p></div><span class="badge">${state.friendsOnline} online · ${state.friends.length} total</span></div><div class="search-box">${icon("search",18)}<input id="friend-search" placeholder="Search your friends" ${state.friends.length ? "" : "disabled"}></div><div id="friend-list" class="stack" style="margin-top:17px">${friendCards}</div></section>
  </div><aside class="stack"><section class="card invite-box"><div class="eyebrow" style="color:#f2aaa6">Real accounts only</div><h2 style="margin-bottom:7px">Build your friend list</h2><p style="font-size:12px;color:rgba(255,255,255,.67)">Search a registered username and send a request. Friendships are mutual.</p></section><section class="card card-pad"><h3>Find by username</h3><p class="muted" style="font-size:12px">Enter the exact username of a real BoardCalls account.</p><form id="find-friend-form" class="stack"><div class="input-wrap"><span class="field-icon">${icon("at",17)}</span><input name="username" placeholder="Enter exact username" autocomplete="off" required></div><div class="row"><button class="btn btn-primary grow">${icon("plus",14)} Send request</button><button type="button" class="btn btn-light grow" data-action="view-profile-search">View profile</button></div></form></section>${outgoing}</aside></div>`);
}

function friendsView() {
  if (!["friends", "chats"].includes(state.friendsTab)) state.friendsTab = "friends";
  const socialCount = state.friendRequests.length + state.challenges.filter(challenge => challenge.direction === "incoming").length;
  const tabs = `<div class="friends-tabs" role="tablist">${[["friends",t("nav.friends", "Friends"),socialCount],["chats",t("nav.chat", "Chat"),state.chatUnread]].map(([tab,label,count]) => `<button role="tab" aria-selected="${state.friendsTab === tab}" class="${state.friendsTab === tab ? "active" : ""}" data-friends-tab="${tab}">${label}${count ? `<span>${Math.min(99,count)}</span>` : ""}</button>`).join("")}</div>`;
  const findPlayer = `<aside class="stack"><section class="card invite-box"><div class="eyebrow" style="color:#f2aaa6">BoardCalls</div><h2 style="margin-bottom:7px">${t("friends.add", "Add friend")}</h2><p style="font-size:12px;color:rgba(255,255,255,.67)">${t("nav.friends", "Friends")}</p></section><section class="card card-pad"><h3>${t("friends.add", "Add friend")}</h3><p class="muted" style="font-size:12px">BoardCalls</p><form id="find-friend-form" class="stack"><div class="input-wrap"><span class="field-icon">${icon("at",17)}</span><input name="username" maxlength="20" placeholder="${t("settings.username", "Username")}" aria-label="${t("settings.username", "Username")}" autocomplete="off" required></div><div class="row"><button type="submit" class="btn btn-primary grow">${icon("plus",14)} ${t("friends.add", "Add friend")}</button><button type="button" class="btn btn-light grow" data-action="view-profile-search">${t("nav.profile", "Profile")}</button></div></form></section></aside>`;
  if (state.friendsTab === "friends") {
    const incomingChallenges = state.challenges.filter(challenge => challenge.direction === "incoming").map(challenge => `<article class="friend-card challenge-card">${profileAvatar(challenge.player?.username || "Player","",challenge.player?.avatar)}<div class="grow">${profileName(challenge.player?.username || "Player","",challenge.player?.role)}<div class="muted" style="font-size:11px">${challengeDetailsHTML(challenge)}</div></div><div class="actions"><button class="btn btn-primary btn-sm" data-action="challenge-response" data-challenge-id="${challenge.id}" data-response="accept">${t("common.accept", "Accept")}</button><button class="btn btn-light btn-sm" data-action="challenge-response" data-challenge-id="${challenge.id}" data-response="decline">${t("common.decline", "Decline")}</button></div></article>`).join("");
    const requests = state.friendRequests.map(request => `<article class="friend-card">${profileAvatar(request.player.username,"",request.player.avatar)}<div class="grow">${profileName(request.player.username,"",request.player.role)}<div class="muted" style="font-size:11px">${request.player.rating} ${t("profile.rating", "rating")}</div></div><div class="actions"><button class="btn btn-primary btn-sm" data-action="friend-request" data-request-id="${request.id}" data-response="accept">${t("common.accept", "Accept")}</button><button class="btn btn-light btn-sm" data-action="friend-request" data-request-id="${request.id}" data-response="decline">${t("common.decline", "Decline")}</button><button class="btn btn-ghost btn-sm" data-action="friend-request" data-request-id="${request.id}" data-response="block">${t("common.block", "Block")}</button></div></article>`).join("");
    const sent = state.outgoingRequests.map(request => `<div class="friend-row">${profileAvatar(request.player.username,"",request.player.avatar)}<div class="grow">${profileName(request.player.username,"",request.player.role)}<div class="muted" style="font-size:11px">${t("friends.waiting", "Waiting")}</div></div><span class="badge">${t("challenge.sent", "Pending")}</span></div>`).join("");
    const friendCards = state.friends.length ? state.friends.map(friend => `<article class="friend-card" data-friend-name="${escapeHTML(friend.username.toLowerCase())}">${profileAvatar(friend.username,"",friend.avatar)}<span class="status ${friend.online ? "online" : ""}"></span><div class="grow">${profileName(friend.username,"",friend.role)}<div class="muted" style="font-size:11px">${friend.rating} ${t("profile.rating", "rating")} · ${friend.inGame ? t("common.inGame", "In a game") : friend.online ? t("common.online", "Online") : t("common.offline", "Offline")}</div></div><div class="actions"><button class="btn btn-primary btn-sm" data-action="challenge-friend" data-friend-id="${friend.id}" ${friend.online && !friend.inGame ? "" : "disabled"}>${icon("play",13)} ${friend.inGame ? t("common.inGame", "In a game") : t("common.challenge", "Challenge")}</button><button class="btn btn-light btn-sm" data-action="open-friend-chat" data-friend-id="${friend.id}">${icon("message",13)} ${t("nav.chat", "Chat")}</button><button class="btn btn-light btn-sm" data-profile="${escapeHTML(friend.username)}">${t("nav.profile", "Profile")}</button><button class="btn btn-ghost btn-sm" data-action="remove-friend" data-friend-id="${friend.id}" data-name="${escapeHTML(friend.username)}">${t("common.remove", "Remove")}</button><button class="btn btn-ghost btn-sm" data-action="block-user" data-user-id="${friend.id}" data-name="${escapeHTML(friend.username)}">${t("common.block", "Block")}</button></div></article>`).join("") : `<div class="empty-state">${icon("users",32)}<h3>${t("friends.zeroFriends", "No friends yet")}</h3><p>${t("friends.zeroFriendsHint", "Find friends to start chatting")}</p></div>`;
    const socialSections = `${incomingChallenges ? `<section class="card card-pad incoming-challenges"><div class="section-head"><div><h2>${t("challenge.incoming", "Incoming challenges")}</h2><p class="muted">${t("challenge.friend", "Game challenges")}</p></div><span class="badge">${state.challenges.filter(challenge => challenge.direction === "incoming").length}</span></div><div class="stack">${incomingChallenges}</div></section>` : ""}${requests ? `<section class="card card-pad"><div class="section-head"><div><h2>${t("friends.requests", "Friend requests")}</h2><p class="muted">${t("common.accept", "Accept")} · ${t("common.decline", "Decline")} · ${t("common.block", "Block")}</p></div><span class="badge">${state.friendRequests.length}</span></div><div class="stack">${requests}</div></section>` : ""}`;
    return shell(`${tabs}<div class="page-grid"><div class="stack">${socialSections}<section class="card card-pad"><div class="section-head"><div><h2>${t("friends.list", "Friends list")}</h2><p class="muted">BoardCalls</p></div><span class="badge">${state.friendsOnline} ${t("common.online", "online")} · ${state.friends.length}</span></div><div class="search-box">${icon("search",18)}<input id="friend-search" aria-label="${t("nav.friends", "Friends")}" placeholder="${t("nav.friends", "Friends")}" ${state.friends.length ? "" : "disabled"}></div><div id="friend-list" class="stack" style="margin-top:17px">${friendCards}</div></section>${sent ? `<section class="card card-pad"><h2>${t("friends.sent", "Sent requests")}</h2>${sent}</section>` : ""}</div>${findPlayer}</div>`);
  }
  const conversations = state.conversations.length ? state.conversations.map(conversation => `<button class="conversation-row ${state.activeConversation?.id === conversation.id ? "active" : ""}" data-action="open-conversation" data-conversation-id="${conversation.id}">${avatar(conversation.friend.username,"",conversation.friend.avatar)}<span class="grow">${profileName(conversation.friend.username,"",conversation.friend.role,conversation.friend.countryCode)}<small>${escapeHTML(conversation.latestMessage?.text || t("friends.startConversation", "Start a conversation"))}</small></span><span class="conversation-meta"><time>${conversation.latestMessage ? gameWhen(conversation.latestMessage.createdAt) : ""}</time>${conversation.unreadCount ? `<b>${Math.min(99,conversation.unreadCount)}</b>` : ""}</span></button>`).join("") : `<div class="empty-state">${icon("message",34)}<h3>${t("friends.noConversationsYet", "No conversations yet")}</h3><p>${t("friends.openChatFromCard", "Open chat from a friend's card")}</p><button class="btn btn-light btn-sm" data-friends-tab="friends">${t("friends.viewFriends", "View friends")}</button></div>`;
  const active = state.activeConversation;
  const messages = state.directChatStatus === "loading" ? `<div class="empty-state"><span class="spinner"></span><p>${t("friends.loadingMessages", "Loading messages")}</p></div>` : state.directMessages.length ? state.directMessages.map(message => `<div class="direct-message ${message.mine ? "mine" : "theirs"}"><div class="direct-message-bubble"><p>${escapeHTML(message.text)}</p><small>${new Date(message.createdAt).toLocaleString([], { month:"short", day:"numeric", hour:"2-digit", minute:"2-digit" })}</small></div>${message.mine ? "" : `<button class="message-report" data-action="report-direct-message" data-message-id="${message.id}" title="${t("friends.reportMessage", "Report message")}">${icon("flag",13)}</button>`}</div>`).join("") : `<div class="empty-state">${icon("message",30)}<h3>${t("friends.sayHello", "Say hello")}</h3><p>${t("friends.messagesPrivate", "Private messages stay between you and your friend")}</p></div>`;
  const panel = active ? `<section class="direct-chat-panel"><header><button class="btn btn-ghost btn-icon chat-mobile-back" data-action="close-conversation">${icon("chevronLeft",18)}</button>${profileAvatar(active.friend.username,"",active.friend.avatar)}<div class="grow">${profileName(active.friend.username,"",active.friend.role)}<small>${active.friend.online ? t("friends.online", "Online") : t("friends.offline", "Offline")}</small></div><button class="btn btn-light btn-sm" data-profile="${escapeHTML(active.friend.username)}">${t("friends.profile", "View profile")}</button></header><div class="direct-message-list" id="direct-message-list">${messages}</div>${active.canMessage ? `<form id="direct-chat-form" class="direct-chat-compose"><input type="hidden" name="conversationId" value="${active.id}"><input name="message" maxlength="2000" autocomplete="off" placeholder="${t("friends.messagePlaceholder", "Message...")} ${escapeHTML(active.friend.username)}" aria-label="${t("friends.privateMessage", "Private message")}" required><button class="btn btn-primary btn-icon" aria-label="${t("friends.sendMessage", "Send message")}">${icon("send",17)}</button></form>` : `<div class="chat-unavailable">${icon("shield",16)} ${escapeHTML(active.unavailableReason || t("friends.newMessagesUnavailable", "New messages not available"))}</div>`}</section>` : `<section class="direct-chat-panel direct-chat-placeholder"><div class="empty-state">${icon("message",38)}<h3>${t("friends.selectConversation", "Select a conversation")}</h3><p>${t("friends.privateMessagesStay", "Private messages stay on this device")}</p></div></section>`;
  return shell(`${tabs}<section class="card chat-workspace ${active ? "has-active-chat" : ""}"><aside class="conversation-list"><div class="conversation-list-head"><div><h2>${t("friends.privateChats", "Private chats")}</h2><p>${state.chatUnread ? `${state.chatUnread} ${t("friends.unread", "Unread")}` : t("friends.allCaughtUp", "All caught up")}</p></div></div>${conversations}</aside>${panel}</section>`);
}

const practiceBots = [
  { id: "rookie", name: "Rookie Bot", level: "Beginner", elo: "400", desc: "Makes simple mistakes, good for learning piece movement.", piece: "♙" },
  { id: "casual", name: "Casual Bot", level: "Easy", elo: "800", desc: "Plays basic chess but misses tactics.", piece: "♘" },
  { id: "club", name: "Club Bot", level: "Intermediate", elo: "1200", desc: "Develops pieces and finds simple tactics.", piece: "♗" },
  { id: "sharp", name: "Sharp Bot", level: "Strong", elo: "1600", desc: "Punishes blunders and plays solid openings.", piece: "♜" },
  { id: "master", name: "Master Bot", level: "Advanced", elo: "2000", desc: "Strong tactical and positional play.", piece: "♛" },
  { id: "engine", name: "Engine Bot", level: "Expert", elo: "2400+", desc: "Very strong engine-level opponent.", piece: "♚" }
];

function practiceView() {
  const history = state.practiceHistory.length ? `<section class="card card-pad practice-history"><div class="section-head"><div><h2>${t("profile.history", "Match history")}</h2><p class="muted">${t("nav.practice", "Practice")}</p></div></div>${state.practiceHistory.slice(0,6).map(game => `<div class="match-row"><span class="avatar">${escapeHTML(practiceBots.find(bot => bot.id === game.bot?.id)?.piece || "♟")}</span><div class="grow"><strong>${escapeHTML(game.bot?.name || "BoardCalls Bot")}</strong><div class="muted" style="font-size:11px">${t("practice.unlimited", "Unlimited time")} · ${game.moveCount} ${t("game.moves", "moves")} · ${gameWhen(game.completedAt)}</div></div><span class="badge ${game.result === "loss" ? "red" : ""}">${game.result === "win" ? t("result.victory", "Won") : game.result === "loss" ? t("result.defeat", "Lost") : t("result.drawn", "Draw")}</span><button class="btn btn-ghost btn-icon" data-action="review-practice" data-game-id="${game.id}" aria-label="${t("game.review", "Review Game")}">${icon("barChart",17)}</button></div>`).join("")}</section>` : "";
  const availability = nativeConfig.isNative ? `<span class="offline-practice-note">${icon("shield",14)} ${t("practice.availableOffline", "Available offline")} · No login required</span>` : "";
  return shell(`<section class="practice-hero"><div><div class="eyebrow">BoardCalls ${t("nav.practice", "Practice")}</div><h2>${t("nav.practice", "Practice")}</h2><p>${t("home.heroBody", "Train against a chess engine and review every move.")}</p>${availability}</div><div class="practice-shield">${icon("shield",34)}<strong>${t("nav.practice", "Practice")}</strong><span>${t("practice.unlimited", "Unlimited time")}</span></div></section><section class="practice-grid">${practiceBots.map(bot => `<article class="card practice-bot-card"><div class="practice-bot-art"><span>${bot.piece}</span><div><small>${t(`practice.${bot.level.toLowerCase()}`, bot.level)}</small><strong>${escapeHTML(bot.name)}</strong></div></div><div class="card-pad"><div class="row between"><span class="badge">${t("profile.rating", "Rating")} ${escapeHTML(bot.elo)}</span><span class="engine-dot" title="${t("practice.localStockfish", "Local Stockfish")}"></span></div><p>${t(`practice.${bot.id}Desc`, bot.desc)}</p><button class="btn btn-primary wide" data-action="choose-practice-bot" data-bot-id="${bot.id}">${t("nav.practice", "Practice")}</button></div></article>`).join("")}</section>${history}`);
}

function gameWhen(value) {
  const timestamp = Number(value);
  if (!Number.isFinite(timestamp)) return t("common.done", "Done");
  const elapsed = Math.max(0, Date.now() - timestamp);
  const locale = normalizeLocale(state.user.preferences?.language || initialLanguage);
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  if (elapsed < 60_000) return relative.format(0, "second");
  if (elapsed < 60 * 60_000) return relative.format(-Math.floor(elapsed / 60_000), "minute");
  if (elapsed < 24 * 60 * 60_000) return relative.format(-Math.floor(elapsed / (60 * 60_000)), "hour");
  if (elapsed < 7 * 24 * 60 * 60_000) return relative.format(-Math.floor(elapsed / (24 * 60 * 60_000)), "day");
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", year: new Date(timestamp).getFullYear() === new Date().getFullYear() ? undefined : "numeric" }).format(new Date(timestamp));
}

function gameHistoryRows(games, { compact = false } = {}) {
  if (!games.length) return `<div class="empty-state" style="padding:${compact ? "26px 10px" : "34px 12px"}">${icon("barChart",30)}<h3 style="margin:10px 0 4px;color:var(--ink)">${t("profile.history", "Match history")}</h3><p>${t("home.readyNext", "Ready for your next move?")}</p><button class="btn btn-primary btn-sm" data-action="quick-match">${t("nav.play", "Play")}</button></div>`;
  return games.map(game => {
    const label = game.result === "win" ? t("result.victory", "Won") : game.result === "loss" ? t("result.defeat", "Lost") : t("result.drawn", "Draw");
    return `<div class="match-row">${profileAvatar(game.opponent.username, "", game.opponent.avatar)}<div class="grow">${profileName(game.opponent.username, "", game.opponent.role)}<div class="muted" style="font-size:11px">${game.minutes} ${t("challenge.minutes", "minutes")} · ${game.moveCount} ${t("game.moves", "moves")} · ${gameWhen(game.completedAt)}</div></div><span class="badge ${game.result === "loss" ? "red" : ""}">${label}</span>${game.plies ? `<button class="btn btn-ghost btn-icon" data-action="review-game" data-game-id="${game.id}" aria-label="${t("game.review", "Review Game")}">${icon("barChart",17)}</button>` : ""}</div>`;
  }).join("");
}

function memberSince() {
  if (!state.user.createdAt) return t("profile.boardCallsMember", "BoardCalls member");
  return `${t("profile.memberSince", "Member since")} ${new Date(state.user.createdAt).toLocaleDateString([], { month: "long", year: "numeric" })}`;
}

function profileView() {
  const finishedGames = state.user.wins + state.user.losses;
  const finished = finishedGames;
  const winRate = finishedGames ? Math.round((state.user.wins / finishedGames) * 100) : 0;
  const staffTools = ["admin", "owner"].includes(state.user.role)
    ? `<section class="card card-pad"><div class="section-head"><div><h3>${t("profile.staffTools", "Staff tools")}</h3><p class="muted">${t("profile.reportsSuspensions", "Reports & suspensions")}</p></div><span class="badge">${escapeHTML(state.user.role)}</span></div><button class="btn btn-primary wide" data-view="admin">${icon("shield",15)} ${t("profile.openModeration", "Open moderation panel")}</button></section>`
    : "";
  return shell(`<div class="page-grid"><div class="stack">
    <section class="card profile-hero"><div class="profile-user">${avatar(state.user.username,"lg")}<div><h2>${profileName(state.user.username, "", state.user.role)}</h2><p>${memberSince()}</p><div class="row" style="margin-top:9px"><span class="badge">${state.recentGames.length} ${t("profile.games", "games")}</span><span class="badge" style="background:rgba(255,255,255,.12);color:white">${icon("shield",11)} BoardCalls</span></div></div><button class="btn btn-light btn-sm" style="margin-left:auto" data-action="edit-profile">${icon("edit",14)} ${t("common.edit", "Edit")}</button></div><div class="profile-stats"><div class="profile-stat"><small>${t("profile.rating", "Rating")}</small><strong>${state.user.rating}</strong></div><div class="profile-stat"><small>${t("profile.wins", "Wins")}</small><strong>${state.user.wins}</strong></div><div class="profile-stat"><small>${t("profile.losses", "Losses")}</small><strong>${state.user.losses}</strong></div><div class="profile-stat"><small>${t("profile.games", "Games")}</small><strong>${finished}</strong></div></div></section>
    <section class="card card-pad"><div class="section-head"><div><h3>${t("profile.history", "Match history")}</h3><p class="muted">BoardCalls</p></div><span class="badge">${state.recentGames.length} ${t("profile.games", "games")}</span></div>${gameHistoryRows(state.recentGames)}</section>
  </div><aside class="stack">
    <section class="card card-pad"><div class="section-head"><div><h3>${t("profile.accountRating", "Account rating")}</h3><p class="muted">${t("profile.currentRapidRating", "Current rapid rating")}</p></div><span class="badge">${t("profile.liveData", "Live data")}</span></div><div class="empty-state" style="padding:22px 12px"><strong style="font-size:34px;color:var(--ink)">${state.user.rating}</strong><p>${t("profile.ratingHistoryHere", "Rating history shows here")}</p></div></section>
    ${staffTools}
    <section class="card card-pad"><div class="section-head"><div><h3>${t("profile.practiceGames", "Practice games")}</h3><p class="muted">${state.practiceHistory.length} ${t("profile.saved", "Saved")}</p></div><button class="link-button" data-view="practice">${t("nav.practice", "Practice")}</button></div>${state.practiceHistory.slice(0,3).map(game => `<div class="lesson-row"><span class="play-mode-icon" style="width:39px;height:39px;margin:0">${practiceBots.find(bot => bot.id === game.bot?.id)?.piece || "♟"}</span><div class="grow"><strong style="font-size:12px">${escapeHTML(game.bot?.name || "BoardCalls Bot")}</strong><div class="muted" style="font-size:9px">${game.moveCount} moves · ${game.result}</div></div><button class="btn btn-ghost btn-icon" data-action="review-practice" data-game-id="${game.id}">${icon("barChart",15)}</button></div>`).join("") || `<div class="empty-state">${t("profile.noPracticeYet", "No practice games yet")}</div>`}</section>
  </aside></div>`);
}

function publicProfileFrame(content) {
  if (state.user.id) return shell(content);
  return `<header class="legal-header"><div class="legal-header-inner"><a class="brand" href="/" data-route="welcome" aria-label="BoardCalls home">${brandMark()}<span class="brand-name">Board<i>Calls</i></span></a><div class="public-header-actions">${themeToggleHTML()}<button class="btn btn-primary btn-sm" data-view="login">${t("profile.logIn", "Log in")}</button></div></div></header><main class="public-profile-public">${content}</main>`;
}

function publicProfileActions(profile) {
  const status = profile.relationship?.status;
  const moderationAction = profile.canModerate
    ? profile.moderation?.accountStatus === "active"
      ? `<button class="btn btn-danger" data-action="admin-ban" data-user-id="${profile.moderationTargetId || ""}" data-name="${escapeHTML(profile.username)}">${t("profile.banUser", "Ban user")}</button>`
      : `<button class="btn btn-primary" data-action="admin-unban" data-user-id="${profile.moderationTargetId || ""}" data-name="${escapeHTML(profile.username)}">${t("profile.unbanUser", "Unban user")}</button>`
    : "";
  if (!state.user.id || status === "guest") return `<button class="btn btn-primary" data-view="login">${t("profile.logInToInteract", "Log in to interact")}</button>`;
  if (status === "self") return `<button class="btn btn-light" data-action="edit-profile">${icon("edit",15)} ${t("profile.editProfile", "Edit profile")}</button>`;
  if (status === "unavailable") return "";
  if (status === "blocked") {
    const blocked = state.blockedUsers.find(player => player.username.toLowerCase() === profile.username.toLowerCase());
    return `<button class="btn btn-light" data-action="unblock-user" data-user-id="${blocked?.id || ""}" ${blocked ? "" : "disabled"}>${t("profile.unblock", "Unblock")}</button>${moderationAction}`;
  }
  if (status === "incoming-request") return `<button class="btn btn-primary" data-action="friend-request" data-request-id="${profile.relationship.requestId}" data-response="accept">Accept</button><button class="btn btn-light" data-action="friend-request" data-request-id="${profile.relationship.requestId}" data-response="decline">Decline</button><button class="btn btn-ghost" data-action="profile-block" data-username="${escapeHTML(profile.username)}">Block</button>${moderationAction}`;
  if (status === "outgoing-request") return `<button class="btn btn-light" disabled>${t("profile.requestSent", "Request sent")}</button><button class="btn btn-ghost" data-action="profile-block" data-username="${escapeHTML(profile.username)}">Block</button>${moderationAction}`;
  if (status === "friends") {
    const friend = state.friends.find(player => player.username.toLowerCase() === profile.username.toLowerCase());
    return `<button class="btn btn-primary" data-action="challenge-friend" data-friend-id="${friend?.id || ""}" ${profile.online && !profile.inGame && friend ? "" : "disabled"}>${icon("play",14)} ${profile.inGame ? t("profile.alreadyInGame", "Already in a game") : profile.online ? t("profile.challenge", "Challenge") : t("profile.offlineStatus", "Offline")}</button><button class="btn btn-light" data-action="open-friend-chat" data-friend-id="${friend?.id || ""}">${icon("message",14)} ${t("profile.chat2", "Chat")}</button><button class="btn btn-light" data-action="remove-friend" data-friend-id="${friend?.id || ""}" data-name="${escapeHTML(profile.username)}">${t("profile.removeFriend", "Remove friend")}</button><button class="btn btn-ghost" data-action="profile-block" data-username="${escapeHTML(profile.username)}">Block</button>${moderationAction}`;
  }
  return `<button class="btn btn-primary" data-action="profile-add-friend" data-username="${escapeHTML(profile.username)}">${icon("plus",14)} ${t("profile.addFriend", "Add friend")}</button><button class="btn btn-ghost" data-action="profile-block" data-username="${escapeHTML(profile.username)}">Block</button>${moderationAction}`;
}

function publicProfileGames(games = []) {
  if (!games.length) return `<div class="empty-state">${icon("barChart",30)}<h3>${t("profile.noPublicMatches", "No public matches")}</h3><p>${t("profile.completedGamesAppear", "Completed matches appear here")}</p></div>`;
  return games.map(game => `<div class="match-row">${profileAvatar(game.opponent.username,"",game.opponent.avatar)}<div class="grow">${profileName(game.opponent.username, "", game.opponent.role)}<div class="muted" style="font-size:11px">${game.minutes} min · ${game.rated ? "Rated" : "Casual"} · ${game.moveCount} moves · ${gameWhen(game.completedAt)}</div></div><span class="badge ${game.result === "loss" ? "red" : ""}">${game.result === "win" ? t("profile.won", "Won") : game.result === "loss" ? t("profile.lost", "Lost") : t("profile.draw", "Draw")}</span>${game.id ? `<button class="btn btn-ghost btn-icon" data-action="review-game" data-game-id="${game.id}" aria-label="Review Game">${icon("barChart",15)}</button>` : ""}</div>`).join("");
}

function publicProfileView() {
  if (state.publicProfileStatus === "loading") return publicProfileFrame(`<section class="card public-profile-card profile-skeleton" aria-label="${t("profile.loadingProfile", "Loading profile")}"><span></span><div><i></i><i></i><i></i></div></section>`);
  if (state.publicProfileStatus === "error" || !state.publicProfile) return publicProfileFrame(`<section class="card card-pad public-profile-error">${icon("user",36)}<h2>${escapeHTML(state.publicProfileError || t("profile.playerNotFound", "Player not found"))}</h2><p>${state.publicProfileError === "Player not found." ? t("profile.checkUsername", "Check username") : t("profile.couldNotLoad", "Could not load")}</p><button class="btn btn-light" data-action="profile-back">${t("profile.back", "Back")}</button></section>`);
  const profile = state.publicProfile;
  const unavailable = profile.relationship?.status === "unavailable";
  return publicProfileFrame(`<div class="public-profile-layout"><div class="stack"><section class="card profile-hero public-profile-hero"><div class="profile-user">${avatar(profile.username,"lg",profile.avatar)}<div><div class="row public-profile-name-row"><h2 class="player-name-wrap">${profileName(profile.username, "", profile.role, profile.countryCode)}</h2>${!profile.limited ? `<span class="status ${profile.online ? "online" : ""}"></span><span class="profile-presence">${profile.inGame ? t("profile.inAGame", "In a game") : profile.online ? t("profile.onlineStatus", "Online status") : t("profile.offlineProfile", "Offline status")}</span>` : ""}</div><p>${profile.createdAt ? `${t("profile.memberSince", "Member since")} ${new Date(profile.createdAt).toLocaleDateString([], { month: "long", year: "numeric" })}` : t("profile.boardCallsMember", "BoardCalls member")}</p></div><button class="btn btn-light btn-sm public-profile-back" data-action="profile-back">${icon("chevronLeft",14)} ${t("profile.back", "Back")}</button></div>${!profile.limited ? `<div class="profile-stats"><div class="profile-stat"><small>${t("profile.currentRapidRatingLabel", "Current rapid rating")}</small><strong>${profile.rating}</strong></div><div class="profile-stat"><small>Wins</small><strong>${profile.wins}</strong></div><div class="profile-stat"><small>Losses</small><strong>${profile.losses}</strong></div><div class="profile-stat"><small>${t("profile.winRate", "Win rate")}</small><strong>${profile.winRate}%</strong></div></div>` : ""}</section>
    ${unavailable ? `<section class="card card-pad interaction-limited">${icon("shield",30)}<h3>${t("profile.cannotInteract", "Cannot interact")}</h3><p>${t("profile.boardCallsLimits", "BoardCalls limits apply")}</p></section>` : `<section class="card card-pad"><div class="section-head"><div><h3>${t("profile.playerActions", "Player actions")}</h3><p class="muted">${profile.relationship?.status === "friends" ? t("profile.youAreFriends", "You are friends") : t("profile.relationshipActions", "Relationship actions")}</p></div></div><div class="public-profile-actions">${publicProfileActions(profile)}</div></section>`}
    ${!profile.limited ? `<section class="card card-pad"><div class="section-head"><div><h3>${t("profile.recentPublicMatches", "Recent public matches")}</h3><p class="muted">Online games only · Practice is kept separate</p></div><span class="badge">${profile.totalGames} ${t("profile.total", "Total")}</span></div>${publicProfileGames(profile.recentGames)}</section>` : ""}</div>
    ${!profile.limited ? `<aside class="stack"><section class="card card-pad public-profile-record"><div class="eyebrow">${t("profile.publicRecord", "Public record")}</div><strong>${profile.rating}</strong><span>${t("profile.currentRapidRatingLabel", "Current rapid rating")}</span><div class="stats-row"><div class="stat"><small>${t("profile.games2", "Games")}</small><strong>${profile.totalGames}</strong></div><div class="stat"><small>${t("profile.draws", "Draws")}</small><strong>${profile.draws}</strong></div><div class="stat"><small>${t("profile.winRate", "Win rate")}</small><strong>${profile.winRate}%</strong></div></div></section><section class="card card-pad"><h3>${t("profile.shareProfile", "Share profile")}</h3><p class="muted">${t("profile.directUrl", "Direct URL")}</p><button class="btn btn-light wide" data-action="copy-profile-link" data-username="${escapeHTML(profile.username)}">${icon("copy",15)} ${t("profile.copyProfileLink", "Copy profile link")}</button></section></aside>` : ""}</div>`);
}

const settingsSections = [
  ["Account","user"],["Appearance","sparkles"],["Language","globe"],["Gameplay","play"],["Notifications","bell"],["Audio & camera","video"],["Privacy","shield"],["Blocked users","users"]
];
const settingsTranslationKeys = { Account:"settings.account", Appearance:"settings.appearance", Language:"settings.language", Gameplay:"settings.gameplay", Notifications:"nav.notifications", "Audio & camera":"settings.audio", Privacy:"settings.privacy", "Blocked users":"settings.blocked" };
function settingsLabel(label) { return t(settingsTranslationKeys[label] || "", label); }

function suspensionView() {
  const suspension = state.user.suspension || {};
  const expiration = suspension.permanent ? "Permanent" : suspension.expiresAt ? new Date(suspension.expiresAt).toLocaleString() : "Until further notice";
  return `<main class="suspension-page"><section class="suspension-card">${brandLogo(false,true)}<span class="suspension-icon">${icon("shield",34)}</span><div><div class="eyebrow">${t("profile.accountStatus", "Account status")}</div><h1>${t("profile.accountSuspended", "Account suspended")}</h1><p>${t("profile.yourSuspended", "Your account is suspended")}</p></div><div class="suspension-details"><div><small>${t("profile.reason", "Reason")}</small><strong>${escapeHTML(suspension.reason || "Please contact BoardCalls support for details.")}</strong></div><div><small>${t("profile.duration", "Duration")}</small><strong>${escapeHTML(suspension.duration || expiration)}</strong></div>${!suspension.permanent && suspension.expiresAt ? `<div><small>${t("profile.accessReturns", "Access returns at")}</small><strong>${escapeHTML(expiration)}</strong></div>` : ""}</div><p class="muted">Ranked games, challenges, private chat, Call Mode, and friend interactions are unavailable while this suspension is active.</p><button class="btn btn-light wide" data-action="logout">${icon("logOut",15)} ${t("profile.logOut", "Log out")}</button></section></main>`;
}

async function refreshAdmin(query = state.admin.query) {
  if (!["admin", "owner"].includes(state.user.role)) return;
  state.admin.status = "loading";
  state.admin.query = String(query || "").trim();
  if (state.view === "admin") render();
  try {
    const result = await apiRequest(`/api/admin${state.admin.query ? `?query=${encodeURIComponent(state.admin.query)}` : ""}`);
    state.admin = { users: result.users || [], reports: result.reports || [], history: result.history || [], query: state.admin.query, status: "ready" };
  } catch (error) {
    state.admin.status = "error";
    toast(error.message);
  }
  if (state.view === "admin") render();
}

function adminView() {
  if (!["admin", "owner"].includes(state.user.role)) return shell(`<section class="card card-pad interaction-limited">${icon("shield",34)}<h2>${t("admin.accessDenied", "Access denied")}</h2><p>${t("admin.staffOnly", "Staff only")}</p></section>`);
  if (state.admin.status === "loading") return shell(`<section class="card card-pad empty-state"><span class="spinner"></span><h2>${t("admin.loadingModeration", "Loading moderation panel")}</h2></section>`);
  const users = state.admin.users.length ? state.admin.users.map(user => `<article class="admin-user-row">${profileAvatar(user.username,"",user.avatar)}<div class="grow"><div class="player-name-wrap">${profileName(user.username,"",user.role)}</div><small>${escapeHTML(user.email)} · ${user.rating} rating · ${escapeHTML(user.accountStatus)}</small><span>${user.reportsCount} reports · ${user.warningsCount} warnings · ${user.banCount} bans</span></div><div class="actions"><button class="btn btn-light btn-sm" data-profile="${escapeHTML(user.username)}">${t("admin.profile2", "Profile")}</button>${user.id === state.user.id || user.role === "owner" ? "" : user.accountStatus === "active" ? `<button class="btn btn-light btn-sm" data-action="admin-warn" data-user-id="${user.id}" data-name="${escapeHTML(user.username)}">${t("admin.warn", "Warn")}</button><button class="btn btn-danger btn-sm" data-action="admin-ban" data-user-id="${user.id}" data-name="${escapeHTML(user.username)}">${t("admin.ban", "Ban")}</button>` : `<button class="btn btn-primary btn-sm" data-action="admin-unban" data-user-id="${user.id}" data-name="${escapeHTML(user.username)}">${t("admin.unban", "Unban")}</button>`}</div></article>`).join("") : `<div class="empty-state">${icon("search",30)}<h3>${t("admin.noUsersFound", "No users found")}</h3></div>`;
  const reports = state.admin.reports.length ? state.admin.reports.map(report => `<article class="moderation-report"><div class="row between"><div><strong>${identityLabel(report.target?.username || "Player", report.target?.role)}</strong><span class="badge ${report.status === "open" ? "red" : ""}">${escapeHTML(report.status)}</span></div><small>${gameWhen(report.createdAt)}</small></div><p>${escapeHTML(report.details || report.category || "User report")}</p>${report.metadata?.contentSnapshot ? `<blockquote>${escapeHTML(report.metadata.contentSnapshot)}</blockquote>` : ""}<div class="actions"><button class="btn btn-light btn-sm" data-profile="${escapeHTML(report.target?.username || "")}">${t("admin.viewProfile", "View profile")}</button>${report.status === "open" ? `<button class="btn btn-light btn-sm" data-action="admin-report-resolution" data-report-id="${report.id}" data-resolution="dismiss">${t("admin.dismiss", "Dismiss")}</button><button class="btn btn-primary btn-sm" data-action="admin-report-resolution" data-report-id="${report.id}" data-resolution="resolve">${t("admin.resolve", "Resolve")}</button><button class="btn btn-danger btn-sm" data-action="admin-ban" data-user-id="${report.target?.id || ""}" data-name="${escapeHTML(report.target?.username || "Player")}" data-report-id="${report.id}">${t("admin.ban", "Ban")}</button>` : ""}</div></article>`).join("") : `<div class="empty-state">${icon("shield",30)}<h3>${t("admin.noReports", "No reports")}</h3><p>${t("admin.reportsAppearHere", "Reports will appear here")}</p></div>`;
  const history = state.admin.history.length ? state.admin.history.map(action => {
    const canUnban = action.target?.id && action.target.accountStatus !== "active";
    return `<div class="audit-row"><span class="audit-action">${escapeHTML(action.action.replaceAll("_", " "))}</span><div class="grow"><strong>${identityLabel(action.target?.username || "Player", action.target?.role)}</strong><small>${escapeHTML(action.reason || t("admin.noReasonSupplied", "No reason supplied"))} · ${t("admin.by", "by")} ${identityLabel(action.admin?.username || "BoardCalls staff", action.admin?.role)}</small></div><time>${gameWhen(action.createdAt)}</time>${canUnban ? `<button class="btn btn-light btn-sm" data-action="admin-unban" data-user-id="${action.target.id}" data-name="${escapeHTML(action.target.username || "Player")}">${t("admin.unban", "Unban")}</button>` : ""}</div>`;
  }).join("") : `<div class="empty-state">${t("admin.noAuditActions", "No audit actions yet")}</div>`;
  return shell(`<div class="admin-layout"><section class="card card-pad admin-users"><div class="section-head"><div><div class="eyebrow">${t("admin.ownerControls", "Owner controls")}</div><h2>${t("admin.userManagement", "User management")}</h2><p class="muted">${t("admin.everyActionChecked", "Every action is checked and logged")}</p></div><span class="badge">${state.admin.users.length} ${t("admin.users", "Users")}</span></div><form id="admin-search-form" class="search-box"><span>${icon("search",18)}</span><input name="query" value="${escapeHTML(state.admin.query)}" placeholder="${t("admin.searchPlaceholder", "Search players...")}"><button class="btn btn-primary btn-sm">${t("admin.search", "Search")}</button></form><div class="admin-user-list">${users}</div></section><aside class="stack"><section class="card card-pad"><div class="section-head"><div><h2>${t("admin.reports", "Reports")}</h2><p class="muted">${t("admin.privateEvidence", "Private evidence")}</p></div><span class="badge">${state.admin.reports.filter(report => report.status === "open").length} ${t("admin.open", "Open")}</span></div><div class="moderation-report-list">${reports}</div></section><section class="card card-pad"><h2>${t("admin.immutableAuditHistory", "Immutable audit history")}</h2><div class="audit-list">${history}</div></section></aside></div>`);
}

function genderSettingsHTML() {
  return `<div class="setting-row"><div><h4>${t("auth.gender")}</h4><p>${t("settings.genderDesc", "Private account information. It is not shown on public profiles.")}</p></div><select id="gender-setting" aria-label="${t("auth.gender")}"><option value="male" ${state.user.gender === "male" ? "selected" : ""}>${t("auth.male")}</option><option value="female" ${state.user.gender === "female" ? "selected" : ""}>${t("auth.female")}</option></select></div>`;
}

function boardThemeGalleryHTML(selectedTheme) {
  return `<div class="board-theme-gallery" role="radiogroup" aria-label="${t("board.theme", "Chessboard Theme")}">${boardThemes.map(theme => {
    const selected = selectedTheme === theme.id;
    return `<button type="button" class="board-theme-card ${selected ? "selected" : ""}" data-action="set-board-theme" data-board-theme-choice="${theme.id}" role="radio" aria-checked="${selected}"><span class="board-theme-card-head"><strong>${t(`board.${theme.id}`, theme.name)}</strong><span class="board-theme-check">${selected ? icon("check", 13) : ""}</span></span><span class="board-theme-preview" data-preview-theme="${theme.id}" aria-hidden="true"><i>${chessPieceHTML("king", "w")}</i><i>${chessPieceHTML("queen", "b")}</i><i></i><i></i></span></button>`;
  }).join("")}</div>`;
}

function appearancePreviewHTML(selectedBoardTheme) {
  const pieces = new Map([
    [1, ["queen", "b"]], [3, ["king", "b"]], [5, ["knight", "b"]],
    [10, ["knight", "w"]], [12, ["king", "w"]], [14, ["queen", "w"]]
  ]);
  const board = Array.from({ length: 16 }, (_, index) => {
    const piece = pieces.get(index);
    return `<i class="${(Math.floor(index / 4) + index) % 2 ? "dark" : ""}">${piece ? chessPieceHTML(piece[0], piece[1]) : ""}</i>`;
  }).join("");
  const boardName = boardThemes.find(theme => theme.id === selectedBoardTheme)?.name || "BoardCalls Red";
  return `<section class="appearance-preview" aria-label="${t("settings.appearancePreview", "Appearance preview")}" aria-live="polite"><div class="appearance-preview-head"><div><h3>${t("settings.appearancePreview", "Appearance preview")}</h3><p>${t("settings.appearancePreviewDesc", "Updates immediately without starting another game board.")}</p></div><span class="appearance-mode-badge">${icon(resolvedTheme() === "midnight" ? "moon" : "sun", 13)} <span data-current-theme>${resolvedTheme() === "midnight" ? t("theme.midnight", "Midnight") : t("theme.light", "Light")}</span></span></div><div class="appearance-preview-content"><div class="appearance-mini-board" data-preview-theme="${selectedBoardTheme}" aria-hidden="true">${board}</div><div class="appearance-preview-summary"><span><i class="accent-swatch" aria-hidden="true"></i><strong>${t("settings.redAccent", "BoardCalls red accent")}</strong></span><span>${icon("sparkles",15)} <strong data-current-board-theme>${escapeHTML(boardName)}</strong></span></div></div></section>`;
}

function settingsContent() {
  if (state.settingsTab === "Account") {
    const staffTools = ["admin", "owner"].includes(state.user.role) ? `<div class="setting-row"><div><h4>${t("settings.moderationDashboard","Moderation dashboard")}</h4><p>${t("settings.moderationDashboardDesc","Review reports, warnings, suspensions, and audit history.")}</p></div><button class="btn btn-primary btn-sm" data-view="admin">${t("settings.openDashboard","Open dashboard")}</button></div>` : "";
    const countryOptions = state.countries.map(country => `<option value="${country.code}" ${country.code === state.user.countryCode ? "selected" : ""}>${countryEmoji(country.code)} ${escapeHTML(country.name)}</option>`).join("");
    return `<h2>${t("settings.account", "Account")}</h2><p class="muted">${t("settings.accountDesc", "BoardCalls account and profile.")}</p><div class="setting-row"><div><h4>${t("settings.email", "Email address")}</h4><p>${state.user.email}</p></div><button class="btn btn-light btn-sm" data-action="change-email">${t("common.continue", "Change")}</button></div><div class="setting-row"><div><h4>${t("settings.changePassword", "Change Password")}</h4><p>${t("recovery.body", "Confirm with a secure email code.")}</p></div><button class="btn btn-light btn-sm" data-action="change-password">${t("settings.changePassword", "Change Password")}</button></div><div class="setting-row"><div><h4>${t("settings.username", "Username")}</h4><p>${identityLabel(state.user.username, state.user.role, state.user.countryCode)}</p></div><button class="btn btn-light btn-sm" data-action="edit-profile">${t("common.edit", "Edit")}</button></div><div class="setting-row"><div><h4>${t("settings.country", "Country")}</h4><p>${t("settings.privacy", "Privacy")}</p></div><select id="country-setting" aria-label="${t("settings.country", "Country")}"><option value="">—</option>${countryOptions}</select></div>${staffTools}<div class="setting-row"><div><h4>${t("common.logout", "Log out")}</h4><p>${t("settings.boardCalls","BoardCalls")}</p></div><button class="btn btn-danger btn-sm" data-action="logout">${icon("logOut",14)} ${t("common.logout", "Log out")}</button></div>`;
  }
  if (state.settingsTab === "Appearance") {
    const selectedTheme = state.user.preferences?.theme === "light" ? "light" : "midnight";
    const selectedBoardTheme = normalizeBoardTheme(state.user.preferences?.boardTheme);
    const selectedAnimation = PIECE_ANIMATIONS.has(state.user.preferences?.pieceAnimation) ? state.user.preferences.pieceAnimation : "fast";
    return `<h2>${t("settings.appearance")}</h2><p class="muted">BoardCalls · ${t("settings.appearance")}</p><div class="setting-row"><div><h4>${t("settings.appAppearance", "App Appearance")}</h4><p>${t("theme.light")} · ${t("theme.midnight")}</p></div><select id="theme-setting" aria-label="${t("settings.appAppearance", "App Appearance")}"><option value="light" ${selectedTheme === "light" ? "selected" : ""}>${t("theme.light")}</option><option value="midnight" ${selectedTheme === "midnight" ? "selected" : ""}>${t("theme.midnight")}</option></select></div>${appearancePreviewHTML(selectedBoardTheme)}<div class="board-theme-setting"><div><h3>${t("board.theme", "Chessboard Theme")}</h3><p class="muted">${t("board.themeHelp", "Choose the board used in games, practice, and review.")}</p></div>${boardThemeGalleryHTML(selectedBoardTheme)}</div><div class="setting-row"><div><h4>${t("animation.label")}</h4><p>${t("animation.off")} · ${t("animation.fast")} · ${t("animation.smooth")}</p></div><select id="piece-animation-setting" aria-label="${t("animation.label")}"><option value="off" ${selectedAnimation === "off" ? "selected" : ""}>${t("animation.off")}</option><option value="fast" ${selectedAnimation === "fast" ? "selected" : ""}>${t("animation.fast")}</option><option value="smooth" ${selectedAnimation === "smooth" ? "selected" : ""}>${t("animation.smooth")}</option></select></div>`;
  }
  if (state.settingsTab === "Language") {
    const selectedLanguage = normalizeLocale(state.user.preferences?.language || initialLanguage);
    return `<h2>${t("settings.language")}</h2><p class="muted">BoardCalls · ${t("settings.language")}</p><div class="setting-row"><div><h4>${t("settings.language")}</h4><p>${languageOptions.find(option => option.code === selectedLanguage)?.name || "English"}</p></div><select id="language-setting" aria-label="${t("settings.language")}">${languageOptions.map(option => `<option value="${option.code}" ${selectedLanguage === option.code ? "selected" : ""}>${escapeHTML(option.name)}</option>`).join("")}</select></div>`;
  }
  if (state.settingsTab === "Gameplay") return `<h2>${t("settings.gameplay")}</h2><p class="muted">${t("settings.gameplayDesc", "Control how the board behaves during live games.")}</p><div class="setting-row"><div><h4>${t("settings.premove", "Premove")}</h4><p>${t("settings.premoveDesc", "Queue a long sequence while your opponent is thinking. Each move executes only on your next legal turn and is revalidated by the server.")}</p></div><label class="toggle"><input id="premove-setting" type="checkbox" ${state.user.preferences?.premove !== false ? "checked" : ""}><span></span></label></div>`;
  if (state.settingsTab === "Notifications") return `<h2>${t("settings.notifications", "Notifications")}</h2><p class="muted">${t("settings.notificationsDesc", "Choose what BoardCalls should tell you about.")}</p>${[[t("settings.notifFriendRequests","Friend requests"),t("settings.notifFriendRequestsDesc","When another player adds you"),"notifFriendRequests",state.user.preferences?.notifFriendRequests !== false],[t("settings.notifGameInvites","Game invites"),t("settings.notifGameInvitesDesc","When friends invite you to play"),"notifGameInvites",state.user.preferences?.notifGameInvites !== false],[t("settings.notifLessonReminders","Lesson reminders"),t("settings.notifLessonRemindersDesc","A friendly weekly learning reminder"),"notifLessonReminders",state.user.preferences?.notifLessonReminders === true],[t("settings.notifRatingUpdates","Rating updates"),t("settings.notifRatingUpdatesDesc","A summary after rated games"),"notifRatingUpdates",state.user.preferences?.notifRatingUpdates !== false]].map(([a,b,key,on])=>`<div class="setting-row"><div><h4>${a}</h4><p>${b}</p></div><label class="toggle"><input type="checkbox" data-notif-pref="${key}" ${on?"checked":""}><span></span></label></div>`).join("")}`;
  if (state.settingsTab === "Audio & camera") return `<h2>${t("settings.audio", "Audio & camera")}</h2><p class="muted">${t("settings.audioCameraDesc", "Set defaults for games and Call Mode. Camera always starts off.")}</p><div class="setting-row"><div><h4>${t("settings.chessMoveSounds", "Chess move sounds")}</h4><p>${t("settings.chessMoveSoundsDesc", "Move, capture, check, checkmate, start, and end cues.")}</p></div><button class="btn btn-light btn-sm" data-action="toggle-sounds" aria-pressed="${state.soundsEnabled}">${state.soundsEnabled ? t("settings.turnOff","Turn off") : t("settings.turnOn","Turn on")}</button></div><div class="setting-row"><div><h4>${t("settings.microphone", "Microphone")}</h4><p>${t("settings.microphoneDesc", "Default system microphone")}</p></div><select style="width:210px;min-height:40px"><option>${t("settings.systemDefault","System default")}</option><option>${t("settings.externalMicrophone","External microphone")}</option></select></div><div class="setting-row"><div><h4>${t("settings.speaker", "Speaker")}</h4><p>${t("settings.speakerDesc", "Where call audio is played")}</p></div><select style="width:210px;min-height:40px"><option>${t("settings.systemDefault","System default")}</option><option>${t("settings.headphones","Headphones")}</option></select></div><div class="setting-row"><div><h4>${t("settings.joinMicOn", "Join with microphone on")}</h4><p>${t("settings.joinMicOnDesc", "You can mute at any point during a game.")}</p></div><label class="toggle"><input type="checkbox" checked><span></span></label></div><div class="setting-row"><div><h4>${t("settings.cameraOnByDefault", "Camera on by default")}</h4><p>${t("settings.cameraOnByDefaultDesc", "For your privacy, this setting is always off.")}</p></div><label class="toggle"><input type="checkbox"><span></span></label></div><button class="btn btn-light btn-sm" data-action="device-test">${icon("volume",14)} ${t("settings.testDevices","Test devices")}</button>`;
  if (state.settingsTab === "Privacy") return `<h2>${t("settings.privacy", "Privacy")}</h2><p class="muted">${t("settings.privacyDesc", "Control who can contact you and view your activity.")}</p>${[[t("settings.privacyShowOnline","Show online status"),t("settings.privacyShowOnlineDesc","Friends can see when you're available"),"privacyShowOnline",true],[t("settings.privacyAllowFriendRequests","Allow friend requests"),t("settings.privacyAllowFriendRequestsDesc","Players can add you by username"),"privacyAllowFriendRequests",true],[t("settings.privacyShowMatchHistory","Show match history"),t("settings.privacyShowMatchHistoryDesc","Other players can see your recent games"),"privacyShowMatchHistory",true],[t("settings.privacyMessagesNonFriends","Messages from non-friends"),t("settings.privacyMessagesNonFriendsDesc","Allow post-game messages from opponents"),"privacyMessagesNonFriends",false]].map(([a,b,key,on])=>`<div class="setting-row"><div><h4>${a}</h4><p>${b}</p></div><label class="toggle"><input type="checkbox" ${on?"checked":""}><span></span></label></div>`).join("")}<div class="setting-row"><div><h4>${t("settings.privacyPolicy","Privacy Policy")}</h4><p>${t("settings.privacyPolicyDesc","See how BoardCalls collects, uses, and protects your information.")}</p></div><a class="btn btn-light btn-sm" href="/privacy-policy" data-route="privacyPolicy">${t("settings.viewPolicy","View policy")}</a></div>`;
  return `<h2>${t("settings.blocked", "Blocked users")}</h2><p class="muted">${t("settings.blockedUsersDesc", "Blocked players cannot message, call, invite, or add you.")}</p>${state.blockedUsers.length ? `<div class="stack">${state.blockedUsers.map(player => `<div class="friend-card">${profileAvatar(player.username,"",player.avatar)}<div class="grow">${profileName(player.username)}<div class="muted" style="font-size:11px">${t("settings.blockedStatus","Blocked")}</div></div><button class="btn btn-light btn-sm" data-action="unblock-user" data-user-id="${player.id}">${t("settings.unblock","Unblock")}</button></div>`).join("")}</div>` : `<div class="empty-state">${icon("shield",32)}<h3 style="margin:12px 0 4px;color:var(--ink)">${t("settings.blockedListEmpty","Your block list is empty")}</h3><p>${t("settings.blockedListEmptyDesc","You can block someone from their friend card or a friend request.")}</p></div>`}`;
}

function settingsView() {
  const content = settingsContent();
  const decoratedContent = state.settingsTab === "Account"
    ? content.replace('</p><div class="setting-row">', `</p>${genderSettingsHTML()}<div class="setting-row">`)
    : content;
  return shell(`<div class="settings-layout"><nav class="card settings-menu">${settingsSections.map(([label,ico])=>`<button class="${state.settingsTab===label?"active":""}" data-settings-tab="${label}">${icon(ico,16)}${settingsLabel(label)}</button>`).join("")}</nav><section class="card settings-section">${decoratedContent}</section></div>`);
}

function modalView() {
  if (state.modal === "mobile-menu") {
    const staff = ["admin", "owner"].includes(state.user.role);
    const menuItems = [
      ["practice", "book", t("nav.practice", "Practice"), `BoardCalls · ${t("nav.practice", "Practice")}`],
      ["notifications", "bell", t("nav.notifications", "Notifications"), `${state.unreadNotifications || 0} · ${t("nav.notifications", "Notifications")}`],
      ["mobile-chat", "message", t("nav.chat", "Chat"), `${state.chatUnread || 0} · ${t("nav.chat", "Chat")}`],
      ["settings", "settings", t("nav.settings", "Settings"), `${t("settings.appearance", "Appearance")} · ${t("settings.gameplay", "Gameplay")}`],
      ...(staff ? [["admin", "shield", t("modal.moderation", "Moderation"), t("modal.staffTools", "Staff tools")]] : [])
    ];
    return `<div class="modal-backdrop mobile-menu-backdrop"><section class="modal mobile-menu-sheet" role="dialog" aria-modal="true" aria-labelledby="mobile-menu-title"><div class="row between"><div><div class="eyebrow">BoardCalls</div><h2 id="mobile-menu-title">${t("common.more", "More")}</h2></div><button class="btn btn-ghost btn-icon" data-action="close-modal" aria-label="${t("modal.closeMenu", "Close menu")}">${icon("x",18)}</button></div><div class="mobile-menu-grid">${menuItems.map(([target,ico,label,description]) => `<button data-action="mobile-menu-target" data-target="${target}"><span>${icon(ico,20)}</span><span><strong>${label}</strong><small>${description}</small></span>${icon("arrow",16)}</button>`).join("")}</div><button class="btn btn-danger wide mobile-menu-logout" data-action="logout">${icon("logOut",16)} ${t("common.logout", "Log out")}</button></section></div>`;
  }
  if (state.modal === "challenge-waiting") {
    const challenge = state.challenges.find(entry => entry.direction === "outgoing" && entry.status === "pending" && (!state.modalData?.challengeId || entry.id === state.modalData.challengeId));
    if (!challenge) return "";
    const username = challenge.player?.username || t("nav.friends", "Friend");
    const secondsLeft = Math.max(0, Math.ceil((Number(challenge.expiresAt) - Date.now()) / 1000));
    return `<div class="modal-backdrop challenge-waiting-backdrop"><section class="modal challenge-waiting-modal" role="dialog" aria-modal="true" aria-labelledby="challenge-waiting-title"><div class="challenge-waiting-spinner">${icon("clock",28)}</div>${profileAvatar(username,"lg",challenge.player?.avatar)}<div><div class="eyebrow">${t("challenge.sent", "Challenge sent")}</div><h2 id="challenge-waiting-title">${t("challenge.waiting", "Waiting for {username} to accept…", { username: escapeHTML(username) })}</h2><p class="muted">${challenge.settings.minutes} ${t("challenge.minutes", "minutes")} · ${challenge.settings.mode === "call" ? t("challenge.call", "Call Mode") : t("challenge.chat", "Chat Only")} · ${challenge.settings.rated ? t("challenge.rated", "Rated") : t("challenge.casual", "Casual")}</p><span class="badge">${secondsLeft}s</span></div><button class="btn btn-danger wide" data-action="cancel-challenge" data-challenge-id="${challenge.id}">${t("challenge.cancel", "Cancel Challenge")}</button></section></div>`;
  }
  if (state.modal === "private-invite") {
    const minutes = Number(state.setup.minutes === "custom" ? state.setup.custom : state.setup.minutes) || 5;
    const friendRows = state.friends.length
      ? state.friends.map(friend => {
          const available = friend.online && !friend.inGame;
          const status = friend.inGame ? t("common.inGame", "In a game") : friend.online ? t("common.online", "Online") : t("common.offline", "Offline");
          return `<article class="friend-card private-invite-friend">${profileAvatar(friend.username,"",friend.avatar)}<span class="status ${friend.online ? "online" : ""}"></span><div class="grow">${profileName(friend.username,"",friend.role)}<div class="muted" style="font-size:11px">${friend.rating} ${t("profile.rating", "rating")} · ${status}</div></div><button class="btn btn-primary btn-sm" data-action="send-private-invite" data-friend-id="${friend.id}" ${available ? "" : "disabled"}>${icon("send",13)} ${t("challenge.send", "Send Challenge")}</button></article>`;
        }).join("")
      : `<div class="empty-state">${icon("users",32)}<h3>${t("friends.zeroFriends", "No friends yet")}</h3><p>${t("friends.zeroFriendsHint", "Find friends to start chatting")}</p><button class="btn btn-primary btn-sm" data-action="manage-private-invite-friends">${t("friends.add", "Add friend")}</button></div>`;
    return `<div class="modal-backdrop"><section class="modal stack private-invite-modal" role="dialog" aria-modal="true" aria-labelledby="private-invite-title"><div class="row between"><div><div class="eyebrow">${t("setup.privateFriend", "Private friend game")}</div><h2 id="private-invite-title">${t("challenge.friend", "Challenge Friend")}</h2></div><button class="btn btn-ghost btn-icon" data-action="close-modal" aria-label="${t("common.cancel", "Cancel")}">${icon("x",18)}</button></div><p class="muted">${t("friends.list", "Choose an online friend")}</p><div class="rematch-settings"><span>${minutes} ${t("setup.minutes", "minutes")}</span><span>${state.setup.mode === "call" ? t("challenge.call", "Call Mode") : t("challenge.chat", "Chat Only")}</span><span>${t("challenge.casual", "Casual")}</span><span>${t("setup.assignedRandomly", "Assigned randomly")}</span></div><div class="private-invite-list">${friendRows}</div><button class="btn btn-light wide" data-action="manage-private-invite-friends">${t("nav.friends", "Friends")}</button></section></div>`;
  }
  if (state.modal === "admin-ban") {
    return `<div class="modal-backdrop"><form class="modal stack moderation-modal" id="admin-ban-form"><div class="row between"><div><div class="eyebrow">${t("modal.secureModeration", "Secure moderation area")}</div><h2>${t("modal.banUser", "Ban user")}</h2></div><button class="btn btn-ghost btn-icon" type="button" data-action="close-modal">${icon("x",18)}</button></div><div class="moderation-target">${avatar(state.modalData?.name || "Player", "", state.modalData?.avatar)}<div><strong>${escapeHTML(state.modalData?.name || "Player")}</strong><small>${t("modal.currentStatus", "Current status")}: ${escapeHTML(state.modalData?.accountStatus || "active")}</small><span>${Number(state.modalData?.warningsCount) || 0} ${t("modal.previousWarnings", "previous warnings")} · ${Number(state.modalData?.banCount) || 0} ${t("modal.previousBans", "previous bans")}</span></div></div><div class="field"><label>${t("modal.banDuration", "Ban duration")}</label><select name="duration" required><option value="24h">${t("modal.hours24", "24 hours")}</option><option value="7d">${t("modal.days7", "7 days")}</option><option value="permanent">${t("modal.permanent", "Permanent")}</option></select></div><div class="field"><label>${t("modal.reasonMessageToUser", "Reason — message to user")}</label><textarea name="reason" maxlength="1000" rows="4" placeholder="${t("modal.suspendedForAbuse", "Suspended for abuse")}"></textarea></div><label class="confirmation-check"><input type="checkbox" name="confirmed" required> ${t("modal.confirmModeration", "Confirm moderation")}</label><div class="modal-actions"><button class="btn btn-light" type="button" data-action="close-modal">${t("modal.cancel2", "Cancel")}</button><button class="btn btn-danger" type="submit">${t("modal.confirmBan", "Confirm ban")}</button></div></form></div>`;
  }
  if (state.modal === "admin-warn" || state.modal === "admin-unban") {
    const warning = state.modal === "admin-warn";
    return `<div class="modal-backdrop"><form class="modal stack" id="${warning ? "admin-warn-form" : "admin-unban-form"}"><div class="row between"><div><div class="eyebrow">${t("modal.moderationAction", "Moderation action")}</div><h2>${warning ? t("modal.warnUser", "Warn user") : t("modal.unbanUser", "Unban user")}</h2></div><button class="btn btn-ghost btn-icon" type="button" data-action="close-modal">${icon("x",18)}</button></div><p class="muted">${warning ? `${t("modal.sendWarningTo", "Send warning to")} ${escapeHTML(state.modalData?.name || "this player")}.` : `${t("modal.restoreAccessFor", "Restore access for")} ${escapeHTML(state.modalData?.name || "this player")} while preserving their moderation history.`}</p><div class="field"><label>${t("modal.reasonMessage", "Reason / message")}</label><textarea name="reason" maxlength="1000" rows="4" required></textarea></div><div class="modal-actions"><button class="btn btn-light" type="button" data-action="close-modal">${t("modal.cancel2", "Cancel")}</button><button class="btn ${warning ? "btn-primary" : "btn-primary"}" type="submit">${warning ? t("modal.sendWarning", "Send warning") : t("modal.confirmUnban", "Confirm unban")}</button></div></form></div>`;
  }
  if (state.modal === "report-direct-message") {
    return `<div class="modal-backdrop"><form class="modal stack" id="direct-message-report-form"><div class="row between"><div><div class="eyebrow">${t("modal.privateReport", "Private report")}</div><h2>${t("modal.reportMessage", "Report message")}</h2></div><button class="btn btn-ghost btn-icon" type="button" data-action="close-modal">${icon("x",18)}</button></div><p class="muted">${t("modal.protectedSnapshot", "Protected snapshot")}</p><div class="field"><label>${t("modal.whatHappened", "What happened")}</label><textarea name="details" maxlength="1000" rows="4" placeholder="${t("modal.describeProblem", "Describe the problem...")}" required></textarea></div><div class="modal-actions"><button class="btn btn-light" type="button" data-action="close-modal">${t("modal.cancel2", "Cancel")}</button><button class="btn btn-danger" type="submit">${t("modal.reportMessage", "Report message")}</button></div></form></div>`;
  }
  if (state.modal === "rematch-request") {
    const request = state.rematchRequest;
    if (!request) return "";
    return `<div class="modal-backdrop"><section class="modal stack rematch-request-modal" role="dialog" aria-modal="true" aria-labelledby="rematch-title"><div class="row between"><div><div class="eyebrow">Rematch request</div><h2 id="rematch-title">${escapeHTML(request.player?.username || "Your opponent")} wants a rematch</h2></div><button class="btn btn-ghost btn-icon" data-action="close-modal" aria-label="Close">${icon("x",18)}</button></div><p class="muted">Start a new game with the same settings and swapped colors.</p>${rematchSettingsHTML(request)}<div class="modal-actions"><button class="btn btn-light" data-action="rematch-response" data-response="decline">Decline</button><button class="btn btn-primary" data-action="rematch-response" data-response="accept">Accept rematch</button></div></section></div>`;
  }
  if (state.modal === "practice-setup") {
    const bot = state.practice.bot;
    return `<div class="modal-backdrop practice-setup-backdrop"><form class="modal stack practice-setup-modal" id="practice-setup-form"><div class="row between practice-setup-head"><div><div class="eyebrow">${t("nav.practice", "Practice")}</div><h2>${escapeHTML(bot?.name || "Practice Bot")}</h2></div><button class="btn btn-ghost btn-icon" type="button" data-action="close-modal" aria-label="${t("common.cancel", "Close")}">${icon("x",18)}</button></div><div class="practice-unlimited-note">${icon("clock",18)}<div><strong>${t("practice.unlimited", "Unlimited time")}</strong><span>${t("practice.unlimited", "Practice games never use a countdown clock.")}</span></div></div><div class="field"><label>${t("practice.color", "Color")}</label><select name="practiceColor"><option value="random" ${state.practice.setup.color === "random" ? "selected" : ""}>${t("practice.random", "Random")}</option><option value="w" ${state.practice.setup.color === "w" ? "selected" : ""}>${t("practice.white", "Play White")}</option><option value="b" ${state.practice.setup.color === "b" ? "selected" : ""}>${t("practice.black", "Play Black")}</option></select></div><div class="practice-toggles"><label><input type="checkbox" name="showLegal" ${state.practice.setup.showLegal ? "checked" : ""}><span>${t("practice.legal", "Show legal moves")}</span></label><label><input type="checkbox" name="allowUndo" ${state.practice.setup.allowUndo ? "checked" : ""}><span>${t("practice.undo", "Allow undo")}</span></label><label><input type="checkbox" name="coachHints" ${state.practice.setup.coachHints ? "checked" : ""}><span>${t("practice.hints", "Coach hints")}</span></label></div><div class="privacy-note">${icon("shield",16)} <span>${t("nav.practice", "Practice")}</span></div><div class="modal-actions"><button class="btn btn-light" type="button" data-action="close-modal">${t("common.cancel", "Cancel")}</button><button class="btn btn-primary" type="submit">${t("nav.practice", "Start Practice Game")}</button></div></form></div>`;
  }
  if (state.modal === "challenge") {
    const friend = state.friends.find(player => player.id === state.modalData?.friendId);
    return `<div class="modal-backdrop"><form class="modal stack challenge-modal" id="challenge-form"><div class="row between"><div><div class="eyebrow">${t("challenge.friend", "Challenge Friend")}</div><h2>${identityLabel(friend?.username || "Friend", friend?.role)}</h2></div><button class="btn btn-ghost btn-icon" type="button" data-action="close-modal" aria-label="${t("common.cancel", "Cancel")}">${icon("x",18)}</button></div><div class="field"><label>${t("challenge.communication", "Communication")}</label><select name="mode"><option value="chat">${t("challenge.chat", "Chat Only")}</option><option value="call">${t("challenge.call", "Call Mode")}</option></select></div><div class="field"><label>${t("challenge.timeControl", "Time control")}</label><select name="minutes"><option value="1">1 ${t("challenge.minutes", "minutes")}</option><option value="3">3 ${t("challenge.minutes", "minutes")}</option><option value="5" selected>5 ${t("challenge.minutes", "minutes")}</option><option value="10">10 ${t("challenge.minutes", "minutes")}</option><option value="custom">${t("challenge.customTime", "Custom time")}</option></select><input name="customMinutes" type="number" min="1" max="60" value="15" aria-label="${t("challenge.customTime", "Custom time")}"></div><div class="field"><label>${t("challenge.gameType", "Game type")}</label><select name="rated"><option value="true">${t("challenge.rated", "Rated")}</option><option value="false">${t("challenge.casual", "Casual")}</option></select></div><div class="field"><label>${t("challenge.myColor", "My color")}</label><select name="color"><option value="random">${t("practice.random", "Random")}</option><option value="w">${t("practice.white", "Play White")}</option><option value="b">${t("practice.black", "Play Black")}</option></select></div><div class="modal-actions"><button class="btn btn-light" type="button" data-action="close-modal">${t("common.cancel", "Cancel")}</button><button class="btn btn-primary" type="submit">${t("challenge.send", "Send Challenge")}</button></div></form></div>`;
  }
  if (state.modal === "remove-friend") {
    return `<div class="modal-backdrop"><section class="modal"><h2>${t("modal.removeFriendTitle", "Remove friend")}</h2><p class="muted">${t("modal.willDisappearFromBoth", "This will disappear from both of you")}</p><div class="modal-actions"><button class="btn btn-light" data-action="close-modal">${t("modal.cancel2", "Cancel")}</button><button class="btn btn-danger" data-action="confirm-remove-friend">${t("modal.remove", "Remove")}</button></div></section></div>`;
  }
  if (state.modal === "block-user") {
    return `<div class="modal-backdrop"><section class="modal"><h2>${t("modal.blockTitle", "Block user")}</h2><p class="muted">${t("modal.willBeRemovedFromFriends", "This will remove you from each other's friends")}</p><div class="modal-actions"><button class="btn btn-light" data-action="close-modal">${t("modal.cancel2", "Cancel")}</button><button class="btn btn-danger" data-action="confirm-block-user">${t("modal.blockUser", "Block")}</button></div></section></div>`;
  }
  if (state.modal === "notifications") {
    const entries = state.notifications.length ? state.notifications.map(entry => `<article class="notification-item ${entry.read ? "" : "unread"}">${entry.actor?.username ? profileAvatar(entry.actor.username,"",entry.actor.avatar) : ""}<div class="grow"><strong>${escapeHTML(entry.message)}</strong>${entry.actor?.username ? profileName(entry.actor.username,"",entry.actor.role) : ""}<small>${gameWhen(entry.createdAt)}</small></div>${entry.type === "direct-message" ? `<button class="btn btn-primary btn-sm" data-action="open-conversation" data-conversation-id="${entry.entityId}">${t("modal.openChat", "Open chat")}</button>` : entry.type === "challenge" && state.challenges.some(challenge => challenge.id === entry.entityId && challenge.direction === "incoming") ? `<div class="actions"><button class="btn btn-primary btn-sm" data-action="challenge-response" data-challenge-id="${entry.entityId}" data-response="accept">${t("modal.accept2", "Accept")}</button><button class="btn btn-light btn-sm" data-action="challenge-response" data-challenge-id="${entry.entityId}" data-response="decline">${t("modal.decline2", "Decline")}</button></div>` : entry.type === "friend-request" && state.friendRequests.some(request => request.id === entry.entityId) ? `<div class="actions"><button class="btn btn-primary btn-sm" data-action="friend-request" data-request-id="${entry.entityId}" data-response="accept">${t("modal.accept2", "Accept")}</button><button class="btn btn-light btn-sm" data-action="friend-request" data-request-id="${entry.entityId}" data-response="decline">${t("modal.decline2", "Decline")}</button></div>` : ""}</article>`).join("") : `<div class="empty-state">${icon("bell",30)}<h3>${t("modal.noNotifications", "No notifications")}</h3><p>${t("modal.friendRequestsAppear", "Friend requests will appear here")}</p></div>`;
    return `<div class="modal-backdrop"><section class="modal notification-modal"><div class="row between"><div><h2>${t("modal.notificationsTitle", "Notifications")}</h2><p class="muted">${t("modal.savedOffline", "Saved offline")}</p></div><button class="btn btn-ghost btn-icon" data-action="close-modal">${icon("x",18)}</button></div><div class="notification-list">${entries}</div>${state.unreadNotifications ? `<button class="btn btn-light wide btn-sm" data-action="mark-notifications-read">${t("modal.markAllRead", "Mark all as read")}</button>` : ""}</section></div>`;
  }
  if (state.modal === "password") {
    if (state.passwordChangeStep === "success") return `<div class="modal-backdrop"><section class="modal stack recovery-success"><span class="recovery-success-icon">${icon("check",28)}</span><div><div class="eyebrow">${t("settings.passwordUpdated","Password updated")}</div><h2>${t("settings.passwordUpdatedTitle","Password updated successfully.")}</h2><p class="muted">${t("settings.passwordUpdatedDesc","Use your new password the next time you log in.")}</p></div><button class="btn btn-primary wide" data-action="close-modal">${t("common.done","Done")}</button></section></div>`;
    if (state.passwordChangeStep === "password") return `<div class="modal-backdrop"><form class="modal stack" id="password-change-password-form"><div class="row between"><div><div class="eyebrow">${t("settings.codeConfirmed","Code confirmed")}</div><h2>${t("settings.createNewPassword","Create a new password")}</h2></div><button class="btn btn-ghost btn-icon" type="button" data-action="close-modal">${icon("x",18)}</button></div><p class="muted">${t("settings.newPasswordHint","Your new password must be at least 8 characters.")}</p><div class="field"><label for="password-change-value">${t("recovery.newPassword","New password")}</label>${passwordInput({ id: "password-change-value", autocomplete: "new-password", placeholder: t("signup.passwordHint","At least 8 characters"), minlength: 8 })}</div><div class="modal-actions"><button class="btn btn-light" type="button" data-action="close-modal">${t("common.cancel","Cancel")}</button><button class="btn btn-primary" type="submit">${t("settings.updatePassword","Update password")}</button></div></form></div>`;
    if (state.passwordChangeStep === "current") return `<div class="modal-backdrop"><form class="modal stack" id="password-change-current-form"><div class="row between"><div><div class="eyebrow">${t("settings.secureAccountChange","Secure account change")}</div><h2>${t("settings.confirmCurrentPassword","Confirm your current password")}</h2></div><button class="btn btn-ghost btn-icon" type="button" data-action="close-modal">${icon("x",18)}</button></div><p class="muted">${t("settings.confirmPasswordEmailDesc","After confirmation, BoardCalls will email a 4-digit code to ")}${escapeHTML(state.user.email)}.</p><div class="field"><label for="password-change-current">${t("settings.currentPassword","Current password")}</label>${passwordInput({ id: "password-change-current", name: "currentPassword", autocomplete: "current-password" })}</div><div class="modal-actions"><button class="btn btn-light" type="button" data-action="close-modal">${t("common.cancel","Cancel")}</button><button class="btn btn-primary" type="submit">${t("settings.sendCode","Send code")}</button></div></form></div>`;
    const changeCooldown = cooldownSeconds("passwordChangeCooldownUntil");
    return `<div class="modal-backdrop"><form class="modal stack" id="password-change-code-form"><div class="row between"><div><div class="eyebrow">${t("settings.secureAccountChange","Secure account change")}</div><h2>${t("settings.enterCode","Enter your 4-digit code")}</h2></div><button class="btn btn-ghost btn-icon" type="button" data-action="close-modal">${icon("x",18)}</button></div><p class="muted">${t("settings.changeCodeEmailDesc","We sent a password change code to ")}${escapeHTML(state.user.email)}. It expires in 10 minutes.</p><div class="field"><label for="password-change-code">${t("settings.passwordChangeCode","Password change code")}</label><input id="password-change-code" class="code-input" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{4}" maxlength="4" placeholder="0000" required></div><button class="btn btn-primary wide" type="submit">${t("common.continue","Continue")}</button><div class="recovery-actions"><span>${t("common.didntReceive","Didn’t receive it?")}</span><button class="link-button" type="button" data-action="resend-password-change-code" ${changeCooldown ? "disabled" : ""}>${changeCooldown ? `${t("settings.resendIn","Resend in ")}${changeCooldown}s` : t("settings.resendCode","Resend Code")}</button></div></form></div>`;
  }
  if (state.modal === "call-menu") {
    return `<div class="modal-backdrop"><section class="modal call-options-modal" role="dialog" aria-modal="true" aria-labelledby="call-options-title"><div class="row between"><div><div class="eyebrow">${t("modal.callModeEyebrow", "Call mode")}</div><h2 id="call-options-title">${t("modal.callOptions", "Call options")}</h2></div><button class="btn btn-ghost btn-icon" data-action="close-modal" aria-label="${t("modal.closeMenu", "Close menu")}">${icon("x",18)}</button></div><p class="muted">${t("modal.leavingDisconnects", "Leaving will disconnect you from the call")}</p><button class="btn btn-danger wide" data-action="leave-call">${icon("logOut",16)} ${t("call.leave")}</button></section></div>`;
  }
  if (state.modal === "draw-response") {
    return `<div class="modal-backdrop"><section class="modal"><div class="row between"><h2>${t("modal.drawOffered", "Draw offered")}</h2></div><p class="muted">${t("modal.offeredDraw", "Your opponent offered a draw")}</p><div class="modal-actions"><button class="btn btn-light" data-action="decline-draw">${t("modal.keepPlaying", "Keep playing")}</button><button class="btn btn-primary" data-action="accept-draw">${t("modal.acceptDraw", "Accept draw")}</button></div></section></div>`;
  }
  const modals = {
    resign: [t("modal.resignTitle", "Resign"), t("modal.resignBody", "Are you sure you want to resign?"), t("modal.keepPlaying", "Keep playing"), t("modal.resign", "Resign"), "confirm-resign"],
    draw: [t("modal.drawTitle", "Offer a draw?"), t("modal.drawBody", "Would you like to offer a draw?"), t("modal.cancel2", "Cancel"), t("modal.sendOffer", "Send offer"), "confirm-draw"],
    report: [t("modal.safetyTools", "Safety tools"), t("modal.safetyToolsBody", "Safety tools and player blocking"), t("modal.cancel2", "Cancel"), t("modal.reportPlayer", "Report player"), "confirm-report"],
    profile: [t("settings.editProfile","Edit profile"), t("settings.editProfileDesc","Your username must still follow BoardCalls’ uniqueness and community rules."), t("common.cancel","Cancel"), t("settings.saveChanges","Save changes"), "save-profile"]
  };
  const [title,text,cancel,confirm,action] = modals[state.modal] || ["BoardCalls", "This action is ready in the prototype.", "Close", "Done", "close-modal"];
  const modalFields = state.modal === "profile"
    ? `<div class="profile-avatar-editor">${avatar(state.user.username, "lg")}<div><label class="btn btn-light btn-sm" for="profile-avatar-file">${t("settings.chooseProfilePicture","Choose profile picture")}</label><input id="profile-avatar-file" class="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp"><p class="field-hint">${t("settings.avatarHint","JPG, PNG, or WebP. Images are cropped to a square and resized automatically.")}</p></div></div><div class="field"><label>${t("settings.displayName","Display name")}</label><input id="profile-name" value="${escapeHTML(state.user.username)}"></div>`
    : state.modal === "report"
      ? `<div class="field"><label>${t("modal.reason", "Reason for report")}</label><select id="report-reason"><option>${t("modal.harassment", "Harassment")}</option><option>${t("modal.offensiveUsername", "Offensive username")}</option><option>${t("modal.suspectedCheating", "Suspected cheating")}</option><option>${t("modal.otherSafetyConcern", "Other safety concern")}</option></select></div>`
      : "";
  return `<div class="modal-backdrop"><section class="modal"><div class="row between"><h2>${title}</h2><button class="btn btn-ghost btn-icon" data-action="close-modal">${icon("x",18)}</button></div><p class="muted">${text}</p>${modalFields}<div class="modal-actions"><button class="btn btn-light" data-action="close-modal">${cancel}</button><button class="btn ${state.modal === "resign" ? "btn-danger" : "btn-primary"}" data-action="${action}">${confirm}</button></div></section></div>`;
}

function render() {
  saveCurrentRoute();
  const views = {
    loadError: loadErrorView, welcome: welcomeView, signup: signupView, login: loginView,
    forgot: forgotPasswordView, reset: resetPasswordView, username: usernameView,
    home: homeView, gameSetup: setupView, game: gameView, review: reviewView,
    friends: friendsView, practice: practiceView, profile: profileView, publicProfile: publicProfileView, settings: settingsView,
    suspended: suspensionView, admin: adminView,
    privacyPolicy: privacyPolicyView, termsOfPlay: termsOfPlayView, cookieNotice: cookieNoticeView
  };
  const pageTitles = { privacyPolicy: "Privacy Policy — BoardCalls", termsOfPlay: "Terms of Play — BoardCalls", cookieNotice: "Cookie Notice — BoardCalls" };
  document.title = state.view === "publicProfile" && state.publicProfile?.username
    ? `${state.publicProfile.username} — BoardCalls`
    : pageTitles[state.view] || "BoardCalls — Play. Talk. Improve.";
  destroyChessgrounds(app);
  app.innerHTML = (views[state.view] || welcomeView)();
  decorateCountryFlags();
  requestAnimationFrame(() => {
    syncChessgroundBoards();
    const messages = document.querySelector("#message-list");
    if (messages) messages.scrollTop = messages.scrollHeight;
    const directMessages = document.querySelector("#direct-message-list");
    if (directMessages) directMessages.scrollTop = directMessages.scrollHeight;
    const reviewList = document.querySelector(".review-list");
    const activeMove = reviewList?.querySelector(".review-move.active");
    if (reviewList && activeMove) reviewList.scrollTop = activeMove.offsetTop - reviewList.clientHeight / 2;
    syncCallMediaElements();
    renderCookieBanner();
  });
}

function stopMatchPolling() {
  if (state.matchPollTimer) clearTimeout(state.matchPollTimer);
  state.matchPollTimer = null;
  state.matchPollInFlight = false;
}

function realtimeURL(matchId) {
  const url = new URL(`/api/realtime?matchId=${encodeURIComponent(matchId)}`, getApiBaseUrl() || window.location.origin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.href;
}

function socialRealtimeURL() {
  const url = new URL("/api/social-realtime", getApiBaseUrl() || window.location.origin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.href;
}

function disconnectSocialRealtime({ reconnect = false } = {}) {
  socialRuntime.generation += 1;
  clearTimeout(socialRuntime.reconnectTimer);
  clearInterval(socialRuntime.heartbeatTimer);
  socialRuntime.reconnectTimer = null;
  socialRuntime.heartbeatTimer = null;
  const socket = socialRuntime.socket;
  socialRuntime.socket = null;
  if (socket && socket.readyState < WebSocket.CLOSING) socket.close(1000, "Account stream closed");
  if (reconnect && state.user.id) socialRuntime.reconnectTimer = setTimeout(connectSocialRealtime, 1200);
}

function connectSocialRealtime() {
  if (!state.user.id || !state.user.username) return;
  disconnectSocialRealtime();
  const generation = socialRuntime.generation;
  const socket = new WebSocket(socialRealtimeURL());
  socialRuntime.socket = socket;
  socket.onopen = () => {
    if (generation !== socialRuntime.generation) return;
    socialRuntime.heartbeatTimer = setInterval(() => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "ping", sentAt: Date.now() }));
    }, 15000);
  };
  socket.onmessage = async event => {
    if (generation !== socialRuntime.generation) return;
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    if (message.type === "online-count" || message.type === "social-ready") {
      if (Number.isInteger(message.onlineCount) && message.onlineCount >= 0) {
        state.onlinePlayers = message.onlineCount;
        if (state.view === "welcome") render();
      }
      if (message.type === "online-count") return;
    }
    if (message.type === "presence") {
      const friend = state.friends.find(player => player.id === message.userId);
      if (friend) {
        friend.online = Boolean(message.online);
        state.friendsOnline = state.friends.filter(player => player.online).length;
        if (["home","friends"].includes(state.view)) render();
      }
      return;
    }
    if (["social-ready", "social-update"].includes(message.type) && message.overview) {
      applySocial(message.overview);
      const eventType = message.event?.type || "";
      if (eventType === "direct-message") {
        await refreshConversations({ rerender: false });
        if (state.view === "friends" && state.activeConversation?.id === message.event.conversationId) await loadConversation(message.event.conversationId);
        else if (message.event.senderId !== state.user.id) toast(t("toast.newPrivateMessage", "You received a new private message."));
      }
      if (eventType === "account-suspended" && message.event.targetId === state.user.id) {
        const session = await apiRequest("/api/auth/session");
        applyUser(session.user);
        state.view = "suspended";
        render();
        return;
      }
      if (eventType === "challenge-accepted" && message.event.matchId) {
        await enterChallengeMatch(message.event.matchId, { announce: true });
        return;
      }
      if (eventType === "challenge-declined") toast(t("challenge.declined", "Your friend declined the challenge."));
      if (eventType === "challenge-cancelled") toast(t("challenge.cancel", "Challenge cancelled."));
      if (eventType === "challenge-expired") toast(t("challenge.expired", "Challenge expired."));
      if (state.view === "publicProfile") await refreshCurrentPublicProfile();
      else if (["home","friends","settings"].includes(state.view) || state.modal === "notifications" || eventType.startsWith("challenge-")) render();
    }
  };
  socket.onclose = () => {
    if (generation !== socialRuntime.generation || !state.user.id) return;
    clearInterval(socialRuntime.heartbeatTimer);
    socialRuntime.reconnectTimer = setTimeout(connectSocialRealtime, 1200);
  };
}

function updateConnectionIndicator() {
  const indicator = document.querySelector(".connection-quality");
  if (!indicator) return;
  const unstable = state.realtime.status === "connected" && Number.isFinite(state.realtime.latency) && state.realtime.latency > 500;
  const label = state.realtime.status === "connected" ? (unstable ? t("game.connectionUnstable","Unstable") : t("game.connectionGood","Good")) : "Reconnecting";
  indicator.className = `connection-quality ${state.realtime.status === "connected" ? (unstable ? "unstable" : "good") : "reconnecting"}`;
  indicator.title = `Game connection: ${label}`;
  indicator.lastChild.textContent = label;
}

function setRealtimeStatus(status, latency = state.realtime.latency) {
  state.realtime.status = status;
  state.realtime.latency = latency;
  updateConnectionIndicator();
}

function sendRealtime(payload) {
  const socket = realtimeRuntime.socket;
  if (!socket || socket.readyState !== WebSocket.OPEN) return false;
  socket.send(JSON.stringify(payload));
  return true;
}

function rejectPendingRealtime(code = "REALTIME_UNAVAILABLE", message = "The real-time game connection was interrupted.") {
  for (const pending of realtimeRuntime.pending.values()) {
    const error = new Error(message);
    error.code = code;
    pending.reject(error);
  }
  realtimeRuntime.pending.clear();
}

function disconnectRealtime({ reconnect = false } = {}) {
  realtimeRuntime.generation += 1;
  if (realtimeRuntime.reconnectTimer) clearTimeout(realtimeRuntime.reconnectTimer);
  if (realtimeRuntime.heartbeatTimer) clearInterval(realtimeRuntime.heartbeatTimer);
  realtimeRuntime.reconnectTimer = null;
  realtimeRuntime.heartbeatTimer = null;
  const socket = realtimeRuntime.socket;
  realtimeRuntime.socket = null;
  if (socket && socket.readyState < WebSocket.CLOSING) socket.close(1000, "Leaving match.");
  rejectPendingRealtime();
  if (!reconnect) {
    realtimeRuntime.matchId = null;
    realtimeRuntime.reconnectAttempts = 0;
    setRealtimeStatus("offline", null);
  }
}

async function syncMatchAfterReconnect() {
  if (!state.gameId || state.view !== "game") return;
  try {
    const result = await apiRequest(`/api/matches/${state.gameId}`);
    if (result.match?.id === state.gameId) applyMatchSnapshot(result.match);
  } catch {}
}

function shouldKeepMatchRealtime(matchId) {
  return Boolean(matchId && state.view === "game" && state.gameId === matchId
    && (state.game?.status === "active" || state.resultVisible));
}

function scheduleRealtimeReconnect(matchId) {
  if (!shouldKeepMatchRealtime(matchId)) return;
  if (realtimeRuntime.reconnectTimer) return;
  setRealtimeStatus("reconnecting", null);
  if (state.setup.mode === "call" && !state.call.endedByUser && state.call.status !== "unavailable") {
    state.call.status = "reconnecting";
  }
  render();
  const delay = Math.min(8_000, 400 * (2 ** Math.min(realtimeRuntime.reconnectAttempts, 4)));
  realtimeRuntime.reconnectTimer = setTimeout(() => {
    realtimeRuntime.reconnectTimer = null;
    realtimeRuntime.reconnectAttempts += 1;
    void syncMatchAfterReconnect();
    connectRealtime(matchId);
  }, delay);
}

function startRealtimeHeartbeat() {
  if (realtimeRuntime.heartbeatTimer) clearInterval(realtimeRuntime.heartbeatTimer);
  realtimeRuntime.lastPongAt = Date.now();
  const ping = () => {
    const socket = realtimeRuntime.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    if (Date.now() - realtimeRuntime.lastPongAt > 25_000) {
      socket.close(4000, "Heartbeat timed out.");
      return;
    }
    sendRealtime({ type: "ping", sentAt: Date.now() });
  };
  ping();
  realtimeRuntime.heartbeatTimer = setInterval(ping, 10_000);
}

function connectRealtime(matchId) {
  if (!matchId || typeof WebSocket === "undefined") {
    scheduleRealtimeReconnect(matchId);
    return;
  }
  if (realtimeRuntime.socket?.readyState === WebSocket.OPEN && realtimeRuntime.matchId === matchId) return;
  disconnectRealtime({ reconnect: true });
  realtimeRuntime.matchId = matchId;
  const generation = realtimeRuntime.generation;
  setRealtimeStatus(realtimeRuntime.reconnectAttempts ? "reconnecting" : "connecting", null);

  let socket;
  try { socket = new WebSocket(realtimeURL(matchId)); } catch { scheduleRealtimeReconnect(matchId); return; }
  realtimeRuntime.socket = socket;

  socket.addEventListener("message", event => {
    if (generation !== realtimeRuntime.generation) return;
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    void handleRealtimeMessage(message);
  });
  socket.addEventListener("close", () => {
    if (generation !== realtimeRuntime.generation) return;
    realtimeRuntime.socket = null;
    if (realtimeRuntime.heartbeatTimer) clearInterval(realtimeRuntime.heartbeatTimer);
    realtimeRuntime.heartbeatTimer = null;
    rejectPendingRealtime();
    if (callRuntime.peer) restartCall("reconnecting");
    scheduleRealtimeReconnect(matchId);
  });
  socket.addEventListener("error", () => {
    if (generation === realtimeRuntime.generation) setRealtimeStatus("reconnecting", null);
  });
}

async function handleRealtimeMessage(message) {
  if (message.type === "ready") {
    realtimeRuntime.reconnectAttempts = 0;
    setRealtimeStatus("connected", 0);
    startRealtimeHeartbeat();
    if (message.match?.id === state.gameId) applyMatchSnapshot(message.match);
    if (message.rtcConfig) callRuntime.rtcConfig = message.rtcConfig;
    if (state.setup.mode === "call" && state.game?.status === "active" && !state.call.endedByUser) {
      await initializeCall(message.rtcConfig || callRuntime.rtcConfig);
    }
    return;
  }
  if (message.type === "pong") {
    realtimeRuntime.lastPongAt = Date.now();
    const latency = message.sentAt ? Math.max(0, Date.now() - Number(message.sentAt)) : null;
    setRealtimeStatus("connected", latency);
    if (state.clockSync && Number.isFinite(Number(message.serverNow))) {
      state.clockSync.offsetMs = Number(message.serverNow) - Date.now() + Math.max(0, Number(latency) || 0) / 2;
    }
    return;
  }
  if (message.type === "match-snapshot") {
    if (message.match?.id === state.gameId) applyMatchSnapshot(message.match);
    if (message.requestId && realtimeRuntime.pending.has(message.requestId)) {
      realtimeRuntime.pending.get(message.requestId).resolve(message.match);
      realtimeRuntime.pending.delete(message.requestId);
    }
    return;
  }
  if (message.type === "rematch-request") {
    state.rematchRequest = message.request || null;
    if (state.rematchRequest?.direction === "incoming") {
      state.modal = "rematch-request";
      state.modalData = null;
    }
    render();
    return;
  }
  if (message.type === "rematch-accepted") {
    state.rematchRequest = null;
    state.modal = null;
    state.modalData = null;
    state.resultVisible = false;
    if (message.match) {
      openMatchedGame(message.match, { announce: false });
      toast(t("toast.rematchAccepted", "Rematch accepted — colors have been swapped"));
      playSound("start");
    }
    return;
  }
  if (["rematch-declined", "rematch-cancelled", "rematch-expired"].includes(message.type)) {
    const request = message.request || state.rematchRequest;
    state.rematchRequest = null;
    if (state.modal === "rematch-request") state.modal = null;
    render();
    if (message.type === "rematch-declined") {
      toast(t("toast.rematchDeclined", "Rematch declined."));
    } else if (message.type === "rematch-cancelled") {
      toast(t("toast.rematchRequestCancelled", request?.direction === "incoming" ? `${request.player?.username || "Your opponent"} cancelled the rematch request.` : "Rematch request cancelled."));
    } else {
      toast(t("toast.rematchExpired", request?.direction === "outgoing" ? "Your rematch request expired." : "Rematch request expired."));
    }
    return;
  }
  if (message.type === "rematch-error") {
    if (state.rematchRequest?.status === "sending") state.rematchRequest = null;
    render();
    toast(message.message || "The rematch request could not be completed.");
    return;
  }
  if (message.type === "error") {
    if (message.match?.id === state.gameId) applyMatchSnapshot(message.match);
    if (message.requestId && realtimeRuntime.pending.has(message.requestId)) {
      const error = new Error(message.message || "The server rejected that move.");
      error.code = message.code;
      error.status = message.status;
      realtimeRuntime.pending.get(message.requestId).reject(error);
      realtimeRuntime.pending.delete(message.requestId);
    } else if (message.code === "CALL_UNAVAILABLE" || message.code === "INVALID_CALL_SIGNAL") {
      state.call.status = "unavailable";
      state.call.error = message.message;
      render();
    }
    return;
  }
  if (message.type === "peer-presence") {
    if (!message.connected) {
      state.call.peerPresent = false;
      if (callRuntime.peer?.connectionState === "connected") state.call.status = "reconnecting";
    }
    if (state.view === "game" && state.setup.mode === "call") render();
    return;
  }
  if (message.type === "call-peer-ready") {
    state.call.peerPresent = Boolean(message.ready);
    state.call.remoteCameraSignaled = Boolean(message.camera);
    state.call.remoteCamera = state.call.remoteCameraSignaled && Boolean(liveRemoteCameraTrack());
    if (message.ready && !callRuntime.peer && callRuntime.localStream) createPeerConnection();
    if (message.ready && localPeerCreatesOffer()) {
      callRuntime.negotiationRequested = true;
      await negotiateCall();
    }
    render();
    return;
  }
  if (message.type === "call-peer-state") {
    state.call.remoteCameraSignaled = Boolean(message.camera);
    state.call.remoteCamera = state.call.remoteCameraSignaled && Boolean(liveRemoteCameraTrack());
    render();
    return;
  }
  if (message.type === "call-peer-left") {
    state.call.peerPresent = false;
    state.call.remoteCamera = false;
    state.call.remoteCameraSignaled = false;
    if (state.game?.status === "active" && !state.call.endedByUser) state.call.status = "reconnecting";
    closePeerConnection();
    render();
    return;
  }
  if (message.type === "signal") {
    await handleCallSignal(message.signal);
    return;
  }
  if (message.type === "call-ended") cleanupCall({ notify: false });
}

function sendRealtimeMove(move, requestId, expectedPositionRevision) {
  return new Promise((resolve, reject) => {
    if (!sendRealtime({ type: "move", requestId, expectedPositionRevision, move })) {
      const error = new Error("The real-time game connection is unavailable.");
      error.code = "REALTIME_UNAVAILABLE";
      reject(error);
      return;
    }
    const timer = setTimeout(() => {
      if (!realtimeRuntime.pending.has(requestId)) return;
      realtimeRuntime.pending.delete(requestId);
      const error = new Error("The real-time move confirmation timed out.");
      error.code = "REALTIME_TIMEOUT";
      reject(error);
    }, 5_000);
    realtimeRuntime.pending.set(requestId, {
      resolve: value => { clearTimeout(timer); resolve(value); },
      reject: error => { clearTimeout(timer); reject(error); }
    });
  });
}

function callStatus(status, error = state.call.error) {
  state.call.status = status;
  state.call.error = error || "";
  if (state.view === "game" && state.setup.mode === "call") render();
}

function recordCallDiagnostic(event, error = null) {
  const peer = callRuntime.peer;
  const entry = {
    event,
    at: new Date().toISOString(),
    connection: peer?.connectionState || "none",
    ice: peer?.iceConnectionState || "none",
    signaling: peer?.signalingState || "none",
    camera: state.call.cameraStatus,
    errorName: error?.name || null
  };
  callRuntime.diagnostics.push(entry);
  if (callRuntime.diagnostics.length > 30) callRuntime.diagnostics.shift();
  console.info("[BoardCalls Call]", entry);
}

function syncCallMediaElements() {
  const localVideos = document.querySelectorAll('[data-call-media="local"]');
  const remoteVideos = document.querySelectorAll('[data-call-media="remote"]');
  const remoteAudio = document.querySelector("#remote-call-audio");
  const videoPlayback = [];
  const localHasVideo = callRuntime.localStream?.getVideoTracks().some(track => track.readyState === "live");
  const remoteHasVideo = callRuntime.remoteStream?.getVideoTracks().some(track => track.readyState === "live");
  localVideos.forEach(video => {
    if (video.srcObject !== callRuntime.localStream) video.srcObject = callRuntime.localStream;
    video.muted = true;
    if (localHasVideo) {
      try { videoPlayback.push(Promise.resolve(video.play())); } catch (error) { videoPlayback.push(Promise.reject(error)); }
    }
  });
  remoteVideos.forEach(video => {
    if (video.srcObject !== callRuntime.remoteStream) video.srcObject = callRuntime.remoteStream;
    video.muted = true;
    if (remoteHasVideo) {
      try { videoPlayback.push(Promise.resolve(video.play())); } catch (error) { videoPlayback.push(Promise.reject(error)); }
    }
  });
  if (videoPlayback.length && !callRuntime.videoPlaybackAttempt) {
    callRuntime.videoPlaybackAttempt = Promise.allSettled(videoPlayback).then(results => {
      const blocked = results.some(result => result.status === "rejected");
      if (blocked !== state.call.needsVideoPlayback) {
        state.call.needsVideoPlayback = blocked;
        if (blocked) render();
        else document.querySelectorAll('[data-action="resume-call-media"]').forEach(button => {
          if (button.textContent?.includes("resume video")) button.remove();
        });
      }
      if (blocked) recordCallDiagnostic("video-playback-blocked", results.find(result => result.status === "rejected")?.reason);
    }).finally(() => { callRuntime.videoPlaybackAttempt = null; });
  } else if (!videoPlayback.length && state.call.needsVideoPlayback) {
    state.call.needsVideoPlayback = false;
  }
  if (!remoteAudio || !callRuntime.remoteStream?.getAudioTracks().some(track => track.readyState === "live")) return;
  if (remoteAudio.srcObject !== callRuntime.remoteStream) remoteAudio.srcObject = callRuntime.remoteStream;
  remoteAudio.autoplay = true;
  remoteAudio.muted = state.call.deafened;
  remoteAudio.volume = state.call.deafened ? 0 : 1;
  if (state.call.deafened) return;
  if (!callRuntime.playbackAttempt) {
    let playback;
    try { playback = remoteAudio.play(); } catch (error) { playback = Promise.reject(error); }
    callRuntime.playbackAttempt = Promise.resolve(playback).then(() => {
      if (state.call.needsPlayback) {
        state.call.needsPlayback = false;
        document.querySelector('[data-action="resume-call-media"]')?.remove();
      }
    }).catch(() => {
      if (!state.call.needsPlayback) {
        state.call.needsPlayback = true;
        render();
      }
    }).finally(() => { callRuntime.playbackAttempt = null; });
  }
}

function closePeerConnection() {
  if (callRuntime.reconnectTimer) clearTimeout(callRuntime.reconnectTimer);
  callRuntime.reconnectTimer = null;
  if (callRuntime.connectWatchdog) clearTimeout(callRuntime.connectWatchdog);
  callRuntime.connectWatchdog = null;
  const peer = callRuntime.peer;
  callRuntime.peer = null;
  callRuntime.videoSender = null;
  callRuntime.pendingCandidates = [];
  callRuntime.makingOffer = false;
  callRuntime.ignoreOffer = false;
  callRuntime.isSettingRemoteAnswerPending = false;
  callRuntime.negotiationRequested = false;
  if (peer) {
    peer.ontrack = null;
    peer.onicecandidate = null;
    peer.onconnectionstatechange = null;
    peer.oniceconnectionstatechange = null;
    peer.onnegotiationneeded = null;
    peer.onsignalingstatechange = null;
    peer.close();
  }
  for (const track of callRuntime.remoteStream?.getTracks() || []) track.stop();
  callRuntime.remoteStream = null;
  state.call.remoteCamera = false;
}

function setCallSenderParameters(sender, { maxBitrate, degradationPreference = null } = {}) {
  if (!sender?.getParameters || !sender?.setParameters) return;
  try {
    const parameters = sender.getParameters();
    parameters.encodings = parameters.encodings?.length ? parameters.encodings : [{}];
    if (Number.isFinite(maxBitrate)) parameters.encodings[0].maxBitrate = maxBitrate;
    if (degradationPreference) parameters.degradationPreference = degradationPreference;
    Promise.resolve(sender.setParameters(parameters)).catch(() => {});
  } catch {}
}

function callPeerIsConnected(peer) {
  return peer?.connectionState === "connected" || ["connected", "completed"].includes(peer?.iceConnectionState);
}

function handleCallConnectionChange(peer) {
  if (peer !== callRuntime.peer || state.call.endedByUser) return;
  recordCallDiagnostic("connection-state");
  if (callPeerIsConnected(peer)) {
    if (callRuntime.reconnectTimer) clearTimeout(callRuntime.reconnectTimer);
    callRuntime.reconnectTimer = null;
    if (callRuntime.connectWatchdog) clearTimeout(callRuntime.connectWatchdog);
    callRuntime.connectWatchdog = null;
    callRuntime.restartAttempts = 0;
    callStatus("connected", "");
    syncCallMediaElements();
    return;
  }
  const connectionState = peer.connectionState;
  const iceState = peer.iceConnectionState;
  if (connectionState === "failed" || iceState === "failed") {
    requestCallIceRestart(peer);
    return;
  }
  if (connectionState === "disconnected" || iceState === "disconnected") {
    callStatus("reconnecting", "Unable to connect the call. Retrying…");
    if (!callRuntime.reconnectTimer) {
      callRuntime.reconnectTimer = setTimeout(() => {
        callRuntime.reconnectTimer = null;
        if (peer === callRuntime.peer && !callPeerIsConnected(peer)) requestCallIceRestart(peer);
      }, 3_000);
    }
    return;
  }
  if (["new", "connecting", undefined].includes(connectionState) || ["new", "checking"].includes(iceState)) {
    callStatus(callRuntime.restartAttempts ? "reconnecting" : "connecting", "");
  }
}

function createPeerConnection() {
  closePeerConnection();
  if (typeof RTCPeerConnection === "undefined") throw new Error("This browser does not support WebRTC calls.");
  const peer = new RTCPeerConnection({
    iceServers: callRuntime.rtcConfig?.iceServers || [],
    bundlePolicy: "max-bundle"
  });
  callRuntime.peer = peer;
  callRuntime.remoteStream = new MediaStream();
  recordCallDiagnostic("peer-created");

  for (const track of callRuntime.localStream?.getAudioTracks().filter(candidate => candidate.readyState === "live") || []) {
    const sender = peer.addTrack(track, callRuntime.localStream);
    setCallSenderParameters(sender, { maxBitrate: 64_000 });
  }
  const videoTrack = callRuntime.localStream?.getVideoTracks()?.[0] || null;
  try {
    callRuntime.videoSender = peer.addTransceiver("video", { direction: "sendrecv" }).sender;
    if (videoTrack) Promise.resolve(callRuntime.videoSender.replaceTrack(videoTrack)).catch(() => {});
  } catch {
    callRuntime.videoSender = videoTrack ? peer.addTrack(videoTrack, callRuntime.localStream) : null;
  }
  setCallSenderParameters(callRuntime.videoSender, { maxBitrate: 400_000, degradationPreference: "balanced" });

  peer.onicecandidate = event => {
    const candidate = event.candidate ? (event.candidate.toJSON?.() || {
      candidate: event.candidate.candidate,
      sdpMid: event.candidate.sdpMid,
      sdpMLineIndex: event.candidate.sdpMLineIndex,
      usernameFragment: event.candidate.usernameFragment
    }) : null;
    sendRealtime({ type: "signal", signal: { kind: "candidate", candidate } });
  };
  peer.ontrack = event => {
    const track = event.track;
    if (!callRuntime.remoteStream) callRuntime.remoteStream = new MediaStream();
    if (!callRuntime.remoteStream.getTracks().some(existing => existing.id === track.id)) callRuntime.remoteStream.addTrack(track);
    if (track.kind === "video") {
      const update = enabled => {
        state.call.remoteCamera = enabled && state.call.remoteCameraSignaled && track.readyState === "live";
        if (state.view === "game") render();
      };
      track.onunmute = () => update(true);
      track.onmute = () => update(false);
      track.onended = () => update(false);
      update(!track.muted);
    } else {
      track.onunmute = syncCallMediaElements;
      track.onended = syncCallMediaElements;
    }
    syncCallMediaElements();
  };
  peer.onnegotiationneeded = () => {
    callRuntime.negotiationRequested = true;
    if (state.call.peerPresent && localPeerCreatesOffer()) void negotiateCall();
  };
  peer.onsignalingstatechange = () => {
    if (peer === callRuntime.peer && peer.signalingState === "stable" && callRuntime.negotiationRequested && state.call.peerPresent && localPeerCreatesOffer()) {
      void negotiateCall();
    }
  };
  peer.onconnectionstatechange = () => handleCallConnectionChange(peer);
  peer.oniceconnectionstatechange = () => handleCallConnectionChange(peer);
  syncCallMediaElements();
  return peer;
}

async function initializeCall(config = callRuntime.rtcConfig) {
  if (callRuntime.starting) return callRuntime.starting;
  if (state.call.endedByUser || state.game?.status !== "active" || state.setup.mode !== "call") return;
  callRuntime.rtcConfig = config || { iceServers: [] };
  state.call.turnAvailable = Boolean(callRuntime.rtcConfig.turnAvailable);
  state.call.error = "";
  state.call.status = "connecting";
  render();

  callRuntime.starting = (async () => {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      state.call.status = "unavailable";
      state.call.error = "Call Mode requires HTTPS and a browser with microphone support.";
      render();
      return;
    }
    const existingAudioTracks = callRuntime.localStream?.getAudioTracks() || [];
    const liveAudioTrack = existingAudioTracks.find(track => track.readyState === "live");
    if (!liveAudioTrack) {
      try {
        for (const track of existingAudioTracks) {
          callRuntime.localStream?.removeTrack(track);
          track.stop();
        }
        let audioStream;
        try {
          audioStream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
            video: false
          });
        } catch (error) {
          if (!["OverconstrainedError", "TypeError"].includes(error?.name)) throw error;
          audioStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        }
        const audioTrack = audioStream.getAudioTracks()[0];
        if (!audioTrack) throw new Error("Microphone track unavailable");
        if (!callRuntime.localStream) callRuntime.localStream = new MediaStream();
        callRuntime.localStream.addTrack(audioTrack);
        if (state.call.endedByUser || state.game?.status !== "active" || state.setup.mode !== "call") {
          audioTrack.stop();
          callRuntime.localStream.removeTrack(audioTrack);
          return;
        }
        state.call.mic = audioTrack.enabled;
      } catch {
        state.call.status = "unavailable";
        state.call.error = "Microphone access is required for voice chat.";
        render();
        return;
      }
    }
    if (!callRuntime.peer || ["closed", "failed"].includes(callRuntime.peer.connectionState)) createPeerConnection();
    sendRealtime({ type: "call-ready", camera: state.call.camera });
    sendRealtime({ type: "call-state", mic: state.call.mic, camera: state.call.camera });
    render();
  })().finally(() => { callRuntime.starting = null; });
  return callRuntime.starting;
}

async function negotiateCall({ iceRestart = false } = {}) {
  const peer = callRuntime.peer;
  if (!peer || !state.call.peerPresent || state.call.endedByUser) {
    callRuntime.negotiationRequested = true;
    return;
  }
  if (!localPeerCreatesOffer()) return;
  if (callRuntime.makingOffer || peer.signalingState !== "stable") {
    callRuntime.negotiationRequested = true;
    return;
  }
  try {
    callRuntime.makingOffer = true;
    callRuntime.negotiationRequested = false;
    const offer = await peer.createOffer({ iceRestart });
    if (peer !== callRuntime.peer) return;
    await peer.setLocalDescription(offer);
    sendRealtime({ type: "signal", signal: { kind: "description", description: peer.localDescription.toJSON?.() || peer.localDescription } });
    armCallConnectWatchdog(peer);
  } catch {
    restartCall("reconnecting");
  } finally {
    callRuntime.makingOffer = false;
  }
}

async function handleCallSignal(signal) {
  if (!signal || state.call.endedByUser || state.setup.mode !== "call") return;
  if (!callRuntime.peer) await initializeCall(callRuntime.rtcConfig);
  const peer = callRuntime.peer;
  if (!peer) return;
  try {
    if (signal.kind === "description") {
      const readyForOffer = !callRuntime.makingOffer
        && (peer.signalingState === "stable" || callRuntime.isSettingRemoteAnswerPending);
      const offerCollision = signal.description.type === "offer" && !readyForOffer;
      callRuntime.ignoreOffer = state.playerColor === "w" && offerCollision;
      if (callRuntime.ignoreOffer) return;
      if (offerCollision && peer.signalingState !== "stable") {
        try { await peer.setLocalDescription({ type: "rollback" }); } catch {}
      }
      callRuntime.isSettingRemoteAnswerPending = signal.description.type === "answer";
      await peer.setRemoteDescription(signal.description);
      callRuntime.isSettingRemoteAnswerPending = false;
      for (const candidate of callRuntime.pendingCandidates.splice(0)) {
        try { await peer.addIceCandidate(candidate); } catch (error) { if (!callRuntime.ignoreOffer) throw error; }
      }
      if (signal.description.type === "offer") {
        const answer = await peer.createAnswer();
        await peer.setLocalDescription(answer);
        sendRealtime({ type: "signal", signal: { kind: "description", description: peer.localDescription.toJSON?.() || peer.localDescription } });
        armCallConnectWatchdog(peer);
      }
    } else if (signal.kind === "candidate") {
      if (callRuntime.ignoreOffer) return;
      if (peer.remoteDescription) await peer.addIceCandidate(signal.candidate);
      else callRuntime.pendingCandidates.push(signal.candidate);
    }
  } catch {
    callRuntime.isSettingRemoteAnswerPending = false;
    restartCall("reconnecting");
  }
}

function requestCallIceRestart(peer) {
  if (peer !== callRuntime.peer || state.call.endedByUser || state.game?.status !== "active") return;
  if (!localPeerCreatesOffer()) {
    restartCall("reconnecting");
    return;
  }
  if (callRuntime.reconnectTimer) clearTimeout(callRuntime.reconnectTimer);
  callRuntime.reconnectTimer = null;
  if (callRuntime.restartAttempts >= 2) {
    restartCall("reconnecting");
    return;
  }
  callRuntime.restartAttempts += 1;
  callRuntime.negotiationRequested = true;
  callStatus("reconnecting", "Unable to connect the call. Retrying…");
  try {
    const supportsRestart = typeof peer.restartIce === "function";
    if (supportsRestart) peer.restartIce();
    void negotiateCall({ iceRestart: !supportsRestart });
  } catch {
    restartCall("reconnecting");
    return;
  }
  callRuntime.reconnectTimer = setTimeout(() => {
    callRuntime.reconnectTimer = null;
    if (peer === callRuntime.peer && !callPeerIsConnected(peer)) requestCallIceRestart(peer);
  }, 8_000);
}

function restartCall(status = "reconnecting") {
  if (state.call.endedByUser || state.game?.status !== "active" || state.setup.mode !== "call") return;
  closePeerConnection();
  state.call.status = status;
  state.call.error = "Unable to connect the call. Retrying…";
  render();
  callRuntime.reconnectTimer = setTimeout(() => {
    callRuntime.reconnectTimer = null;
    if (realtimeRuntime.socket?.readyState === WebSocket.OPEN) {
      try {
        callRuntime.restartAttempts = 0;
        createPeerConnection();
        sendRealtime({ type: "call-ready", camera: state.call.camera });
      } catch {
        state.call.status = "unavailable";
        state.call.error = t("call.unavailable","Call unavailable");
        render();
      }
    }
  }, 700);
}

function cleanupCall({ notify = false, endedByUser = false, rerender = true } = {}) {
  if (notify) sendRealtime({ type: "call-leave" });
  callRuntime.cameraDesired = false;
  callRuntime.cameraGeneration += 1;
  if (callRuntime.cameraMuteTimer) clearTimeout(callRuntime.cameraMuteTimer);
  callRuntime.cameraMuteTimer = null;
  closePeerConnection();
  for (const track of callRuntime.localStream?.getTracks() || []) track.stop();
  callRuntime.localStream = null;
  callRuntime.restartAttempts = 0;
  callRuntime.playbackAttempt = null;
  callRuntime.videoPlaybackAttempt = null;
  state.call.mic = false;
  state.call.deafened = false;
  state.call.micBeforeDeafen = false;
  state.call.camera = false;
  state.call.cameraStatus = "off";
  state.call.remoteCamera = false;
  state.call.remoteCameraSignaled = false;
  state.call.peerPresent = false;
  state.call.needsPlayback = false;
  state.call.needsVideoPlayback = false;
  state.call.endedByUser = endedByUser;
  state.call.status = endedByUser ? "unavailable" : "idle";
  state.call.error = endedByUser ? t("toast.youLeftCall", "You left the call") : "";
  if (rerender && state.view === "game" && state.setup.mode === "call") render();
}

async function toggleMicrophone() {
  if (state.call.deafened) return;
  const track = callRuntime.localStream?.getAudioTracks()?.[0];
  if (!track) {
    await initializeCall(callRuntime.rtcConfig);
    return;
  }
  track.enabled = !track.enabled;
  state.call.mic = track.enabled;
  sendRealtime({ type: "call-state", mic: state.call.mic, camera: state.call.camera });
  render();
}

function toggleDeafen() {
  const track = callRuntime.localStream?.getAudioTracks()?.[0];
  if (!track || state.call.endedByUser) return;
  if (!state.call.deafened) {
    state.call.micBeforeDeafen = Boolean(track.enabled);
    state.call.deafened = true;
    track.enabled = false;
    state.call.mic = false;
  } else {
    state.call.deafened = false;
    track.enabled = Boolean(state.call.micBeforeDeafen);
    state.call.mic = track.enabled;
  }
  sendRealtime({ type: "call-state", mic: state.call.mic, camera: state.call.camera });
  render();
}

function liveLocalCameraTrack() {
  return callRuntime.localStream?.getVideoTracks().find(track => track.readyState === "live") || null;
}

function liveRemoteCameraTrack() {
  return callRuntime.remoteStream?.getVideoTracks().find(track => track.readyState === "live" && !track.muted) || null;
}

async function stopLocalCamera({ notify = true, rerender = true } = {}) {
  callRuntime.cameraDesired = false;
  callRuntime.cameraGeneration += 1;
  if (callRuntime.cameraMuteTimer) clearTimeout(callRuntime.cameraMuteTimer);
  callRuntime.cameraMuteTimer = null;
  try { await callRuntime.videoSender?.replaceTrack(null); } catch (error) { recordCallDiagnostic("camera-detach-failed", error); }
  for (const track of callRuntime.localStream?.getVideoTracks() || []) {
    track.onmute = null;
    track.onunmute = null;
    track.onended = null;
    callRuntime.localStream.removeTrack(track);
    track.stop();
  }
  state.call.camera = false;
  state.call.cameraStatus = "off";
  state.call.needsVideoPlayback = false;
  state.call.error = "";
  if (notify) sendRealtime({ type: "call-state", mic: state.call.mic, camera: false });
  recordCallDiagnostic("camera-off");
  if (rerender) render();
}

async function startLocalCamera({ recovering = false } = {}) {
  if (callRuntime.cameraStarting) return callRuntime.cameraStarting;
  if (!callRuntime.localStream || !callRuntime.peer) await initializeCall(callRuntime.rtcConfig);
  if (!callRuntime.localStream || !callRuntime.peer || state.call.endedByUser) return;
  callRuntime.cameraDesired = true;
  const generation = ++callRuntime.cameraGeneration;
  state.call.camera = false;
  state.call.cameraStatus = recovering ? "reconnecting" : "starting";
  state.call.error = "";
  recordCallDiagnostic(recovering ? "camera-recovery-start" : "camera-start");
  render();

  callRuntime.cameraStarting = (async () => {
    let cameraTrack = null;
    try {
      let cameraStream;
      try {
        cameraStream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "user" }, width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24, max: 30 } }
        });
      } catch (error) {
        if (!['OverconstrainedError', 'TypeError'].includes(error?.name)) throw error;
        cameraStream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
      }
      cameraTrack = cameraStream.getVideoTracks()[0];
      if (!cameraTrack || cameraTrack.readyState !== "live") throw new Error("Camera track unavailable");
      if (!callRuntime.cameraDesired || generation !== callRuntime.cameraGeneration || state.call.endedByUser) {
        cameraStream.getTracks().forEach(track => track.stop());
        return;
      }
      try { cameraTrack.contentHint = "motion"; } catch {}
      for (const existing of callRuntime.localStream.getVideoTracks()) {
        callRuntime.localStream.removeTrack(existing);
        existing.stop();
      }
      callRuntime.localStream.addTrack(cameraTrack);
      if (callRuntime.videoSender?.replaceTrack) {
        await callRuntime.videoSender.replaceTrack(cameraTrack);
      } else {
        callRuntime.videoSender = callRuntime.peer.addTrack(cameraTrack, callRuntime.localStream);
        callRuntime.negotiationRequested = true;
        if (state.call.peerPresent) void negotiateCall();
      }
      if (!callRuntime.cameraDesired || generation !== callRuntime.cameraGeneration || cameraTrack.readyState !== "live") {
        await callRuntime.videoSender?.replaceTrack(null);
        callRuntime.localStream.removeTrack(cameraTrack);
        cameraTrack.stop();
        return;
      }
      setCallSenderParameters(callRuntime.videoSender, { maxBitrate: 400_000, degradationPreference: "balanced" });
      cameraTrack.onmute = () => {
        if (!callRuntime.cameraDesired || generation !== callRuntime.cameraGeneration) return;
        if (callRuntime.cameraMuteTimer) clearTimeout(callRuntime.cameraMuteTimer);
        callRuntime.cameraMuteTimer = setTimeout(() => {
          if (!callRuntime.cameraDesired || generation !== callRuntime.cameraGeneration || !cameraTrack.muted) return;
          state.call.camera = false;
          state.call.cameraStatus = "reconnecting";
          sendRealtime({ type: "call-state", mic: state.call.mic, camera: false });
          recordCallDiagnostic("camera-track-muted");
          if (state.view === "game") render();
        }, 700);
      };
      cameraTrack.onunmute = () => {
        if (!callRuntime.cameraDesired || generation !== callRuntime.cameraGeneration || cameraTrack.readyState !== "live") return;
        if (callRuntime.cameraMuteTimer) clearTimeout(callRuntime.cameraMuteTimer);
        callRuntime.cameraMuteTimer = null;
        state.call.camera = true;
        state.call.cameraStatus = "on";
        sendRealtime({ type: "call-state", mic: state.call.mic, camera: true });
        recordCallDiagnostic("camera-track-resumed");
        if (state.view === "game") render();
      };
      cameraTrack.onended = () => {
        if (generation !== callRuntime.cameraGeneration) return;
        callRuntime.localStream?.removeTrack(cameraTrack);
        state.call.camera = false;
        sendRealtime({ type: "call-state", mic: state.call.mic, camera: false });
        if (!callRuntime.cameraDesired) {
          state.call.cameraStatus = "off";
          return;
        }
        state.call.cameraStatus = "reconnecting";
        recordCallDiagnostic("camera-track-ended");
        if (state.view === "game") render();
        if (document.visibilityState !== "hidden") setTimeout(() => {
          if (callRuntime.cameraDesired && generation === callRuntime.cameraGeneration) {
            callRuntime.cameraStarting = null;
            void startLocalCamera({ recovering: true });
          }
        }, 350);
      };
      state.call.camera = !cameraTrack.muted;
      state.call.cameraStatus = cameraTrack.muted ? "reconnecting" : "on";
      state.call.error = "";
      sendRealtime({ type: "call-state", mic: state.call.mic, camera: state.call.camera });
      recordCallDiagnostic(state.call.camera ? "camera-on" : "camera-awaiting-frames");
      render();
      syncCallMediaElements();
    } catch (error) {
      if (cameraTrack) {
        callRuntime.localStream?.removeTrack(cameraTrack);
        cameraTrack.stop();
      }
      callRuntime.cameraDesired = false;
      state.call.camera = false;
      state.call.cameraStatus = "unavailable";
      state.call.error = t("toast.cameraDenied", "Camera access denied");
      sendRealtime({ type: "call-state", mic: state.call.mic, camera: false });
      recordCallDiagnostic("camera-start-failed", error);
      render();
    }
  })().finally(() => { callRuntime.cameraStarting = null; });
  return callRuntime.cameraStarting;
}

async function toggleCamera() {
  if (callRuntime.cameraStarting) return callRuntime.cameraStarting;
  if (callRuntime.cameraDesired || liveLocalCameraTrack()) return stopLocalCamera();
  return startLocalCamera();
}

async function resumeCallMedia() {
  const remote = document.querySelector("#remote-call-audio");
  const videos = [...document.querySelectorAll('[data-call-media]')];
  let audioBlocked = false;
  let videoBlocked = false;
  try {
    const context = audioContext();
    if (context?.state === "suspended") await context.resume();
    if (!remote || !callRuntime.remoteStream) throw new Error("Remote audio is not ready");
    if (remote.srcObject !== callRuntime.remoteStream) remote.srcObject = callRuntime.remoteStream;
    remote.muted = false;
    remote.volume = 1;
    await Promise.resolve(remote.play());
  } catch {
    audioBlocked = Boolean(callRuntime.remoteStream?.getAudioTracks().some(track => track.readyState === "live"));
  }
  const videoResults = await Promise.allSettled(videos.map(video => {
    const stream = video.dataset.callMedia === "local" ? callRuntime.localStream : callRuntime.remoteStream;
    if (video.srcObject !== stream) video.srcObject = stream;
    video.muted = true;
    try { return Promise.resolve(video.play()); } catch (error) { return Promise.reject(error); }
  }));
  videoBlocked = videoResults.some(result => result.status === "rejected");
  state.call.needsPlayback = audioBlocked;
  state.call.needsVideoPlayback = videoBlocked;
  recordCallDiagnostic(videoBlocked ? "video-resume-blocked" : "media-resumed", videoResults.find(result => result.status === "rejected")?.reason);
  render();
}

async function restoreCallAfterForeground() {
  if (document.visibilityState === "hidden" || state.view !== "game" || state.game?.status !== "active" || state.setup.mode !== "call" || state.call.endedByUser) return;
  if (realtimeRuntime.socket?.readyState !== WebSocket.OPEN) {
    connectRealtime(state.gameId);
    return;
  }
  const liveAudio = callRuntime.localStream?.getAudioTracks().some(track => track.readyState === "live");
  if (!liveAudio || !callRuntime.peer) {
    if (!liveAudio) closePeerConnection();
    await initializeCall(callRuntime.rtcConfig);
  } else if (["failed", "disconnected", "closed"].includes(callRuntime.peer.connectionState)
    || ["failed", "disconnected", "closed"].includes(callRuntime.peer.iceConnectionState)) {
    requestCallIceRestart(callRuntime.peer);
  }
  if (callRuntime.cameraDesired && !liveLocalCameraTrack() && !callRuntime.cameraStarting) {
    await startLocalCamera({ recovering: true });
  }
  syncCallMediaElements();
}

async function testAudioDevices() {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    toast(t("toast.audioRequiresHttps", "Audio testing requires HTTPS and browser media support"));
    return;
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    const context = audioContext();
    if (!context) throw new Error("Audio playback is unavailable.");
    await context.resume();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    gain.gain.setValueAtTime(.0001, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(.08, context.currentTime + .02);
    gain.gain.exponentialRampToValueAtTime(.0001, context.currentTime + .22);
    oscillator.frequency.value = 660;
    oscillator.connect(gain).connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + .24);

    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);
    const samples = new Uint8Array(analyser.frequencyBinCount);
    let peak = 0;
    const startedAt = performance.now();
    while (performance.now() - startedAt < 1_200) {
      analyser.getByteFrequencyData(samples);
      peak = Math.max(peak, ...samples);
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
    source.disconnect();
    analyser.disconnect();
    toast(peak > 12 ? "Speaker tone played and microphone audio detected" : "Speaker tone played. Microphone is connected, but no sound was detected");
  } catch {
    toast(t("toast.micRequired", "Microphone access is required for the device test. Enable it in browser settings."));
  } finally {
    for (const track of stream?.getTracks() || []) track.stop();
  }
}

function messageTime(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Now" : date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function applyMatchSnapshot(match, { open = false, announce = false } = {}) {
  if (!match?.id) return;
  const sameMatch = state.gameId === match.id;
  if (sameMatch && Number.isInteger(match.revision) && match.revision < state.matchSnapshotRevision) return;
  const previousHistoryLength = sameMatch ? state.game?.history?.length || 0 : 0;
  const previousRevision = sameMatch ? state.matchSnapshotRevision : -1;
  const previousPlayerColor = sameMatch ? state.playerColor : null;
  const hadIncomingDrawOffer = state.incomingDrawOffer;
  const hadPendingDrawOffer = state.drawOfferPending;
  const previousMessageCount = sameMatch ? state.messages.length : 0;
  if (!sameMatch) clearBoardDrawings({ refresh: false });
  else if ((match.game?.history?.length || 0) !== previousHistoryLength) clearBoardDrawings({ refresh: false });
  if (!sameMatch) {
    state.matchRatingStart = safeRating(state.user.rating);
    state.ratingResult = null;
    state.rematchRequest = null;
    if (state.modal === "rematch-request") state.modal = null;
  }
  if (match.ratingResult) {
    const before = Number(match.ratingResult.before);
    const after = Number(match.ratingResult.after);
    const change = Number(match.ratingResult.change);
    if ([before, after, change].every(Number.isFinite)) {
      state.ratingResult = { before, after, change };
      state.user.rating = after;
    }
  }
  state.gameId = match.id;
  state.playerColor = match.playerColor;
  state.boardOrientation = sameMatch ? state.boardOrientation : match.playerColor;
  state.opponent = match.opponent;
  state.setup = { ...state.setup, type: "online", minutes: match.minutes, mode: match.mode, rated: match.rated !== false };
  state.game = match.game;
  state.matchSnapshotRevision = match.revision;
  state.matchRevision = Number.isInteger(match.positionRevision) ? match.positionRevision : match.revision;
  state.clockSync = match.timing ? {
    turnDeadlineAt: match.timing.turnDeadlineAt,
    offsetMs: Number(match.timing.serverNow) - Date.now() + Math.max(0, Number(state.realtime.latency) || 0) / 2
  } : null;
  state.messages = (match.messages || []).map(message => ({ ...message, time: messageTime(message.createdAt) }));
  state.drawOfferPending = Boolean(match.drawOfferPending);
  state.incomingDrawOffer = Boolean(match.drawOffer);
  state.matchmaking = false;
  state.matchmakingStep = 0;
  state.moveSubmitting = false;
  if (!sameMatch || previousPlayerColor !== match.playerColor || state.game.status !== "active") clearPremove();
  if (state.pendingPremoveRetry && state.premoves.length && state.game.turn === state.playerColor && state.game.status === "active") {
    state.pendingPremoveRetry = false;
    void attemptPremove();
  }

  if (open) {
    if (!sameMatch) {
      cleanupCall({ notify: false, rerender: false });
      state.call.endedByUser = false;
      state.call.status = match.mode === "call" ? "connecting" : "idle";
      state.call.error = "";
    }
    state.reviewWorker?.terminate();
    state.reviewWorker = null;
    state.selected = null;
    state.legal = [];
    state.promotion = null;
    state.premoves = [];
    state.premoveSelection = null;
    state.premoveLegal = [];
    state.reviewAnalysis = null;
    state.reviewStatus = "idle";
    state.gamePanel = match.mode === "call" ? "comm" : "moves";
    state.resultVisible = false;
    state.endSoundForGame = null;
    state.view = "game";
  }

  if (state.incomingDrawOffer && !hadIncomingDrawOffer && state.game.status === "active") state.modal = "draw-response";
  const revisionChanged = previousRevision !== match.revision;
  const metadataChanged = hadIncomingDrawOffer !== state.incomingDrawOffer
    || hadPendingDrawOffer !== state.drawOfferPending
    || previousMessageCount !== state.messages.length;
  const newestMove = sameMatch && state.game.history.length > previousHistoryLength ? state.game.history.at(-1) : null;
  if (open || revisionChanged || metadataChanged) {
    const needsFullRender = open || !sameMatch || hadIncomingDrawOffer !== state.incomingDrawOffer || state.game.status !== "active";
    if (needsFullRender) render();
    else renderGameLiveUpdate();
    if (newestMove?.color !== state.playerColor) playMoveSound(newestMove);
    checkGameComplete();
    if (newestMove?.color !== state.playerColor) void attemptPremove();
  } else {
    document.querySelectorAll("[data-clock-color]").forEach(clock => {
      const color = clock.dataset.clockColor;
      clock.textContent = formatClock(state.game.clocks[color]);
    });
  }
  if (state.game.status !== "active") {
    stopMatchPolling();
    cleanupCall({ notify: false, rerender: false });
    if (state.historySyncedGameId !== match.id) {
      state.historySyncedGameId = match.id;
      void refreshGameHistory({ rerender: false });
    }
  }
  if (announce) {
    toast(t("toast.matchedWith", "Matched with {name}", { name: match.opponent.username }));
    playSound("start");
  }
}

function openMatchedGame(match, options = {}) {
  stopMatchPolling();
  applyMatchSnapshot(match, { open: true, ...options });
  saveOnlineMatchId();
  requestAnimationFrame(() => window.scrollTo(0, 0));
  if (state.game?.status === "active") connectRealtime(match.id);
}

async function pollMatchmaking(token) {
  if (state.matchToken !== token || !state.matchmaking) return;
  try {
    const result = await apiRequest("/api/matchmaking/status");
    if (state.matchToken !== token || !state.matchmaking) return;
    if (result.status === "matched") {
      openMatchedGame(result.match, { announce: true });
      return;
    }
  } catch (error) {
    state.matchmaking = false;
    render();
    toast(error.message);
    return;
  }
  state.matchPollTimer = setTimeout(() => pollMatchmaking(token), 900);
}

async function beginMatchmaking() {
  if (state.setup.type !== "online") {
    toast(t("toast.privateNotAvailable", "Private invites are not available yet. Choose Competitive online to play a real registered player."));
    return;
  }
  stopMatchPolling();
  state.matchmaking = true;
  state.matchmakingStep = 0;
  const token = Symbol("real-match");
  state.matchToken = token;
  render();
  try {
    const result = await apiRequest("/api/matchmaking/join", {
      method: "POST",
      body: { minutes: Number(state.setup.minutes === "custom" ? state.setup.custom : state.setup.minutes), mode: state.setup.mode }
    });
    if (state.matchToken !== token || !state.matchmaking) return;
    if (result.status === "matched") {
      openMatchedGame(result.match, { announce: true });
      return;
    }
    state.matchPollTimer = setTimeout(() => pollMatchmaking(token), 650);
  } catch (error) {
    state.matchmaking = false;
    render();
    toast(error.message);
  }
}

async function cancelMatchmaking() {
  state.matchToken = null;
  state.matchmaking = false;
  stopMatchPolling();
  render();
  try { await apiRequest("/api/matchmaking", { method: "DELETE" }); } catch {}
}

function checkGameComplete() {
  if (state.game?.status !== "active" && state.view === "game") {
    clearPremove();
    clearBoardDrawings();
    clearSavedBotGame();
    clearSavedMatchId();
    if (state.setup.type === "practice") void savePracticeGame();
    if (state.endSoundForGame !== state.gameId) {
      state.endSoundForGame = state.gameId;
      playSound(state.game.status === "checkmate" ? "checkmate" : "end");
    }
    setTimeout(() => {
      if (state.view === "game") { state.resultVisible = true; render(); }
    }, 450);
  }
}

function ensurePracticeWorker() {
  if (practiceRuntime.worker) return practiceRuntime.worker;
  const worker = new Worker("/practice-worker.js", { type: "module" });
  worker.onmessage = event => {
    const pending = practiceRuntime.pending;
    if (!pending || event.data?.requestId !== pending.id) return;
    practiceRuntime.pending = null;
    if (event.data.type === "error") pending.reject(new Error(event.data.message));
    else pending.resolve(event.data);
  };
  worker.onerror = () => {
    practiceRuntime.pending?.reject(new Error(t("toast.practiceEngineStopped", "Practice engine stopped")));
    practiceRuntime.pending = null;
    worker.terminate();
    practiceRuntime.worker = null;
  };
  practiceRuntime.worker = worker;
  return worker;
}

function requestPracticeMove() {
  if (nativeConfig.localPracticeEngine) {
    return (async () => {
      practiceRuntime.modulePromise ||= import("./offline-practice-engine.js");
      const module = await practiceRuntime.modulePromise;
      practiceRuntime.engine ||= module.createOfflinePracticeEngine({ workerUrl: nativeConfig.localPracticeEngine });
      const result = await practiceRuntime.engine.move(structuredClone(state.game), state.practice.bot?.id || "club");
      const coordinate = String(result.move || "");
      if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(coordinate)) throw new Error(t("toast.offlineBotInvalid", "Invalid offline bot"));
      return {
        ...result,
        move: { from: fromAlgebraic(coordinate.slice(0, 2)), to: fromAlgebraic(coordinate.slice(2, 4)), promotion: coordinate[4] || null }
      };
    })();
  }
  const id = ++practiceRuntime.requestId;
  return new Promise((resolve, reject) => {
    practiceRuntime.pending = { id, resolve, reject };
    ensurePracticeWorker().postMessage({ type: "move", requestId: id, level: state.practice.bot?.id || "club", game: structuredClone(state.game) });
  });
}

async function playPracticeBotMove() {
  if (state.setup.type !== "practice" || state.game?.status !== "active" || state.game.turn === state.playerColor || state.practice.thinking) return;
  state.practice.thinking = true;
  renderGameLiveUpdate();
  try {
    const result = await requestPracticeMove();
    if (state.setup.type !== "practice" || state.game?.status !== "active" || state.game.turn === state.playerColor) return;
    await new Promise(resolve => setTimeout(resolve, Math.max(120, Number(result.delay) || 250)));
    clearBoardDrawings({ refresh: false });
    const record = playMove(state.game, result.move);
    if (!record) throw new Error(t("toast.practiceIllegalMove", "Illegal move"));
    state.practice.thinking = false;
    playMoveSound(record);
    render();
    checkGameComplete();
    saveBotGameState();
    void attemptPremove();
  } catch (error) {
    state.practice.thinking = false;
    renderGameLiveUpdate();
    toast(error.message || t("toast.practiceEngineError", "The practice engine could not move."));
  }
}

function startPracticeGame() {
  const bot = state.practice.bot;
  if (!bot) return;
  clearSavedBotGame();
  const choice = state.practice.setup.color;
  const playerColor = choice === "random" ? (Math.random() < .5 ? "w" : "b") : choice;
  const noTimer = true;
  const minutes = 60;
  state.practice.setup.time = "none";
  state.practice.setup.custom = null;
  state.game = createGame(minutes);
  state.setup = { ...state.setup, type: "practice", mode: "chat", minutes };
  state.playerColor = playerColor;
  state.boardOrientation = playerColor;
  state.opponent = { username: bot.name, avatar: null, rating: Number(String(bot.elo).replace("+", "")) || 1200 };
  state.practice.noTimer = noTimer;
  state.practice.thinking = false;
  state.practice.savedId = null;
  state.practice.localOnly = Boolean(nativeConfig.isNative && (state.offlineOnly || state.networkOnline === false || !state.user.id));
  state.gameId = globalThis.crypto?.randomUUID?.() || `practice-${Date.now()}`;
  state.selected = null; state.legal = []; state.promotion = null; clearPremove(); clearBoardDrawings({ refresh: false });
  state.messages = [];
  state.gamePanel = "moves";
  state.resultVisible = false;
  state.view = "game";
  state.modal = null;
  render();
  playSound("start");
  if (playerColor === "b") void playPracticeBotMove();
}

async function savePracticeGame() {
  if (!state.game || state.practice.savedId || state.setup.type !== "practice") return;
  const payload = {
    id: state.gameId, bot: state.practice.bot, playerColor: state.playerColor,
    minutes: Number(state.setup.minutes) || 5, noTimer: state.practice.noTimer,
    assistance: state.practice.setup, status: state.game.status, winner: state.game.winner,
    moves: state.game.history.map(move => ({ from: move.from, to: move.to, promotion: move.promotion || null })),
    clocks: state.game.clocks
  };
  const localRecord = {
    ...payload,
    id: state.gameId,
    minutes: null,
    noTimer: true,
    moveCount: payload.moves.length,
    completedAt: Date.now(),
    result: payload.winner == null ? "draw" : payload.winner === payload.playerColor ? "win" : "loss",
    storage: "local"
  };
  if (nativeConfig.isNative && state.practice.localOnly) {
    try {
      saveLocalPracticeRecord(localRecord);
      state.practice.savedId = state.gameId;
    } catch (error) { toast(error.message); }
    return;
  }
  try {
    const result = await apiRequest("/api/practice-games", { method: "POST", body: payload });
    state.practice.savedId = result.game?.id || state.gameId;
    void refreshPracticeHistory({ rerender: false });
  } catch (error) {
    if (nativeConfig.isNative) {
      try {
        saveLocalPracticeRecord(localRecord);
        state.practice.savedId = state.gameId;
        toast(t("toast.savedOffline", "Saved on this device as Offline Practice."));
      } catch { toast(error.message || t("toast.practiceHistoryError", "Practice history could not be saved.")); }
    } else toast(error.message || t("toast.practiceHistoryError", "Practice history could not be saved."));
  }
}

function undoPracticeTurn() {
  if (state.setup.type !== "practice" || !state.practice.setup.allowUndo || state.practice.thinking || state.game.history.length < 2) return;
  const moves = state.game.history.slice(0, -2).map(move => ({ from: move.from, to: move.to, promotion: move.promotion || null }));
  const rebuilt = createGame(Number(state.setup.minutes) || 60);
  for (const move of moves) playMove(rebuilt, move);
  state.game = rebuilt;
  state.practice.savedId = null;
  clearPremove();
  clearBoardDrawings({ refresh: false });
  renderGameLiveUpdate();
  toast(t("toast.lastTurnUndone", "Last turn undone"));
}

function clearPremove() {
  state.premoves = [];
  state.premoveSelection = null;
  state.premoveLegal = [];
}

function undoLastPremove() {
  state.premoves = state.premoves.slice(0, -1);
  state.premoveSelection = null;
  state.premoveLegal = [];
}

function makeQueuedPremove(move) {
  const order = ++premoveSequence;
  return {
    id: `premove-${order}`,
    order,
    from: { ...move.from },
    to: { ...move.to },
    promotion: move.promotion || null,
    queuedAtRevision: state.matchRevision,
  };
}

function projectedPremoveGame() {
  const projected = structuredClone(state.game);
  for (const queued of state.premoves) {
    projected.turn = state.playerColor;
    projected.status = "active";
    projected.winner = null;
    if (projected.board[queued.to.row]?.[queued.to.col]?.color === state.playerColor) projected.board[queued.to.row][queued.to.col] = null;
    if (!playMove(projected, queued)) break;
  }
  projected.turn = state.playerColor;
  projected.status = "active";
  projected.winner = null;
  return projected;
}

function rebuildPremoveQueueFrom(game, queue) {
  const projected = structuredClone(game);
  const rebuilt = [];
  for (const queued of queue) {
    projected.turn = state.playerColor;
    projected.status = "active";
    projected.winner = null;
    const legalForQueue = speculativePremoveMovesFor(projected, queued.from.row, queued.from.col).find(move =>
      move.to.row === queued.to.row && move.to.col === queued.to.col && (move.promotion || null) === (queued.promotion || null)
    );
    if (!legalForQueue) continue;
    if (projected.board[queued.to.row][queued.to.col]?.color === state.playerColor) projected.board[queued.to.row][queued.to.col] = null;
    const record = playMove(projected, legalForQueue);
    if (!record) continue;
    rebuilt.push(queued);
  }
  return rebuilt;
}

function rebuildPremoveTailAfterHeadDrop(tail = state.premoves) {
  // Dependency policy: replay remaining queued moves from the latest authoritative
  // position. Moves whose source no longer exists, whose geometry is impossible,
  // or whose promotion no longer matches are dropped. Independent later moves that
  // still replay from that projected position are preserved in original FIFO order.
  state.premoves = rebuildPremoveQueueFrom(state.game, tail);
  state.premoveSelection = null;
  state.premoveLegal = [];
}

function queuePremove(move) {
  if (state.user.preferences?.premove === false) {
    toast(t("toast.premoveDisabled", "Premove is disabled in Settings."));
    return;
  }
  if (state.premoves.length >= PREMOVE_QUEUE_CAP) state.premoves.shift();
  state.premoves = [...state.premoves, makeQueuedPremove(move)];
  state.premoveSelection = null;
  state.premoveLegal = [];
  state.promotion = null;
  renderGameLiveUpdate();
}

const publicRoutes = {
  "/privacy-policy": "privacyPolicy",
  "/terms-of-play": "termsOfPlay",
  "/cookies": "cookieNotice"
};
const appRoutes = { "/practice": "practice", "/classes": "practice", "/admin": "admin" };

function profileUsernameFromPath(pathname = window.location.pathname) {
  const match = /^\/(?:u|profile)\/([^/]+)\/?$/.exec(pathname);
  if (!match) return null;
  try { return decodeURIComponent(match[1]); } catch { return match[1]; }
}

async function loadPublicProfile(username, { navigate = true } = {}) {
  const clean = String(username || "").trim();
  if (!clean) return;
  state.publicProfile = null;
  state.publicProfileStatus = "loading";
  state.publicProfileError = "";
  state.view = "publicProfile";
  state.modal = null;
  if (navigate) {
    const path = `/u/${encodeURIComponent(clean)}`;
    if (window.location.pathname !== path) window.history.pushState({ view: "publicProfile", username: clean }, "", path);
  }
  render();
  try {
    const result = await apiRequest(`/api/public-profiles/${encodeURIComponent(clean)}`);
    state.publicProfile = result.profile;
    state.publicProfileStatus = "complete";
  } catch (error) {
    state.publicProfileStatus = "error";
    state.publicProfileError = error.code === "PLAYER_NOT_FOUND" || /not found/i.test(error.message) ? "Player not found." : "Could not load profile. Please try again.";
  }
  render();
}

async function refreshCurrentPublicProfile() {
  const username = state.publicProfile?.username || profileUsernameFromPath();
  if (state.view === "publicProfile" && username) await loadPublicProfile(username, { navigate: false });
}

function routePath(view) {
  return Object.entries({ ...publicRoutes, ...appRoutes }).find(([, routeView]) => routeView === view)?.[0] || "/";
}

function navigateToRoute(view) {
  const path = routePath(view);
  if (window.location.pathname !== path) window.history.pushState({ view }, "", path);
  setView(view === "welcome" && state.user.id ? "home" : view);
}

function handleSquare(row, col) {
  if (!state.game || state.game.status !== "active" || state.moveSubmitting || state.promotion) return;
  const piece = state.game.board[row][col];

  if (state.game.turn !== state.playerColor) {
    if (state.user.preferences?.premove === false) {
      toast(t("toast.premoveDisabled", "Premove is disabled in Settings."));
      return;
    }
    const destinationMoves = state.premoveLegal.filter(move => move.to.row === row && move.to.col === col);
    if (state.premoveSelection && destinationMoves.length) {
      if (destinationMoves.some(move => move.promotion)) {
        state.promotion = { color: state.playerColor, moves: destinationMoves, premove: true };
        state.premoveSelection = null;
        state.premoveLegal = [];
        renderGameLiveUpdate();
        return;
      }
      queuePremove(destinationMoves[0]);
      return;
    }
    const projected = projectedPremoveGame();
    const projectedPiece = projected.board[row]?.[col];
    if (projectedPiece?.color === state.playerColor) {
      state.premoveSelection = { row, col };
      state.premoveLegal = speculativePremoveMovesFor(projected, row, col);
    } else {
      state.premoveSelection = null;
      state.premoveLegal = [];
    }
    renderGameLiveUpdate();
    return;
  }

  clearPremove();
  const destinationMoves = state.legal.filter(move => move.to.row === row && move.to.col === col);
  if (state.selected && destinationMoves.length) {
    if (destinationMoves.some(move => move.promotion)) {
      state.promotion = { color: state.playerColor, moves: destinationMoves, premove: false };
      state.selected = null;
      state.legal = [];
      renderGameLiveUpdate();
      return;
    }
    void commitPlayerMove(destinationMoves[0]);
    return;
  }
  if (piece?.color === state.playerColor) {
    state.selected = { row, col };
    state.legal = legalMovesFor(state.game, row, col);
  } else {
    state.selected = null;
    state.legal = [];
  }
  renderGameLiveUpdate();
}

function clearPieceDrag() {
  if (dragRuntime.frame) cancelAnimationFrame(dragRuntime.frame);
  dragRuntime.ghost?.remove();
  if (dragRuntime.sourcePiece) dragRuntime.sourcePiece.style.opacity = "";
  dragRuntime.pointerId = null;
  dragRuntime.from = null;
  dragRuntime.sourcePiece = null;
  dragRuntime.ghost = null;
  dragRuntime.moved = false;
  dragRuntime.frame = 0;
}

function schedulePieceDragFrame(x, y) {
  dragRuntime.x = x;
  dragRuntime.y = y;
  if (dragRuntime.frame) return;
  dragRuntime.frame = requestAnimationFrame(() => {
    dragRuntime.frame = 0;
    if (dragRuntime.ghost) dragRuntime.ghost.style.transform = `translate3d(${dragRuntime.x}px, ${dragRuntime.y}px, 0) translate(-50%, -50%) scale(1.08)`;
  });
}

function beginPieceDrag(event) {
  if (event.button !== 0 || dragRuntime.pointerId !== null || state.view !== "game" || state.game?.status !== "active" || state.moveSubmitting || state.promotion) return;
  const square = event.target.closest("[data-square]");
  const pieceElement = square?.querySelector(".piece");
  if (!square || !pieceElement) return;
  const [row, col] = square.dataset.square.split(",").map(Number);
  if (state.game.board[row][col]?.color !== state.playerColor) return;
  dragRuntime.pointerId = event.pointerId;
  dragRuntime.from = { row, col };
  dragRuntime.startX = event.clientX;
  dragRuntime.startY = event.clientY;
  dragRuntime.x = event.clientX;
  dragRuntime.y = event.clientY;
  dragRuntime.sourcePiece = pieceElement;
  square.setPointerCapture?.(event.pointerId);
}

function movePieceDrag(event) {
  if (event.pointerId !== dragRuntime.pointerId || !dragRuntime.from) return;
  const distance = Math.hypot(event.clientX - dragRuntime.startX, event.clientY - dragRuntime.startY);
  if (!dragRuntime.moved && distance < 6) return;
  event.preventDefault();
  if (!dragRuntime.moved) {
    dragRuntime.moved = true;
    dragRuntime.ghost = dragRuntime.sourcePiece.cloneNode(true);
    dragRuntime.ghost.classList.add("drag-ghost");
    document.body.append(dragRuntime.ghost);
    dragRuntime.sourcePiece.style.opacity = ".22";
  }
  schedulePieceDragFrame(event.clientX, event.clientY);
}

function finishPieceDrag(event) {
  if (event.pointerId !== dragRuntime.pointerId) return;
  const from = dragRuntime.from;
  const moved = dragRuntime.moved;
  const target = moved ? document.elementFromPoint(event.clientX, event.clientY)?.closest?.("[data-square]") : null;
  clearPieceDrag();
  if (!moved) return;
  event.preventDefault();
  dragRuntime.suppressClickUntil = Date.now() + 350;
  if (!target) return;
  const [toRow, toCol] = target.dataset.square.split(",").map(Number);
  if (from.row === toRow && from.col === toCol) return;
  handleSquare(from.row, from.col);
  handleSquare(toRow, toCol);
}

async function validateMoveOnServer(move, history) {
  const response = await fetch("/api/validate-move", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      minutes: Number(state.setup.minutes === "custom" ? state.setup.custom : state.setup.minutes),
      history,
      move: { from: move.from, to: move.to, promotion: move.promotion || null }
    })
  });
  if (!response.ok) return false;
  const result = await response.json();
  return result.legal === true;
}

async function commitPlayerMove(move, { fromPremove = false } = {}) {
  if (state.moveSubmitting) return;
  const previousGame = structuredClone(state.game);
  const history = state.game.history.map(record => ({ from: record.from, to: record.to, promotion: record.promotion || null }));
  const expectedPositionRevision = state.matchRevision;
  const clientMoveId = globalThis.crypto?.randomUUID?.() || `move-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  state.moveSubmitting = true;
  clearBoardDrawings({ refresh: false });
  if (fromPremove && state.setup.type === "online" && state.gameId) {
    state.promotion = null;
    state.selected = null;
    state.legal = [];
    renderGameLiveUpdate();
    try {
      const wireMove = { from: move.from, to: move.to, promotion: move.promotion || null };
      let confirmedMatch;
      try {
        confirmedMatch = await sendRealtimeMove(wireMove, clientMoveId, expectedPositionRevision);
      } catch (realtimeError) {
        if (!["REALTIME_UNAVAILABLE", "REALTIME_TIMEOUT"].includes(realtimeError.code)) throw realtimeError;
        const result = await apiRequest(`/api/matches/${state.gameId}/move`, {
          method: "POST",
          body: { ...wireMove, expectedPositionRevision, clientMoveId }
        });
        confirmedMatch = result.match;
      }
      if (confirmedMatch?.id === state.gameId) applyMatchSnapshot(confirmedMatch);
    } catch (error) {
      state.game = previousGame;
      state.moveSubmitting = false;
      rebuildPremoveTailAfterHeadDrop();
      toast(error.message || "The server rejected that move");
      renderGameLiveUpdate();
    }
    return;
  }
  const record = playMove(state.game, move);
  if (!record) {
    state.moveSubmitting = false;
    clearPremove();
    toast(t("toast.moveNoLongerLegal", "That move is no longer legal"));
    renderGameLiveUpdate();
    return;
  }
  state.promotion = null;
  state.selected = null;
  state.legal = [];
  if (!fromPremove) clearPremove();
  playMoveSound(record);
  renderGameLiveUpdate();

  if (state.setup.type === "online" && state.gameId) {
    try {
      const wireMove = { from: move.from, to: move.to, promotion: move.promotion || null };
      let confirmedMatch;
      try {
        confirmedMatch = await sendRealtimeMove(wireMove, clientMoveId, expectedPositionRevision);
      } catch (realtimeError) {
        if (!["REALTIME_UNAVAILABLE", "REALTIME_TIMEOUT"].includes(realtimeError.code)) throw realtimeError;
        const result = await apiRequest(`/api/matches/${state.gameId}/move`, {
          method: "POST",
          body: { ...wireMove, expectedPositionRevision, clientMoveId }
        });
        confirmedMatch = result.match;
      }
      if (confirmedMatch?.id === state.gameId) applyMatchSnapshot(confirmedMatch);
    } catch (error) {
      state.game = previousGame;
      state.moveSubmitting = false;
      clearPremove();
      toast(error.message || "The server rejected that move");
      renderGameLiveUpdate();
    }
    return;
  }
  if (state.setup.type === "practice") {
    state.moveSubmitting = false;
    checkGameComplete();
    saveBotGameState();
    if (state.game.status === "active") void playPracticeBotMove();
    return;
  }
  let verified = false;
  try {
    verified = await validateMoveOnServer(move, history);
  } catch {
    state.game = previousGame;
    state.moveSubmitting = false;
    if (state.pendingPremoveRetry && state.premoves.length) void attemptPremove();
    toast(t("toast.moveVerificationUnavailable", "Move verification is temporarily unavailable"));
    renderGameLiveUpdate();
    return;
  }
  if (!verified) {
    state.game = previousGame;
    state.moveSubmitting = false;
    if (state.pendingPremoveRetry && state.premoves.length) void attemptPremove();
    toast(t("toast.serverRejectedMove", "The server rejected that move"));
    renderGameLiveUpdate();
    return;
  }
  state.moveSubmitting = false;
  if (state.pendingPremoveRetry && state.premoves.length) void attemptPremove();
  checkGameComplete();
}

async function attemptPremove() {
  if (!state.premoves.length || state.user.preferences?.premove === false) return;
  if (!state.game || state.game.status !== "active") {
    clearPremove();
    renderGameLiveUpdate();
    return;
  }
  if (state.game.turn !== state.playerColor) return;
  if (state.moveSubmitting) { state.pendingPremoveRetry = true; return; }
  state.pendingPremoveRetry = false;
  const queued = state.premoves[0];
  const legal = legalMovesFor(state.game, queued.from.row, queued.from.col).find(move =>
    move.to.row === queued.to.row && move.to.col === queued.to.col && (move.promotion || null) === (queued.promotion || null)
  );
  if (!legal) {
    rebuildPremoveTailAfterHeadDrop(state.premoves.slice(1));
    renderGameLiveUpdate();
    toast(t("toast.premoveCancelledPositionChanged", "Premove cancelled because the position changed"));
    return;
  }
  state.premoves.shift();
  await commitPlayerMove(legal, { fromPremove: true });
}

function choosePromotion(piece) {
  const pending = state.promotion;
  if (!pending || pending.color !== state.playerColor) return;
  if (!["q", "r", "b", "n"].includes(piece)) return;
  const move = pending.moves.find(candidate => candidate.promotion === piece);
  if (!move) return;
  if (pending.premove) {
    queuePremove(move);
    return;
  }
  if (state.game?.turn !== state.playerColor) return;
  void commitPlayerMove(move);
}

function updateReviewIndex(value) {
  state.reviewIndex = Math.max(0, Math.min(state.game.history.length, Number(value)));
  state.reviewTrial = null;
  state.reviewMode = "played";
  clearBoardDrawings({ refresh: false });
  render();
}

async function openSavedGame(gameId) {
  try {
    let saved;
    try {
      ({ game: saved } = await apiRequest(`/api/games/${gameId}`));
    } catch (participantError) {
      if (participantError?.code === "GAME_NOT_FOUND") {
        ({ game: saved } = await apiRequest(`/api/games/${gameId}/review`));
      } else throw participantError;
    }
    const replay = createGame(saved.minutes);
    for (const move of saved.moves || []) {
      if (!playMove(replay, move)) throw new Error("This saved game contains an invalid move.");
    }
    replay.status = saved.status;
    replay.winner = saved.winner;
    replay.clocks = saved.clocks || replay.clocks;
    state.game = replay;
    state.gameId = saved.id;
    state.playerColor = saved.playerColor || (saved.whitePlayer?.id === state.user.id ? "w" : saved.blackPlayer?.id === state.user.id ? "b" : "w");
    state.boardOrientation = state.playerColor;
    state.opponent = saved.opponent || { username: "Opponent", avatar: null };
    state.setup = { ...state.setup, type: "online", minutes: saved.minutes, mode: saved.mode, rated: saved.rated !== false };
    state.reviewTrial = null;
    state.reviewAnalysis = null;
    state.reviewProgress = 0;
    state.reviewStatus = "idle";
    state.reviewMode = "played";
    state.reviewIndex = replay.history.length;
    clearBoardDrawings({ refresh: false });
    setView("review");
  } catch (error) {
    toast(error.message || t("toast.gameCouldNotBeOpened", "That saved game could not be opened."));
  }
}

async function openPracticeReview(gameId) {
  try {
    const local = nativeConfig.isNative ? readLocalPracticeGames().find(game => game.id === gameId) : null;
    const saved = local || (await apiRequest(`/api/practice-games/${gameId}`)).game;
    const replay = createGame(saved.minutes || 60);
    for (const move of saved.moves || []) if (!playMove(replay, move)) throw new Error("This practice game contains an invalid move.");
    replay.status = saved.status; replay.winner = saved.winner; replay.clocks = saved.clocks || replay.clocks;
    state.game = replay; state.gameId = saved.id; state.playerColor = saved.playerColor; state.boardOrientation = saved.playerColor;
    state.practice.bot = saved.bot; state.practice.noTimer = Boolean(saved.noTimer);
    state.opponent = { username: saved.bot?.name || "BoardCalls Bot", avatar: null, rating: Number(String(saved.bot?.elo || 1200).replace("+","")) || 1200 };
    state.setup = { ...state.setup, type: "practice", mode: "chat", minutes: saved.minutes || 60 };
    state.reviewTrial = null; state.reviewAnalysis = null; state.reviewProgress = 0; state.reviewStatus = "idle"; state.reviewMode = "played"; state.reviewIndex = replay.history.length;
    clearBoardDrawings({ refresh: false });
    setView("review");
  } catch (error) { toast(error.message || t("toast.practiceCouldNotBeOpened", "That practice game could not be opened.")); }
}

app.addEventListener("contextmenu", event => {
  if (event.target.closest(".chess-board")) {
    event.preventDefault();
    if (state.view === "game" && state.premoves.length) {
      clearPremove();
      renderGameLiveUpdate();
      toast(t("toast.premovesCleared", "Premoves cleared"));
    }
  }
});
app.addEventListener("pointerdown", clearBoardDrawingsOnPrimaryPointer);
app.addEventListener("pointerdown", beginBoardDrawing);
app.addEventListener("pointerdown", beginPieceDrag);
document.addEventListener("pointermove", moveBoardDrawing, { passive: false });
document.addEventListener("pointermove", movePieceDrag, { passive: false });
document.addEventListener("pointerup", finishBoardDrawing);
document.addEventListener("pointerup", finishPieceDrag);
document.addEventListener("pointercancel", cancelBoardDrawing);
document.addEventListener("pointercancel", clearPieceDrag);
document.addEventListener("lostpointercapture", clearPieceDrag);
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && ["game", "review"].includes(state.view) && state.boardDrawings.length) {
    clearBoardDrawings();
    toast(t("toast.drawingsCleared", "Drawings cleared"));
    return;
  }
  if (event.key === "Escape" && state.view === "game" && state.premoves.length) {
    clearPremove();
    renderGameLiveUpdate();
    toast(t("toast.premovesCleared", "Premoves cleared"));
  }
});

function handleRightClickBoard(event) {
  if (event.button !== 2) return;
  const board = event.target.closest(".chess-board");
  if (!board || state.view !== "game" || !state.premoves.length) return;
  event.preventDefault();
  clearPieceDrag();
  clearPremove();
  renderGameLiveUpdate();
  toast(t("toast.premovesCleared", "Premoves cleared"));
}

app.addEventListener("pointerdown", handleRightClickBoard);

app.addEventListener("click", async event => {
  if (Date.now() < dragRuntime.suppressClickUntil && event.target.closest("[data-square]")) {
    event.preventDefault();
    return;
  }
  const routeTarget = event.target.closest("[data-route]");
  if (routeTarget) {
    event.preventDefault();
    navigateToRoute(routeTarget.dataset.route);
    return;
  }

  const profileTarget = event.target.closest("[data-profile]");
  if (profileTarget) {
    event.preventDefault();
    await loadPublicProfile(profileTarget.dataset.profile);
    return;
  }

  const viewTarget = event.target.closest("[data-view]");
  if (viewTarget) {
    const view = viewTarget.dataset.view;
    if (view === "gameSetup") state.setup.type = "online";
    setView(view);
    return;
  }

  const promotionChoice = event.target.closest("[data-promotion-piece]");
  if (promotionChoice) {
    choosePromotion(promotionChoice.dataset.promotionPiece);
    return;
  }

  const trialSquare = event.target.closest("[data-trial-square]");
  if (trialSquare) {
    const [row, col] = trialSquare.dataset.trialSquare.split(",").map(Number);
    handleReviewTrialSquare(row, col);
    return;
  }

  const square = event.target.closest("[data-square]");
  if (square) {
    const [row, col] = square.dataset.square.split(",").map(Number);
    handleSquare(row, col);
    return;
  }

  const setupType = event.target.closest("[data-setup-type]");
  if (setupType) { state.setup.type = setupType.dataset.setupType; render(); return; }
  const setupMode = event.target.closest("[data-setup-mode]");
  if (setupMode) { state.setup.mode = setupMode.dataset.setupMode; render(); return; }
  const time = event.target.closest("[data-time]");
  if (time) { state.setup.minutes = time.dataset.time === "custom" ? "custom" : Number(time.dataset.time); render(); return; }
  const gamePanel = event.target.closest("[data-game-panel]");
  if (gamePanel) {
    state.gamePanel = gamePanel.dataset.gamePanel;
    const current = document.querySelector(".game-panel");
    const replacement = elementFromHTML(gamePanelHTML());
    if (current && replacement) current.replaceWith(replacement);
    else render();
    requestAnimationFrame(syncCallMediaElements);
    return;
  }
  const reviewIndex = event.target.closest("[data-review-index]");
  if (reviewIndex) { updateReviewIndex(reviewIndex.dataset.reviewIndex); return; }
  const reviewCategory = event.target.closest("[data-review-category]");
  if (reviewCategory) {
    const analysis = reviewAnalytics();
    const index = analysis.records.findIndex(move => move.color === reviewCategory.dataset.reviewColor && move.classification === reviewCategory.dataset.reviewCategory);
    if (index >= 0) updateReviewIndex(index + 1);
    return;
  }
  const settingsTab = event.target.closest("[data-settings-tab]");
  if (settingsTab) { state.settingsTab = settingsTab.dataset.settingsTab; render(); return; }
  const friendsTab = event.target.closest("[data-friends-tab]");
  if (friendsTab) {
    state.friendsTab = friendsTab.dataset.friendsTab;
    if (state.friendsTab === "chats") await refreshConversations({ rerender: false });
    render();
    return;
  }

  const actionEl = event.target.closest("[data-action]");
  if (!actionEl) return;
  const action = actionEl.dataset.action;
  if (action === "toggle-theme") {
    const previous = state.user.preferences?.theme === "light" ? "light" : "midnight";
    const next = resolvedTheme() === "midnight" ? "light" : "midnight";
    state.user.preferences.theme = next;
    applyThemePreference(next);
    syncThemeToggleControls();
    if (!state.user.id) return;
    try {
      const result = await apiRequest("/api/account/preferences", { method: "PATCH", body: { theme: next } });
      applyUser(result.user);
      syncThemeToggleControls();
    } catch (error) {
      state.user.preferences.theme = previous;
      applyThemePreference(previous);
      syncThemeToggleControls();
      toast(error.message);
    }
    return;
  }
  if (action === "set-board-theme") {
    const previous = normalizeBoardTheme(state.user.preferences?.boardTheme);
    const next = normalizeBoardTheme(actionEl.dataset.boardThemeChoice);
    state.user.preferences.boardTheme = next;
    applyBoardThemePreference(next);
    syncBoardThemeControls(next);
    if (!state.user.id) return;
    try {
      const result = await apiRequest("/api/account/preferences", { method: "PATCH", body: { boardTheme: next } });
      applyUser(result.user);
      syncBoardThemeControls(next);
      toast(t("board.updated", "Chessboard theme updated"));
    } catch (error) {
      state.user.preferences.boardTheme = previous;
      applyBoardThemePreference(previous);
      syncBoardThemeControls(previous);
      toast(error.message);
    }
    return;
  }
  if (action === "toggle-password") {
    const input = document.getElementById(actionEl.dataset.passwordTarget || "");
    if (!(input instanceof HTMLInputElement)) return;
    const selectionStart = input.selectionStart;
    const selectionEnd = input.selectionEnd;
    const reveal = input.type === "password";
    input.type = reveal ? "text" : "password";
    actionEl.setAttribute("aria-label", reveal ? t("auth.hidePassword", "Hide password") : t("auth.showPassword", "Show password"));
    actionEl.setAttribute("aria-pressed", reveal ? "true" : "false");
    actionEl.innerHTML = icon(reveal ? "eyeOff" : "eye", 18);
    input.focus({ preventScroll: true });
    if (selectionStart !== null && selectionEnd !== null) input.setSelectionRange(selectionStart, selectionEnd);
    return;
  }
  if (action === "retry-app") { window.location.reload(); return; }
  if (action === "offline-practice") {
    state.offlineOnly = true;
    state.practiceHistory = readLocalPracticeGames();
    setView("practice");
    return;
  }
  if (action === "open-mobile-menu") { state.modal = "mobile-menu"; state.modalData = null; render(); return; }
  if (action === "view-challenge") { state.friendsTab = "friends"; setView("friends"); return; }
  if (action === "mobile-menu-target") {
    const target = actionEl.dataset.target;
    if (target === "notifications") { state.modal = "notifications"; render(); return; }
    if (target === "mobile-chat") {
      state.friendsTab = "chats";
      await refreshConversations({ rerender: false });
      setView("friends");
      return;
    }
    if (["practice", "settings", "admin"].includes(target)) setView(target);
    return;
  }
  if (action === "cancel-premove") { clearPremove(); renderGameLiveUpdate(); toast(t("toast.premovesCleared", "Premoves cleared")); return; }
  if (action === "undo-premove") { undoLastPremove(); renderGameLiveUpdate(); return; }
  if (action === "choose-practice-bot") {
    state.practice.bot = practiceBots.find(bot => bot.id === actionEl.dataset.botId) || practiceBots[2];
    state.modal = "practice-setup";
    state.modalData = null;
    render();
    return;
  }
  if (action === "practice-undo") { undoPracticeTurn(); return; }
  if (action === "practice-rematch") { state.resultVisible = false; startPracticeGame(); return; }
  if (action === "review-practice") { await openPracticeReview(actionEl.dataset.gameId); return; }
  if (action === "toggle-sounds") { updateSoundPreference(!state.soundsEnabled); render(); toast(state.soundsEnabled ? t("toast.chessSoundsOn", "Chess sounds on") : t("toast.chessSoundsOff", "Chess sounds off")); return; }
  if (action === "forgot") {
    state.passwordResetStep = "code";
    state.passwordResetProof = "";
    setView("forgot");
    return;
  }
  if (action === "resend-reset-code") {
    try {
      const result = await apiRequest("/api/auth/password-reset/request", { method: "POST", body: { email: state.passwordResetEmail } });
      startRecoveryCooldown("passwordResetCooldownUntil", result.retryAfter);
      state.authError = "";
      state.authInfo = t("toast.newCodeSent", "New code sent");
      render();
    } catch (error) { state.authError = error.message; state.authInfo = ""; render(); }
    return;
  }
  if (action === "resend-password-change-code") {
    try {
      const result = await apiRequest("/api/account/password/request", { method: "POST", body: {} });
      startRecoveryCooldown("passwordChangeCooldownUntil", result.retryAfter);
      toast(t("toast.newCodeSent", "A new code has been sent."));
      render();
    } catch (error) { toast(error.message); }
    return;
  }
  if (action === "quick-match") { state.setup.type = "online"; setView("gameSetup"); }
  if (action === "friend-setup") { state.setup.type = "friend"; setView("gameSetup"); }
  if (action === "start-match") { void beginMatchmaking(); return; }
  if (action === "open-private-invite") {
    await refreshFriends({ rerender: false });
    state.modal = "private-invite";
    state.modalData = null;
    render();
    return;
  }
  if (action === "manage-private-invite-friends") {
    state.modal = null;
    state.modalData = null;
    state.friendsTab = "friends";
    setView("friends");
    return;
  }
  if (action === "send-private-invite") {
    const minutes = Number(state.setup.minutes === "custom" ? state.setup.custom : state.setup.minutes);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 60) {
      toast(t("toast.invalidTimeControl", "Choose a time control between 1 and 60 minutes."));
      return;
    }
    actionEl.disabled = true;
    try {
      await createFriendChallenge(actionEl.dataset.friendId, {
        minutes,
        mode: state.setup.mode,
        rated: false,
        color: "random"
      });
    } catch (error) {
      toast(error.message);
      if (actionEl.isConnected) actionEl.disabled = false;
    }
    return;
  }
  if (action === "cancel-match") { void cancelMatchmaking(); return; }
  if (action === "flip-board") { state.boardOrientation = state.boardOrientation === "w" ? "b" : "w"; renderGameLiveUpdate(); }
  if (action === "resign") { state.modal = "resign"; render(); }
  if (action === "offer-draw") { state.modal = "draw"; render(); }
  if (action === "report") { state.modal = "report"; render(); }
  if (action === "close-modal") {
    if (state.modal === "password") state.passwordChangeProof = "";
    state.modal = null;
    state.modalData = null;
    render();
    return;
  }
  if (action === "dismiss-cookie-banner") {
    dismissCookieBanner();
    return;
  }
  if (action === "confirm-resign") {
    state.modal = null;
    if (state.setup.type === "practice") {
      resignGame(state.game, state.playerColor);
      clearPremove();
      clearSavedBotGame();
      render();
      checkGameComplete();
      return;
    }
    try {
      const result = await apiRequest(`/api/matches/${state.gameId}/resign`, { method: "POST", body: {} });
      applyMatchSnapshot(result.match);
    } catch (error) { toast(error.message); render(); }
    return;
  }
  if (action === "confirm-draw") {
    state.modal = null;
    try {
      const result = await apiRequest(`/api/matches/${state.gameId}/draw`, { method: "POST", body: { action: "offer" } });
      applyMatchSnapshot(result.match);
      toast(t("toast.drawOfferSent", "Draw offer sent"));
    } catch (error) { toast(error.message); render(); }
    return;
  }
  if (action === "accept-draw" || action === "decline-draw") {
    state.modal = null;
    try {
      const result = await apiRequest(`/api/matches/${state.gameId}/draw`, { method: "POST", body: { action: action === "accept-draw" ? "accept" : "decline" } });
      applyMatchSnapshot(result.match);
      if (action === "decline-draw") toast(t("toast.drawOfferDeclined", "Draw offer declined"));
    } catch (error) { toast(error.message); render(); }
    return;
  }
  if (action === "confirm-report") {
    const reason = document.querySelector("#report-reason")?.value || "Other safety concern";
    const categories = {
      "Harassment or abusive chat": "harassment",
      "Offensive username": "username",
      "Suspected cheating": "cheating",
      "Other safety concern": "other"
    };
    state.modal = null;
    try {
      await apiRequest("/api/reports", { method: "POST", body: { gameId: state.gameId, category: categories[reason] || "other" } });
      render();
      toast(t("toast.reportSaved", "Report saved for the moderation team"));
    } catch (error) { render(); toast(error.message); }
    return;
  }
  if (action === "toggle-mic") { await toggleMicrophone(); return; }
  if (action === "toggle-camera") { await toggleCamera(); return; }
  if (action === "toggle-deafen") { toggleDeafen(); return; }
  if (action === "open-call-menu") { state.modal = "call-menu"; render(); return; }
  if (action === "leave-call") { state.modal = null; cleanupCall({ notify: true, endedByUser: true }); return; }
  if (action === "rejoin-call") {
    state.call.endedByUser = false;
    state.call.error = "";
    await initializeCall(callRuntime.rtcConfig);
    return;
  }
  if (action === "resume-call-media") { await resumeCallMedia(); return; }
  if (action === "rematch") {
    if (!state.gameId || state.game?.status === "active") return;
    state.rematchRequest = {
      id: "",
      direction: "outgoing",
      status: "sending",
      player: opponent(),
      settings: {
        minutes: Number(state.setup.minutes === "custom" ? state.setup.custom : state.setup.minutes) || 5,
        mode: state.setup.mode,
        rated: state.setup.rated !== false,
        color: "swap"
      }
    };
    render();
    if (!sendRealtime({ type: "rematch-request" })) {
      state.rematchRequest = null;
      render();
      toast(t("toast.rematchSendError", "The rematch request could not be sent. Reconnect and try again."));
    }
    return;
  }
  if (action === "open-rematch-request") {
    if (!state.rematchRequest) return;
    state.modal = "rematch-request";
    render();
    return;
  }
  if (action === "rematch-response") {
    const request = state.rematchRequest;
    const response = actionEl.dataset.response;
    if (!request?.id || !["accept", "decline"].includes(response)) return;
    if (!sendRealtime({ type: "rematch-response", requestId: request.id, action: response })) {
      toast(t("toast.rematchResponseError", "The rematch response could not be sent. Reconnect and try again."));
      return;
    }
    state.modal = null;
    render();
    return;
  }
  if (action === "cancel-rematch") {
    const request = state.rematchRequest;
    if (!request?.id) return;
    if (!sendRealtime({ type: "rematch-cancel", requestId: request.id })) {
      toast(t("toast.rematchCancelError", "The rematch request could not be cancelled. Reconnect and try again."));
    }
    return;
  }
  if (action === "open-review") { state.resultVisible = false; state.reviewTrial = null; state.reviewMode = "played"; state.reviewIndex = state.game.history.length; setView("review"); }
  if (action === "review-game") { await openSavedGame(actionEl.dataset.gameId); return; }
  if (action === "review-start") updateReviewIndex(0);
  if (action === "review-prev") updateReviewIndex(state.reviewIndex - 1);
  if (action === "review-next") updateReviewIndex(state.reviewIndex + 1);
  if (action === "review-end") updateReviewIndex(state.game.history.length);
  if (action === "review-flip") { state.boardOrientation = state.boardOrientation === "w" ? "b" : "w"; render(); }
  if (action === "review-show-played") { state.reviewMode = "played"; clearBoardDrawings({ refresh: false }); render(); }
  if (action === "review-show-best") { state.reviewMode = "best"; clearBoardDrawings({ refresh: false }); render(); }
  if (action === "retry-analysis") startReviewAnalysis(true);
  if (action === "try-again") { clearBoardDrawings({ refresh: false }); createReviewTrial(state.reviewIndex - 1); render(); }
  if (action === "show-review-answer") playReviewSuggestion();
  if (action === "exit-review-trial") { state.reviewTrial = null; clearBoardDrawings({ refresh: false }); render(); }
  if (action === "reset-review-trial") { clearBoardDrawings({ refresh: false }); createReviewTrial(state.reviewTrial.targetIndex); render(); }
  if (action === "challenge-friend") { state.modal = "challenge"; state.modalData = { friendId: actionEl.dataset.friendId }; render(); return; }
  if (action === "open-friend-chat") { await openFriendChat(actionEl.dataset.friendId); return; }
  if (action === "open-conversation") { await loadConversation(actionEl.dataset.conversationId); return; }
  if (action === "close-conversation") { state.activeConversation = null; state.directMessages = []; state.directChatStatus = "idle"; render(); return; }
  if (action === "report-direct-message") {
    state.modal = "report-direct-message";
    state.modalData = { messageId: actionEl.dataset.messageId };
    render();
    return;
  }
  if (action === "admin-ban" || action === "admin-warn" || action === "admin-unban") {
    if (!actionEl.dataset.userId) { toast(t("toast.accountNotSelected", "This account could not be selected.")); return; }
    state.modal = action.replace("admin-", "admin-");
    const adminRecord = state.admin.users.find(user => user.id === actionEl.dataset.userId);
    const profileRecord = state.publicProfile?.moderationTargetId === actionEl.dataset.userId ? state.publicProfile : null;
    state.modalData = {
      userId: actionEl.dataset.userId,
      name: actionEl.dataset.name || adminRecord?.username || profileRecord?.username || "this player",
      avatar: adminRecord?.avatar || profileRecord?.avatar || null,
      accountStatus: adminRecord?.accountStatus || profileRecord?.moderation?.accountStatus || "active",
      warningsCount: adminRecord?.warningsCount ?? profileRecord?.moderation?.warningsCount ?? 0,
      banCount: adminRecord?.banCount ?? profileRecord?.moderation?.banCount ?? 0,
      relatedReportId: actionEl.dataset.reportId || null
    };
    render();
    return;
  }
  if (action === "admin-report-resolution") {
    try {
      await apiRequest(`/api/admin/reports/${actionEl.dataset.reportId}/${actionEl.dataset.resolution}`, { method: "POST", body: {} });
      await refreshAdmin();
      toast(actionEl.dataset.resolution === "dismiss" ? t("toast.reportDismissed", "Report dismissed") : t("toast.reportResolved", "Report resolved"));
    } catch (error) { toast(error.message); }
    return;
  }
  if (action === "profile-back") {
    if (window.history.length > 1) window.history.back();
    else { window.history.replaceState({ view: state.user.id ? "home" : "welcome" }, "", "/"); setView(state.user.id ? "home" : "welcome"); }
    return;
  }
  if (action === "copy-profile-link") {
    const url = `${publicOrigin}/u/${encodeURIComponent(actionEl.dataset.username || state.publicProfile?.username || "")}`;
    await navigator.clipboard?.writeText(url).catch(() => {});
    toast(t("toast.profileLinkCopied", "Profile link copied"));
    return;
  }
  if (action === "profile-add-friend") {
    try {
      applySocial(await apiRequest("/api/friends", { method: "POST", body: { username: actionEl.dataset.username } }));
      await refreshCurrentPublicProfile();
      toast(t("toast.friendRequestSent", "Friend request sent"));
    } catch (error) { toast(error.message); }
    return;
  }
  if (action === "view-profile-search") {
    const lookup = validateUsernameLookup(document.querySelector('#find-friend-form input[name="username"]')?.value || "");
    if (lookup.code === "USERNAME_REQUIRED") { toast("Enter a username."); return; }
    if (!lookup.valid) { toast("That username format is not valid."); return; }
    await loadPublicProfile(lookup.canonical);
    return;
  }
  if (action === "profile-block") {
    state.modal = "block-user";
    state.modalData = { username: actionEl.dataset.username, name: actionEl.dataset.username || "this user" };
    render();
    return;
  }
  if (action === "friend-request") {
    try {
      applySocial(await apiRequest(`/api/friend-requests/${actionEl.dataset.requestId}/${actionEl.dataset.response}`, { method: "POST", body: {} }));
      if (state.view === "publicProfile") await refreshCurrentPublicProfile(); else render();
      toast(actionEl.dataset.response === "accept" ? t("toast.friendAccepted", "Friend request accepted") : actionEl.dataset.response === "decline" ? t("toast.friendDeclined", "Friend request declined") : t("toast.userBlocked", "User blocked"));
    } catch (error) { toast(error.message); }
    return;
  }
  if (action === "challenge-response") {
    actionEl.disabled = true;
    try {
      const result = await apiRequest(`/api/challenges/${actionEl.dataset.challengeId}/${actionEl.dataset.response}`, { method: "POST", body: {} });
      applySocial(result.social || result);
      state.modal = null;
      if (result.match) {
        await enterChallengeMatch(result.match, { announce: true });
      } else { render(); toast(t("challenge.declined", "Challenge declined")); }
    } catch (error) { toast(error.message); }
    finally { if (actionEl.isConnected) actionEl.disabled = false; }
    return;
  }
  if (action === "cancel-challenge") {
    try { applySocial(await apiRequest(`/api/challenges/${actionEl.dataset.challengeId}/cancel`, { method: "POST", body: {} })); render(); toast(t("toast.challengeCancelled", "Challenge cancelled.")); }
    catch (error) { toast(error.message); }
    return;
  }
  if (action === "mark-notifications-read") {
    try { applySocial(await apiRequest("/api/notifications/read", { method: "PATCH", body: {} })); render(); } catch (error) { toast(error.message); }
    return;
  }
  if (action === "notifications") {
    state.modal = "notifications";
    render();
    return;
  }
  if (action === "copy-link") {
    const value = "https://boardcall.app/join/BC-84K2";
    navigator.clipboard?.writeText(value).catch(() => {});
    toast(t("toast.privateInviteCopied", "Private invite link copied"));
  }
  if (action === "remove-friend") {
    state.modal = "remove-friend";
    state.modalData = { friendId: actionEl.dataset.friendId, name: actionEl.dataset.name || "that player" };
    render();
    return;
  }
  if (action === "confirm-remove-friend") {
    try {
      const name = state.modalData?.name || "Friend";
      applySocial(await apiRequest(`/api/friends/${state.modalData?.friendId}`, { method: "DELETE" }));
      state.modal = null; state.modalData = null; if (state.view === "publicProfile") await refreshCurrentPublicProfile(); else render(); toast(t("toast.removedFromFriends", "Removed from friends"));
    } catch (error) { toast(error.message); }
    return;
  }
  if (action === "block-user") {
    state.modal = "block-user";
    state.modalData = { userId: actionEl.dataset.userId, name: actionEl.dataset.name || "this user" };
    render();
    return;
  }
  if (action === "confirm-block-user") {
    try {
      const path = state.modalData?.userId
        ? `/api/users/${state.modalData.userId}/block`
        : `/api/users/by-username/${encodeURIComponent(state.modalData?.username || "")}/block`;
      applySocial(await apiRequest(path, { method: "POST", body: {} }));
      state.modal = null; state.modalData = null; if (state.view === "publicProfile") await refreshCurrentPublicProfile(); else render(); toast(t("toast.userBlocked", "User blocked"));
    }
    catch (error) { toast(error.message); }
    return;
  }
  if (action === "unblock-user") {
    try { applySocial(await apiRequest(`/api/blocked-users/${actionEl.dataset.userId}`, { method: "DELETE" })); if (state.view === "publicProfile") await refreshCurrentPublicProfile(); else render(); toast(t("toast.userUnblocked", "User unblocked")); }
    catch (error) { toast(error.message); }
    return;
  }
  if (action === "edit-profile") { state.modal = "profile"; render(); }
  if (action === "save-profile") {
    const name = (document.querySelector("#profile-name")?.value || "").trim().toLowerCase();
    if (!validateUsername(name, state.user.role).valid) { toast(t("toast.enterValidUsernameRespectful", "Please enter a valid, respectful username")); return; }
    try {
      const result = await apiRequest("/api/profile/username", { method: "PUT", body: { username: name } });
      applyUser(result.user);
      state.modal = null;
      render();
      toast(t("toast.profileUpdated", "Profile updated"));
    } catch (error) { toast(error.message); }
    return;
  }
  if (action === "change-password") {
    state.passwordChangeStep = "current";
    state.passwordChangeProof = "";
    state.modal = "password";
    render();
    return;
  }
  if (action === "device-test") { await testAudioDevices(); return; }
  if (action === "change-email") toast(t("toast.secureEmailOpened", "Secure email update opened"));
  if (action === "logout") {
    if (state.matchmaking) { try { await apiRequest("/api/matchmaking", { method: "DELETE" }); } catch {} }
    try { await apiRequest("/api/auth/logout", { method: "POST", body: {} }); } catch {}
    clearSessionToken();
    clearSavedBotGame();
    clearSavedMatchId();
    clearSavedRoute();
    stopMatchPolling();
    disconnectSocialRealtime();
    state.game = null;
    state.gameId = null;
    state.opponent = null;
    state.passwordResetProof = "";
    state.passwordChangeProof = "";
    const localBoardTheme = normalizeBoardTheme(document.documentElement.dataset.boardTheme || initialBoardTheme);
    const localLanguage = normalizeLocale(document.documentElement.lang || initialLanguage);
    state.user = { id: null, username: "Player", email: "", avatar: null, countryCode: null, gender: null, rating: STARTING_RATING, wins: 0, losses: 0, role: "user", accountStatus: "active", suspension: null, createdAt: null, preferences: { premove: true, theme: initialThemeMode, boardTheme: localBoardTheme, language: localLanguage, pieceAnimation: "fast" } };
    applyThemePreference(initialThemeMode);
    applyLanguagePreference(localLanguage);
    applyBoardThemePreference(localBoardTheme);
    applyPieceAnimationPreference("fast");
    applyFriends({ friends: [], onlineCount: 0 });
    applyConversations({ conversations: [], unreadCount: 0 });
    state.activeConversation = null;
    state.directMessages = [];
    applyGameHistory({ games: [], stats: { wins: 0, losses: 0 } });
    state.view = "welcome";
    render();
    toast(t("toast.loggedOut", "Logged out securely"));
  }
});

app.addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.target;
  const data = new FormData(form);
  if (form.id === "practice-setup-form") {
    state.practice.setup = {
      ...state.practice.setup, time: "none", custom: null,
      color: ["w","b"].includes(String(data.get("practiceColor"))) ? String(data.get("practiceColor")) : "random",
      showLegal: data.get("showLegal") === "on", allowUndo: data.get("allowUndo") === "on", coachHints: data.get("coachHints") === "on"
    };
    startPracticeGame();
    return;
  }
  if (form.id === "challenge-form") {
    const selected = String(data.get("minutes") || "5");
    const minutes = selected === "custom" ? Number(data.get("customMinutes")) : Number(selected);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 60) { toast(t("toast.invalidTimeControl", "Choose a time control between 1 and 60 minutes.")); return; }
    try {
      await createFriendChallenge(state.modalData?.friendId, {
        minutes,
        mode: data.get("mode"),
        rated: data.get("rated") === "true",
        color: data.get("color")
      });
    } catch (error) { toast(error.message); }
    return;
  }
  if (form.id === "direct-chat-form") {
    const conversationId = String(data.get("conversationId") || "");
    const message = String(data.get("message") || "").trim();
    if (!conversationId || !message) return;
    const submit = form.querySelector("button[type=submit]");
    if (submit) submit.disabled = true;
    try {
      await apiRequest(`/api/conversations/${conversationId}/messages`, { method: "POST", body: { text: message } });
      form.reset();
      await refreshConversations({ rerender: false });
      await loadConversation(conversationId, { markRead: false });
    } catch (error) { toast(error.message); }
    finally { if (submit) submit.disabled = false; }
    return;
  }
  if (form.id === "direct-message-report-form") {
    try {
      await apiRequest(`/api/direct-messages/${state.modalData?.messageId}/report`, { method: "POST", body: { details: String(data.get("details") || "") } });
      state.modal = null;
      state.modalData = null;
      render();
      toast(t("toast.messageReported", "Message reported to BoardCalls moderation."));
    } catch (error) { toast(error.message); }
    return;
  }
  if (form.id === "admin-ban-form") {
    if (data.get("confirmed") !== "on") { toast(t("toast.confirmModerationFirst", "Confirm the moderation action first.")); return; }
    try {
      await apiRequest(`/api/admin/users/${state.modalData?.userId}/ban`, { method: "POST", body: {
        duration: String(data.get("duration") || "24h"), reason: String(data.get("reason") || ""), relatedReportId: state.modalData?.relatedReportId || null
      } });
      state.modal = null;
      state.modalData = null;
      if (state.view === "publicProfile") await refreshCurrentPublicProfile(); else await refreshAdmin();
      toast(t("toast.accountSuspended", "Account suspended."));
    } catch (error) { toast(error.message); }
    return;
  }
  if (form.id === "admin-warn-form" || form.id === "admin-unban-form") {
    const action = form.id === "admin-warn-form" ? "warn" : "unban";
    try {
      await apiRequest(`/api/admin/users/${state.modalData?.userId}/${action}`, { method: "POST", body: { reason: String(data.get("reason") || "") } });
      state.modal = null;
      state.modalData = null;
      if (state.view === "publicProfile") await refreshCurrentPublicProfile(); else await refreshAdmin();
      toast(action === "warn" ? t("toast.warningSent", "Warning sent") : t("toast.accountRestored", "Account restored"));
    } catch (error) { toast(error.message); }
    return;
  }
  if (form.id === "admin-search-form") {
    await refreshAdmin(String(data.get("query") || ""));
    return;
  }
  if (form.id === "signup-form") {
    const email = String(data.get("email") || "").trim();
    const password = String(data.get("password") || "");
    const gender = String(data.get("gender") || "");
    if (data.get("terms") !== "on") { state.authError = t("signup.agree", "You must agree to the Terms of Play and Privacy Policy to continue."); render(); return; }
    if (password.length < 8) { state.authError = t("signup.passwordHint", "Password must be at least 8 characters."); render(); return; }
    if (!["male", "female"].includes(gender)) { state.authError = t("auth.gender", "Choose Male or Female."); render(); return; }
    state.authBusy = true;
    state.authError = "";
    render();
    try {
      const result = await apiRequest("/api/auth/signup", { method: "POST", body: { email, password, gender, language: normalizeLocale(state.user.preferences?.language || initialLanguage) } });
      persistSessionToken(result.sessionToken || "");
      applyUser(result.user);
      state.usernameDraft = "";
      state.view = "username";
    } catch (error) {
      state.authError = error.message;
    } finally {
      state.authBusy = false;
      render();
    }
    return;
  }
  if (form.id === "login-form") {
    state.authBusy = true;
    state.authError = "";
    const email = String(data.get("email") || "").trim();
    const password = String(data.get("password") || "");
    const remember = data.get("remember") === "on";
    const signedOutLanguage = localLanguageExplicit ? normalizeLocale(state.user.preferences?.language || initialLanguage) : null;
    render();
    try {
      const result = await apiRequest("/api/auth/login", { method: "POST", body: { email, password, remember } });
      persistSessionToken(result.sessionToken || "");
      applyUser(result.user);
      if (signedOutLanguage && signedOutLanguage !== state.user.preferences.language) {
        try {
          const preferenceResult = await apiRequest("/api/account/preferences", { method: "PATCH", body: { language: signedOutLanguage } });
          applyUser(preferenceResult.user);
        } catch {
          applyLanguagePreference(state.user.preferences.language);
        }
      }
      if (state.user.accountStatus === "active" && result.user.username) await refreshAccountData({ rerender: false });
      if (state.user.accountStatus === "active" && result.user.username) connectSocialRealtime();
      state.view = state.user.accountStatus === "active" ? (result.user.username ? "home" : "username") : "suspended";
      if (state.user.accountStatus === "active") toast(t("toast.welcomeBack", "Welcome back to BoardCalls"));
    } catch (error) {
      state.authError = error.message;
    } finally {
      state.authBusy = false;
      render();
    }
    return;
  }
  if (form.id === "forgot-form") {
    state.passwordResetEmail = String(data.get("email") || "").trim();
    state.authBusy = true;
    state.authError = "";
    render();
    try {
      const result = await apiRequest("/api/auth/password-reset/request", { method: "POST", body: { email: state.passwordResetEmail } });
      state.passwordResetStep = "code";
      state.passwordResetProof = "";
      startRecoveryCooldown("passwordResetCooldownUntil", result.retryAfter);
      state.view = "reset";
      state.authInfo = result.message;
    } catch (error) { state.authError = error.message; }
    finally { state.authBusy = false; render(); }
    return;
  }
  if (form.id === "reset-code-form") {
    const code = String(data.get("code") || "").trim();
    if (!/^\d{4}$/.test(code)) { state.authError = t("toast.enterCodeFromEmail", "Enter the code from your email"); render(); return; }
    state.authBusy = true;
    state.authError = "";
    state.authInfo = "";
    render();
    try {
      const result = await apiRequest("/api/auth/password-reset/verify", { method: "POST", body: { email: state.passwordResetEmail, code } });
      state.passwordResetProof = result.proof;
      state.passwordResetStep = "password";
    } catch (error) { state.authError = error.message; }
    finally { state.authBusy = false; render(); }
    return;
  }
  if (form.id === "reset-password-form") {
    const password = String(data.get("password") || "");
    if (password.length < 8) { state.authError = t("toast.passwordAtLeast8", "Password must be at least 8 characters"); render(); return; }
    state.authBusy = true;
    state.authError = "";
    render();
    try {
      await apiRequest("/api/auth/password-reset/complete", { method: "POST", body: { email: state.passwordResetEmail, proof: state.passwordResetProof, password } });
      state.passwordResetProof = "";
      state.passwordResetStep = "success";
    } catch (error) { state.authError = error.message; }
    finally { state.authBusy = false; render(); }
    return;
  }
  if (form.id === "username-form") {
    const name = String(data.get("username") || "").trim().toLowerCase();
    if (!validateUsername(name, state.user.role).valid) { toast(t("toast.fixUsername", "Please fix the username before continuing")); return; }
    try {
      const result = await apiRequest("/api/profile/username", { method: "PUT", body: { username: name } });
      applyUser(result.user);
      await refreshAccountData({ rerender: false });
      connectSocialRealtime();
      setView("home");
      toast(t("toast.welcomeUser", "Welcome, {name}!", { name }));
    } catch (error) { toast(error.message); }
    return;
  }
  if (form.id === "password-change-current-form") {
    try {
      const result = await apiRequest("/api/account/password/request", { method: "POST", body: { currentPassword: String(data.get("currentPassword") || "") } });
      state.passwordChangeStep = "code";
      startRecoveryCooldown("passwordChangeCooldownUntil", result.retryAfter);
      render();
    } catch (error) { toast(error.message); }
    return;
  }
  if (form.id === "password-change-code-form") {
    const code = String(data.get("code") || "").trim();
    if (!/^\d{4}$/.test(code)) { toast(t("toast.enterFourDigitCode", "Enter the 4-digit code from your email.")); return; }
    try {
      const result = await apiRequest("/api/account/password/verify", { method: "POST", body: { code } });
      state.passwordChangeProof = result.proof;
      state.passwordChangeStep = "password";
      render();
    } catch (error) { toast(error.message); }
    return;
  }
  if (form.id === "password-change-password-form") {
    const password = String(data.get("password") || "");
    if (password.length < 8) { toast(t("toast.passwordAtLeast8", "Password must be at least 8 characters")); return; }
    try {
      await apiRequest("/api/account/password/complete", { method: "POST", body: { proof: state.passwordChangeProof, password } });
      state.passwordChangeProof = "";
      state.passwordChangeStep = "success";
      render();
      toast(t("toast.passwordUpdated2", "Password updated"));
    } catch (error) { toast(error.message); }
    return;
  }
  if (form.id === "chat-form") {
    const message = String(data.get("message") || "").trim();
    if (!message) return;
    const abusive = BLOCKED_USERNAME_FRAGMENTS.some(word => message.toLowerCase().includes(word));
    if (abusive) { toast(t("toast.chatRespectful", "Please keep chat respectful")); return; }
    try {
      const result = await apiRequest(`/api/matches/${state.gameId}/messages`, { method: "POST", body: { text: message } });
      applyMatchSnapshot(result.match);
    } catch (error) { toast(error.message); }
    return;
  }
  if (form.id === "find-friend-form") {
    const lookup = validateUsernameLookup(data.get("username"));
    if (lookup.code === "USERNAME_REQUIRED") { toast("Enter a username."); return; }
    if (!lookup.valid) { toast("That username format is not valid."); return; }
    if (friendRequestSubmitting) return;
    const username = lookup.canonical;
    const submitButton = form.querySelector('button[type="submit"]');
    friendRequestSubmitting = true;
    if (submitButton) {
      submitButton.disabled = true;
      submitButton.setAttribute("aria-busy", "true");
      submitButton.textContent = "Adding…";
    }
    try {
      const social = await apiRequest("/api/friends", { method: "POST", body: { username } });
      applySocial(social);
      const targetName = social.outgoingRequests?.find(request => request.player?.username?.toLowerCase() === username)?.player?.username || lookup.display;
      form.reset();
      render();
      toast(`Friend request sent to ${targetName}.`);
    } catch (error) {
      toast(error.message);
      if (submitButton) {
        submitButton.disabled = false;
        submitButton.removeAttribute("aria-busy");
        submitButton.innerHTML = `${icon("plus",14)} ${t("friends.add", "Add friend")}`;
      }
    } finally {
      friendRequestSubmitting = false;
    }
    return;
  }
});

app.addEventListener("input", event => {
  if (event.target.id === "username") {
    state.usernameDraft = event.target.value;
    const rules = validateUsername(state.usernameDraft);
    const preview = document.querySelector(".username-preview strong");
    const previewAvatar = document.querySelector(".username-preview .avatar");
    if (preview) preview.textContent = state.usernameDraft || "Your username";
    if (previewAvatar) previewAvatar.textContent = initials(state.usernameDraft || "New player");
    const button = document.querySelector("#username-form button[type=submit]");
    if (button) button.disabled = !rules.valid;
    const entries = [rules.letters,rules.notNumbers,rules.adjacency,rules.allowed,rules.length,rules.respectful];
    document.querySelectorAll(".rule").forEach((node,index) => {
      node.classList.toggle("ok", Boolean(state.usernameDraft) && entries[index]);
      node.classList.toggle("bad", Boolean(state.usernameDraft) && !entries[index]);
    });
  }
  if (event.target.id === "friend-search") {
    const term = event.target.value.toLowerCase();
    document.querySelectorAll("[data-friend-name]").forEach(row => row.hidden = !row.dataset.friendName.includes(term));
  }
  if (event.target.id === "review-slider") updateReviewIndex(event.target.value);
});

async function prepareAvatar(file) {
  if (!file || !["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error(t("toast.uploadValidImage", "Please upload a valid image"));
  if (file.size > 5 * 1024 * 1024) throw new Error(t("toast.imageTooLarge", "Image too large"));
  let image;
  let objectURL;
  if (globalThis.createImageBitmap) {
    image = await createImageBitmap(file);
  } else {
    objectURL = URL.createObjectURL(file);
    image = await new Promise((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error(t("toast.imageCantOpen", "Cannot open image")));
      element.src = objectURL;
    });
  }
  const width = image.width || image.naturalWidth;
  const height = image.height || image.naturalHeight;
  const size = Math.min(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext("2d", { alpha: false });
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, 256, 256);
  context.drawImage(image, (width - size) / 2, (height - size) / 2, size, size, 0, 0, 256, 256);
  image.close?.();
  if (objectURL) URL.revokeObjectURL(objectURL);
  return canvas.toDataURL("image/webp", .84);
}

app.addEventListener("change", async event => {
  if (event.target.id === "gender-setting") {
    const previous = state.user.gender;
    try {
      const result = await apiRequest("/api/account/gender", { method: "PATCH", body: { gender: event.target.value } });
      applyUser(result.user);
      render();
      toast("Gender updated privately");
    } catch (error) {
      state.user.gender = previous;
      event.target.value = previous || "male";
      toast(error.message);
    }
    return;
  }
  if (event.target.id === "country-setting") {
    const previous = state.user.countryCode;
    const next = normalizedCountryCode(event.target.value);
    try {
      const result = await apiRequest("/api/account/country", { method: "PATCH", body: { countryCode: next } });
      applyUser(result.user);
      render();
      toast(next ? `Country set to ${countryName(next)}` : "Country removed");
    } catch (error) {
      state.user.countryCode = previous;
      event.target.value = previous || "";
      toast(error.message);
    }
    return;
  }
  if (event.target.id === "theme-setting") {
    const previous = state.user.preferences?.theme === "light" ? "light" : "midnight";
    const next = event.target.value === "light" ? "light" : "midnight";
    state.user.preferences.theme = next;
    applyThemePreference(next);
    syncThemeToggleControls();
    try {
      const result = await apiRequest("/api/account/preferences", { method: "PATCH", body: { theme: next } });
      applyUser(result.user);
      render();
      toast(`${next[0].toUpperCase()}${next.slice(1)} theme selected`);
    } catch (error) {
      state.user.preferences.theme = previous;
      applyThemePreference(previous);
      syncThemeToggleControls();
      render();
      toast(error.message);
    }
    return;
  }
  if (["language-setting", "auth-language-setting"].includes(event.target.id)) {
    const previous = normalizeLocale(state.user.preferences?.language || initialLanguage);
    const next = normalizeLocale(event.target.value);
    state.user.preferences.language = next;
    if (event.target.id === "auth-language-setting") localLanguageExplicit = true;
    applyLanguagePreference(next);
    render();
    if (!state.user.id) {
      toast(languageOptions.find(option => option.code === next)?.name || "Language updated");
      return;
    }
    try {
      const result = await apiRequest("/api/account/preferences", { method: "PATCH", body: { language: next } });
      applyUser(result.user);
      render();
      toast(languageOptions.find(option => option.code === next)?.name || "Language updated");
    } catch (error) {
      state.user.preferences.language = previous;
      applyLanguagePreference(previous);
      render();
      toast(error.message);
    }
    return;
  }
  if (event.target.id === "piece-animation-setting") {
    const previous = state.user.preferences?.pieceAnimation || "fast";
    const next = PIECE_ANIMATIONS.has(event.target.value) ? event.target.value : "fast";
    state.user.preferences.pieceAnimation = next;
    applyPieceAnimationPreference(next);
    try {
      const result = await apiRequest("/api/account/preferences", { method: "PATCH", body: { pieceAnimation: next } });
      applyUser(result.user);
      render();
      toast(`${t(`animation.${next}`)} animation selected`);
    } catch (error) {
      state.user.preferences.pieceAnimation = previous;
      applyPieceAnimationPreference(previous);
      render();
      toast(error.message);
    }
    return;
  }
  if (event.target.id === "premove-setting") {
    try {
      const result = await apiRequest("/api/account/preferences", { method: "PATCH", body: { premove: event.target.checked } });
      applyUser(result.user);
      if (!event.target.checked) clearPremove();
      render();
      toast(event.target.checked ? "Premove is on" : "Premove is off");
    } catch (error) { event.target.checked = !event.target.checked; toast(error.message); }
    return;
  }
  if (event.target.id === "custom-time") {
    state.setup.custom = Math.max(1, Math.min(60, Number(event.target.value) || 5));
    render();
  }
  if (event.target.id === "move-sounds-setting") {
    updateSoundPreference(event.target.checked);
    toast(event.target.checked ? "Chess sounds on" : "Chess sounds off");
  }
  if (event.target.dataset.notifPref) {
    const key = event.target.dataset.notifPref;
    const previous = state.user.preferences?.[key];
    try {
      const result = await apiRequest("/api/account/preferences", { method: "PATCH", body: { [key]: event.target.checked } });
      applyUser(result.user);
      render();
    } catch (error) {
      event.target.checked = !event.target.checked;
      toast(error.message);
    }
    return;
  }
  if (event.target.id === "profile-avatar-file") {
    try {
      toast("Preparing profile picture…");
      const dataUrl = await prepareAvatar(event.target.files?.[0]);
      const result = await apiRequest("/api/profile/avatar", { method: "POST", body: { dataUrl } });
      applyUser(result.user);
      render();
      toast("Profile picture updated");
    } catch (error) { toast(error.message); }
  }
});

setInterval(() => {
  if (state.view !== "game" || !state.game || state.game.status !== "active" || state.matchmaking) return;
  const activeColor = state.game.turn;
  if (state.setup.type === "online" && state.gameId) {
    document.querySelectorAll("[data-clock-color]").forEach(clock => {
      clock.textContent = formatClock(visibleClock(clock.dataset.clockColor));
    });
    return;
  }
  if (state.setup.type === "practice" && state.practice.noTimer) return;
  state.game.clocks[activeColor] -= .25;
  if (state.game.clocks[activeColor] <= 0) {
    state.game.clocks[activeColor] = 0;
    timeoutGame(state.game, activeColor);
    render();
    checkGameComplete();
    return;
  }
  document.querySelectorAll(`[data-clock-color="${activeColor}"]`).forEach(clock => {
    clock.textContent = formatClock(state.game.clocks[activeColor]);
  });
}, 250);

document.addEventListener("pointerdown", () => { audioContext(); }, { once: true, passive: true });

window.addEventListener("resize", () => {
  if (!desktopBoardDrawingAvailable() && state.boardDrawings.length) {
    clearBoardDrawings();
  }
}, { passive: true });

window.addEventListener("pagehide", () => {
  clearBoardDrawings({ refresh: false });
  cleanupCall({ notify: true, rerender: false });
  disconnectRealtime({ reconnect: false });
  disconnectSocialRealtime();
  practiceRuntime.engine?.terminate();
  practiceRuntime.engine = null;
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || state.view !== "game" || state.game?.status !== "active") return;
  if (realtimeRuntime.socket?.readyState !== WebSocket.OPEN) connectRealtime(state.gameId);
  if (state.setup.mode === "call") void restoreCallAfterForeground();
});

window.addEventListener("pageshow", event => {
  if (event.persisted && state.setup.mode === "call") void restoreCallAfterForeground();
});

function updateNetworkStatus(connected) {
  const wasOnline = state.networkOnline;
  state.networkOnline = connected !== false;
  if (state.view === "loadError") {
    render();
    if (state.networkOnline && wasOnline === false) void initializeApp();
  } else if (state.offlineOnly && state.networkOnline && wasOnline === false) {
    toast(t("toast.backOnline", "Back online. Refreshing session…"));
    void initializeApp();
  } else if (!state.networkOnline && wasOnline !== false) {
    toast(t("toast.youreOffline", "You're offline"));
  }
}

window.addEventListener("online", () => updateNetworkStatus(true));
window.addEventListener("offline", () => updateNetworkStatus(false));
window.addEventListener("boardcall:native-network", event => updateNetworkStatus(event.detail?.connected));
window.addEventListener("boardcall:native-app-state", event => {
  if (!event.detail?.isActive || state.view !== "game" || state.game?.status !== "active") return;
  if (realtimeRuntime.socket?.readyState !== WebSocket.OPEN) connectRealtime(state.gameId);
  if (state.setup.mode === "call") void restoreCallAfterForeground();
});

function openNativePath(path) {
  const profilePath = typeof path === "string" && /^\/(u|profile)\/[a-zA-Z0-9_.]+\/?$/.test(path);
  const publicPath = ["/", "/practice", "/privacy-policy", "/terms-of-play"].includes(path);
  if (!profilePath && !publicPath) return;
  if (window.location.pathname === path) return;
  window.history.pushState({ native: true }, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

window.addEventListener("boardcall:native-deep-link", event => openNativePath(event.detail?.path));

window.BoardCallAndroid = Object.freeze({
  handleBack() {
    if (state.modal) {
      state.modal = null;
      state.modalData = null;
      render();
      return true;
    }
    if (state.resultVisible) {
      state.resultVisible = false;
      render();
      return true;
    }
    if (state.view === "game" && state.game?.status === "active") {
      state.modal = "resign";
      render();
      return true;
    }
    const rootView = state.user.id ? "home" : "welcome";
    if (window.location.pathname !== "/") {
      window.history.back();
      return true;
    }
    if (state.view !== rootView) {
      setView(rootView);
      return true;
    }
    return false;
  }
});

async function restoreMatchmakingState() {
  try {
    const matchStatus = await apiRequest("/api/matchmaking/status");
    if (matchStatus.status === "matched") {
      openMatchedGame(matchStatus.match);
      return;
    }
    if (matchStatus.status === "waiting") {
      state.setup = { ...state.setup, type: "online", minutes: matchStatus.minutes, mode: matchStatus.mode };
      state.view = "gameSetup";
      state.matchmaking = true;
      const token = Symbol("resumed-match");
      state.matchToken = token;
      render();
      state.matchPollTimer = setTimeout(() => pollMatchmaking(token), 500);
      return;
    }
    const savedMatchId = readSavedMatchId();
    if (savedMatchId) {
      try {
        const matchData = await apiRequest(`/api/matches/${encodeURIComponent(savedMatchId)}`);
        if (matchData?.id && matchData.game?.status === "active") {
          openMatchedGame(matchData);
          return;
        }
      } catch {}
      clearSavedMatchId();
    }
  } catch {}
}

const SAVED_ROUTE_KEY = "boardcall:saved-route";
const SAVED_BOT_GAME_KEY = "boardcall:saved-bot-game";
const SAVED_MATCH_ID_KEY = "boardcall:saved-match-id";

function saveOnlineMatchId() {
  if (state.setup.type !== "online" || !state.gameId) return;
  try { sessionStorage.setItem(SAVED_MATCH_ID_KEY, state.gameId); } catch {}
}

function readSavedMatchId() {
  try { return sessionStorage.getItem(SAVED_MATCH_ID_KEY) || ""; } catch { return ""; }
}

function clearSavedMatchId() {
  try { sessionStorage.removeItem(SAVED_MATCH_ID_KEY); } catch {}
}

function saveCurrentRoute() {
  if (!state.user?.id || state.view === "welcome" || state.view === "login" || state.view === "signup" || state.view === "loadError" || state.view === "suspended") return;
  try { sessionStorage.setItem(SAVED_ROUTE_KEY, state.view); } catch {}
}

function readSavedRoute() {
  try { return sessionStorage.getItem(SAVED_ROUTE_KEY) || ""; } catch { return ""; }
}

function clearSavedRoute() {
  try { sessionStorage.removeItem(SAVED_ROUTE_KEY); } catch {}
}

function saveBotGameState() {
  if (state.setup.type !== "practice" || !state.game || state.game.status !== "active") return;
  try {
    const data = {
      game: structuredClone(state.game),
      playerColor: state.playerColor,
      boardOrientation: state.boardOrientation,
      bot: state.practice.bot,
      setup: { ...state.practice.setup },
      gameId: state.gameId
    };
    localStorage.setItem(SAVED_BOT_GAME_KEY, JSON.stringify(data));
  } catch {}
}

function readSavedBotGame() {
  try {
    const raw = localStorage.getItem(SAVED_BOT_GAME_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data?.game || !data.bot || !data.gameId || !["w", "b"].includes(data.playerColor)) {
      localStorage.removeItem(SAVED_BOT_GAME_KEY);
      return null;
    }
    return data;
  } catch {
    localStorage.removeItem(SAVED_BOT_GAME_KEY);
    return null;
  }
}

function clearSavedBotGame() {
  try { localStorage.removeItem(SAVED_BOT_GAME_KEY); } catch {}
}

async function initializeApp() {
  const pendingNativePath = window.__BOARDCALL_PENDING_NATIVE_PATH__;
  if (pendingNativePath) {
    window.__BOARDCALL_PENDING_NATIVE_PATH__ = null;
    if (window.location.pathname !== pendingNativePath) window.history.replaceState({ native: true }, "", pendingNativePath);
  }
  const initialPublicView = publicRoutes[window.location.pathname];
  const initialAppView = appRoutes[window.location.pathname];
  const initialProfileUsername = profileUsernameFromPath();
  if (window.location.pathname === "/classes") window.history.replaceState({ view: "practice" }, "", "/practice");

  state.practiceHistory = readLocalPracticeGames();
  const hasSavedBot = !initialPublicView && !initialProfileUsername ? readSavedBotGame() : null;

  if (initialProfileUsername) {
    state.view = "publicProfile";
    render();
    window.dispatchEvent(new CustomEvent("boardcall:startup", { detail: { stage: "local-ready", durationMs: Date.now() - applicationStartedAt } }));
    const profileLoad = loadPublicProfile(initialProfileUsername, { navigate: false });
    await profileLoad;
    return;
  }
  if (initialPublicView) {
    state.view = initialPublicView;
    render();
    window.dispatchEvent(new CustomEvent("boardcall:startup", { detail: { stage: "local-ready", durationMs: Date.now() - applicationStartedAt } }));
  }

  let networkConnected = true;
  if (nativeConfig.isNative && window.__BOARDCALL_NATIVE_NETWORK_READY__) {
    const network = await Promise.race([
      window.__BOARDCALL_NATIVE_NETWORK_READY__,
      new Promise(resolve => setTimeout(() => resolve(null), 700))
    ]);
    networkConnected = network?.connected !== false;
    if (!networkConnected) {
      state.networkOnline = false;
      state.offlineOnly = true;
      state.practiceHistory = readLocalPracticeGames();
      if (!initialPublicView) {
        state.view = nativeConfig.isNative ? "practice" : "loadError";
        render();
        window.dispatchEvent(new CustomEvent("boardcall:startup", { detail: { stage: "offline-ready", durationMs: Date.now() - applicationStartedAt } }));
        console.info("BoardCalls Android started in offline Practice mode.");
      }
      return;
    }
  }

  let result;
  const sessionStartedAt = Date.now();
  try {
    result = await apiRequest("/api/auth/session", { timeoutMs: 10_000 });
    console.info("BoardCalls performance.", { event: "initial-session", durationMs: Date.now() - sessionStartedAt });
    window.dispatchEvent(new CustomEvent("boardcall:startup", { detail: { stage: "api-connected", durationMs: Date.now() - applicationStartedAt } }));
  } catch (error) {
    const durationMs = Date.now() - sessionStartedAt;
    console.warn("BoardCalls initialization failed.", { code: error?.code || "INITIAL_SESSION_FAILED", durationMs });
    window.dispatchEvent(new CustomEvent("boardcall:startup", { detail: { stage: "api-failed", code: error?.code || "INITIAL_SESSION_FAILED", durationMs: Date.now() - applicationStartedAt } }));
    if (!initialPublicView) {
      if (nativeConfig.isNative) {
        state.offlineOnly = true;
        state.networkOnline = false;
        state.practiceHistory = readLocalPracticeGames();
        state.view = "practice";
        render();
        return;
      }
      state.view = "loadError";
      render();
    }
    return;
  }
  state.offlineOnly = false;
  state.networkOnline = true;
  if (typeof result.config?.privacyContactEmail === "string" && result.config.privacyContactEmail) {
    state.privacyContactEmail = result.config.privacyContactEmail;
  }
  state.countries = Array.isArray(result.config?.countries) ? result.config.countries : [];
  if (result.config?.googleClientId) state.googleClientId = result.config.googleClientId;

  if (initialPublicView) return;

  if (result.authenticated && result.user) {
    applyUser(result.user);
    if (state.user.accountStatus !== "active") {
      state.view = "suspended";
      render();
      return;
    }
    if (!result.user.username) {
      state.view = "username";
      render();
      return;
    }
    const savedRoute = readSavedRoute();
    const restoredBot = hasSavedBot && state.user.id;
    if (restoredBot) {
      state.view = "game";
      state.setup = { ...state.setup, type: "practice", mode: "chat", minutes: 60 };
      state.game = hasSavedBot.game;
      state.playerColor = hasSavedBot.playerColor;
      state.boardOrientation = hasSavedBot.boardOrientation;
      state.practice.bot = hasSavedBot.bot;
      state.practice.setup = { ...state.practice.setup, ...hasSavedBot.setup };
      state.practice.noTimer = true;
      state.practice.thinking = false;
      state.practice.savedId = null;
      state.practice.localOnly = true;
      state.gameId = hasSavedBot.gameId || globalThis.crypto?.randomUUID?.() || `practice-${Date.now()}`;
      state.selected = null; state.legal = []; state.promotion = null; clearPremove(); clearBoardDrawings({ refresh: false });
      state.messages = [];
      state.gamePanel = "moves";
      state.resultVisible = false;
      state.modal = null;
      state.opponent = { username: hasSavedBot.bot.name, avatar: null, rating: Number(String(hasSavedBot.bot.elo).replace("+", "")) || 1200 };
      window.dispatchEvent(new CustomEvent("boardcall:startup", { detail: { stage: "local-ready", durationMs: Date.now() - applicationStartedAt } }));
      render();
      if (state.game?.status === "active" && state.game.turn !== state.playerColor) void playPracticeBotMove();
      connectSocialRealtime();
      void refreshAccountData().then(() => {
        console.info("BoardCalls performance.", { event: "optional-account-data", durationMs: Date.now() - applicationStartedAt });
      });
      console.info("BoardCalls performance.", { event: "bot-game-restored", durationMs: Date.now() - applicationStartedAt });
      return;
    }
    if (initialAppView && appRoutes[window.location.pathname]) {
      state.view = initialAppView;
    } else if (savedRoute && savedRoute !== "welcome" && savedRoute !== "login" && savedRoute !== "signup") {
      state.view = ["home", "gameSetup", "game", "review", "friends", "practice", "profile", "settings"].includes(savedRoute) ? savedRoute : "home";
    } else if (initialAppView) {
      state.view = initialAppView;
    } else {
      state.view = "home";
    }
    window.dispatchEvent(new CustomEvent("boardcall:startup", { detail: { stage: "local-ready", durationMs: Date.now() - applicationStartedAt } }));
    render();
    void refreshOnlineCount();
    console.info("BoardCalls performance.", { event: "first-render", durationMs: Date.now() - applicationStartedAt });
    connectSocialRealtime();
    void refreshAccountData().then(() => {
      console.info("BoardCalls performance.", { event: "optional-account-data", durationMs: Date.now() - applicationStartedAt });
    });
    if (state.view === "admin") void refreshAdmin();
    void restoreMatchmakingState();
  } else {
    state.view = initialAppView || "welcome";
    window.dispatchEvent(new CustomEvent("boardcall:startup", { detail: { stage: "local-ready", durationMs: Date.now() - applicationStartedAt } }));
    render();
    void refreshOnlineCount();
    console.info("BoardCalls performance.", { event: "first-render", durationMs: Date.now() - applicationStartedAt });
  }
}

function localPeerCreatesOffer() {
  return state.playerColor === "w";
}

function armCallConnectWatchdog(peer) {
  if (callRuntime.connectWatchdog) clearTimeout(callRuntime.connectWatchdog);
  callRuntime.connectWatchdog = setTimeout(() => {
    callRuntime.connectWatchdog = null;
    if (peer !== callRuntime.peer || callPeerIsConnected(peer) || state.call.endedByUser) return;
    recordCallDiagnostic("initial-connect-timeout");
    requestCallIceRestart(peer);
  }, 8_000);
}

async function enterChallengeMatch(matchId, { announce = false } = {}) {
  if (!matchId || state.gameId === matchId || state.challengeTransitionId === matchId) return;
  state.challengeTransitionId = matchId;
  try {
    const result = await apiRequest(`/api/matches/${encodeURIComponent(matchId)}`);
    state.modal = null;
    state.modalData = null;
    openMatchedGame(result.match, { announce });
  } catch (error) {
    state.challengeTransitionId = null;
    if (error.code !== "MATCH_NOT_FOUND") toast(error.message || t("challenge.joinError", "Could not enter the accepted challenge."));
  }
}

function decorateCountryFlags() {
  for (const container of document.querySelectorAll(".player-name-wrap")) {
    if (container.querySelector(".country-flag")) continue;
    const trigger = container.querySelector("[data-profile]");
    const named = trigger || container.querySelector(".player-name, strong");
    const textNode = [...container.childNodes].find(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
    const name = trigger?.dataset.profile || named?.textContent?.trim() || textNode?.textContent?.trim();
    const code = knownCountry(name);
    if (!code) continue;
    const template = document.createElement("template");
    template.innerHTML = countryFlag(code);
    const badge = template.content.firstElementChild;
    if (badge) container.insertBefore(badge, container.querySelector(".owner-badge"));
  }
}

async function refreshOnlineCount({ rerender = true } = {}) {
  try {
    const result = await apiRequest("/api/presence/count", { timeoutMs: 5_000 });
    state.onlinePlayers = Number.isInteger(result.count) && result.count >= 0 ? result.count : null;
  } catch {
    state.onlinePlayers = null;
  }
  if (rerender && state.view === "welcome") render();
}

applyLanguagePreference(initialLanguage, { persist: false });
applyBoardThemePreference(initialBoardTheme, { persist: false });
applyPieceAnimationPreference("fast");

onlineCountTimer = setInterval(() => void refreshOnlineCount(), 30_000);

window.addEventListener("popstate", async () => {
  const profileUsername = profileUsernameFromPath();
  if (profileUsername) {
    await loadPublicProfile(profileUsername, { navigate: false });
    return;
  }
  const publicView = publicRoutes[window.location.pathname];
  const appView = appRoutes[window.location.pathname];
  state.view = publicView || (state.user.id ? (state.user.accountStatus === "active" ? (state.user.username ? (appView || "home") : "username") : "suspended") : "welcome");
  state.modal = null;
  state.authError = "";
  state.authInfo = "";
  render();
});

void initializeApp();
