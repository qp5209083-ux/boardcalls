import {
  allLegalMoves,
  capturedPieces,
  cloneBoard,
  createGame,
  files,
  fromAlgebraic,
  isInCheck,
  legalMovesFor,
  pieceSymbols,
  playCoordinateMove,
  playMove,
  premoveMovesFor,
  resignGame,
  timeoutGame,
  toAlgebraic
} from "./chess-engine.js";

const app = document.querySelector("#app");
const toastRegion = document.querySelector("#toast-region");
const initialSoundEnabled = (() => {
  try { return localStorage.getItem("boardcall:sounds") !== "off"; } catch { return true; }
})();

const state = {
  view: "welcome",
  user: { id: null, username: "Player", email: "", avatar: null, rating: 1200, wins: 0, losses: 0 },
  setup: { type: "online", mode: "chat", minutes: 5, custom: 15 },
  game: null,
  playerColor: "w",
  boardOrientation: "w",
  selected: null,
  legal: [],
  promotion: null,
  premove: null,
  premoveSelection: null,
  premoveLegal: [],
  moveSubmitting: false,
  gameId: null,
  gamePanel: "moves",
  messages: [
    { mine: false, text: "Good luck â€” have fun!", time: "Now" }
  ],
  call: { mic: true, camera: false },
  reviewIndex: 0,
  reviewTrial: null,
  reviewAnalysis: null,
  reviewProgress: 0,
  reviewStatus: "idle",
  reviewWorker: null,
  reviewMode: "played",
  modal: null,
  resultVisible: false,
  matchmaking: false,
  matchmakingStep: 0,
  thinking: false,
  lessonLevel: "All lessons",
  settingsTab: "Account",
  favorites: new Set([2]),
  completed: new Set([1, 4]),
  usernameDraft: "",
  authEmail: "",
  authError: "",
  authInfo: "",
  authBusy: false,
  pendingSignup: null,
  passwordResetEmail: "",
  soundsEnabled: initialSoundEnabled,
  audioContext: null,
  endSoundForGame: null
};

const gameSync = "BroadcastChannel" in globalThis ? new BroadcastChannel("boardcall-live-games") : null;

function publishMove(record) {
  if (!record || !state.gameId) return;
  gameSync?.postMessage({
    type: "move",
    gameId: state.gameId,
    color: record.color,
    from: record.from,
    to: record.to,
    promotion: record.promotion || null
  });
}

gameSync?.addEventListener("message", event => {
  const payload = event.data;
  if (payload?.type !== "move" || payload.gameId !== state.gameId || !state.game || state.game.status !== "active") return;
  if (payload.color !== state.game.turn || payload.color === state.playerColor) return;
  const record = playMove(state.game, payload);
  if (!record) return;
  playMoveSound(record);
  state.promotion = null;
  state.selected = null;
  state.legal = [];
  render();
  checkGameComplete();
  void attemptPremove();
});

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
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  logOut: '<path d="M10 17l5-5-5-5M15 12H3"/><path d="M15 3h5a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1h-5"/>',
  edit: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  skipBack: '<path d="M19 20 9 12l10-8v16zM5 19V5"/>',
  skipForward: '<path d="m5 4 10 8-10 8zM19 5v14"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/>'
};

function icon(name, size = 20) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name] || iconPaths.star}</svg>`;
}

function brandMark() {
  return `<img class="brand-mark" src="/assets/boardcall-app-icon.svg" alt="" aria-hidden="true">`;
}

function brandLogo(light = false, large = false) {
  return `<span class="brand ${large ? "large" : ""}">${brandMark(light)}<span class="brand-name">Board<i>Call</i></span></span>`;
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

function avatar(name, extra = "", source = undefined) {
  const avatarSource = source === undefined && name === state.user.username ? state.user.avatar : source;
  const content = avatarSource
    ? `<img src="${escapeHTML(avatarSource)}" alt="" loading="lazy" decoding="async">`
    : `<span class="avatar-default" aria-hidden="true">â™œ</span><span class="sr-only">Default BoardCall avatar</span>`;
  return `<span class="avatar ${extra}" title="${escapeHTML(name)}">${content}</span>`;
}

function toast(message) {
  const el = document.createElement("div");
  el.className = "toast";
  el.innerHTML = `${icon("check", 17)}<span>${escapeHTML(message)}</span>`;
  toastRegion.appendChild(el);
  setTimeout(() => el.remove(), 2800);
}

async function apiRequest(path, { method = "GET", body } = {}) {
  const response = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  let payload = {};
  try { payload = await response.json(); } catch {}
  if (!response.ok) {
    const error = new Error(payload.error || "BoardCall could not complete that request.");
    error.code = payload.code;
    error.retryAfter = payload.retryAfter;
    throw error;
  }
  return payload;
}

function applyUser(user) {
  if (!user) return;
  state.user = {
    id: user.id,
    username: user.username || "Player",
    email: user.email || "",
    avatar: user.avatar || null,
    rating: Number(user.rating) || 1200,
    wins: Number(user.wins) || 0,
    losses: Number(user.losses) || 0
  };
}

function authFeedback() {
  if (state.authError) return `<div class="form-message error" role="alert">${escapeHTML(state.authError)}</div>`;
  if (state.authInfo) return `<div class="form-message success" role="status">${escapeHTML(state.authInfo)}</div>`;
  return "";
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
  state.view = view;
  state.modal = null;
  state.resultVisible = false;
  state.authError = "";
  state.authInfo = "";
  window.scrollTo({ top: 0, behavior: "smooth" });
  render();
}

function authVisual() {
  return `<section class="auth-visual">
    ${brandLogo(true, true)}
    <div class="hero-copy">
      <div class="eyebrow" style="color:#6be5b6">Chess, in good company</div>
      <h1>Play sharp.<br><span>Stay connected.</span></h1>
      <p>Competitive chess meets the way you like to communicateâ€”chat quietly, talk it out, or turn on the camera.</p>
      <div class="hero-pills"><span class="hero-pill">${icon("shield",15)} Fair play</span><span class="hero-pill">${icon("phone",15)} Call mode</span><span class="hero-pill">${icon("barChart",15)} Smart review</span></div>
    </div>
    ${miniBoard("hero-board")}
    <div class="auth-proof"><div class="proof-avatars"><span class="proof-avatar">M</span><span class="proof-avatar">R</span><span class="proof-avatar">J</span></div><span>Join 12,000+ players improving together</span></div>
  </section>`;
}

function welcomeView() {
  return `<main class="auth-page">${authVisual()}<section class="auth-side">
    <div class="auth-card">
      <div class="eyebrow">Welcome to BoardCall</div>
      <h2>Your move. Your way to connect.</h2>
      <p class="lead">Find a worthy opponent, choose how you want to communicate, and make every move count.</p>
      <div class="auth-actions">
        <button class="btn btn-primary wide" data-view="signup">Create free account ${icon("arrow",18)}</button>
        <button class="btn btn-light wide" data-view="login">I already have an account</button>
      </div>
      <div class="auth-separator">Why players choose us</div>
      <div class="stats-row">
        <div class="stat"><small>Games today</small><strong>8.4k</strong></div>
        <div class="stat"><small>Active players</small><strong>2.1k</strong></div>
        <div class="stat"><small>Avg. rating</small><strong>1,284</strong></div>
      </div>
      <p class="terms">By continuing, you agree to BoardCall's Terms and Privacy Policy.</p>
    </div>
  </section></main>`;
}

function signupView() {
  return `<main class="auth-page">${authVisual()}<section class="auth-side">
    <button class="btn btn-ghost btn-sm back-button" data-view="welcome">${icon("chevronLeft",16)} Back</button>
    <form class="auth-card stack" id="signup-form">
      ${authFeedback()}
      <div><div class="eyebrow">Start playing</div><h2>Create your account</h2><p class="lead">Just your emailâ€”no social loginßO9ÒÚ$z{-®éÜj×&W6–vâ"’²7FFRæÖöFÂÒ'&W6–vâ#²&VæFW"‚“²ĞĞ¢–b†7F–öâÓÓÒ&öffW"ÖG&r"’²7FFRæÖöFÂÒ&G&r#²&VæFW"‚“²ĞĞ¢–b†7F–öâÓÓÒ'&W÷'B"’²7FFRæÖöFÂÒ'&W÷'B#²&VæFW"‚“²ĞĞ¢–b†7F–öâÓÓÒ&6Æ÷6RÖÖöFÂ"’²7FFRæÖöFÂÒçVÆÃ²&VæFW"‚“²ĞĞ¢–b†7F–öâÓÓÒ&6öæf—&Ò×&W6–vâ"’°¢&W6–vävÖR‡7FFRævÖRÂ7FFRçÆ–W$6öÆ÷"“²7FFRæÖöFÂÒçVÆÃ²7FFRç&W7VÇEf—6–&ÆRÒG'VS²&VæFW"‚“²6†V6´vÖT6ö×ÆWFR‚“°¢Ğ¢–b†7F–öâÓÓÒ&6öæf—&ÒÖG&r"’°¢7FFRævÖRç7FGW2Ò&G&r#²7FFRævÖRçv–ææW"ÒçVÆÃ²7FFRæÖöFÂÒçVÆÃ²7FFRç&W7VÇEf—6–&ÆRÒG'VS²&VæFW"‚“²6†V6´vÖT6ö×ÆWFR‚“°¢ĞĞ¢–b†7F–öâÓÓÒ&6öæf—&Ò×&W÷'B"’²7FFRæÖöFÂÒçVÆÃ²&VæFW"‚“²Fö7B‚%&W÷'B6fVBf÷"F†RÖöFW&F–öâFVÒ"“²ĞĞ¢–b†7F–öâÓÓÒ'FövvÆRÖÖ–2"’²7FFRæ6ÆÂæÖ–2Ò7FFRæ6ÆÂæÖ–3²&VæFW"‚“²Fö7B‡7FFRæ6ÆÂæÖ–2ò$Ö–7&÷†öæRöâ"¢$Ö–7&÷†öæR×WFVB"“²ĞĞ¢–b†7F–öâÓÓÒ'FövvÆRÖ6ÖW&"’²7FFRæ6ÆÂæ6ÖW&Ò7FFRæ6ÆÂæ6ÖW&²&VæFW"‚“²Fö7B‡7FFRæ6ÆÂæ6ÖW&ò$6ÖW&öâ"¢$6ÖW&öfb"“²ĞĞ¢–b†7F–öâÓÓÒ'&VÖF6‚"’²7FFRç&W7VÇEf—6–&ÆRÒfÇ6S²ÆVæ6„vÖR‚“²ĞĞ¢–b†7F–öâÓÓÒ&÷Vâ×&Wf–Wr"’²7FFRç&W7VÇEf—6–&ÆRÒfÇ6S²7FFRç&Wf–WuG&–ÂÒçVÆÃ²7FFRç&Wf–WtÖöFRÒ'Æ–VB#²7FFRç&Wf–Wt–æFW‚Ò7FFRævÖRæ†—7F÷'’æÆVæwFƒ²6WEf–Wr‚'&Wf–Wr"“²ĞĞ¢–b†7F–öâÓÓÒ&FVÖò×&Wf–Wr"’²7FFRævÖRÒçVÆÃ²7FFRç&Wf–WuG&–ÂÒçVÆÃ²7FFRç&Wf–WtæÇ—6—2ÒçVÆÃ²7FFRç&Wf–Wu7FGW2Ò&–FÆR#²7FFRç&Wf–WtÖöFRÒ'Æ–VB#²Vç7W&TFVÖôvÖR‚“²7FFRç&Wf–Wt–æFW‚Ò7FFRævÖRæ†—7F÷'’æÆVæwFƒ²6WEf–Wr‚'&Wf–Wr"“²ĞĞ¢–b†7F–öâÓÓÒ'&Wf–Wr×7F'B"’WFFU&Wf–Wt–æFW‚ƒ“°Ğ¢–b†7F–öâÓÓÒ'&Wf–Wr×&Wb"’WFFU&Wf–Wt–æFW‚‡7FFRç&Wf–Wt–æFW‚Ò“°Ğ¢–b†7F–öâÓÓÒ'&Wf–WrÖæW‡B"’WFFU&Wf–Wt–æFW‚‡7FFRç&Wf–Wt–æFW‚²“°Ğ¢–b†7F–öâÓÓÒ'&Wf–WrÖVæB"’WFFU&Wf–Wt–æFW‚‡7FFRævÖRæ†—7F÷'’æÆVæwF‚“°Ğ¢–b†7F–öâÓÓÒ'&Wf–WrÖfÆ—"’²7FFRæ&ö&D÷&–VçFF–öâÒ7FFRæ&ö&D÷&–VçFF–öâÓÓÒ'r"ò&""¢'r#²&VæFW"‚“²ĞĞ¢–b†7F–öâÓÓÒ'&Wf–Wr×6†÷r×Æ–VB"’²7FFRç&Wf–WtÖöFRÒ'Æ–VB#²&VæFW"‚“²ĞĞ¢–b†7F–öâÓÓÒ'&Wf–Wr×6†÷rÖ&W7B"’²7FFRç&Wf–WtÖöFRÒ&&W7B#²&VæFW"‚“²ĞĞ¢–b†7F–öâÓÓÒ'&WG'’ÖæÇ—6—2"’7F'E&Wf–WtæÇ—6—2‡G'VR“°Ğ¢–b†7F–öâÓÓÒ'G'’Öv–â"’²7&VFU&Wf–WuG&–Â‡7FFRç&Wf–Wt–æFW‚Ò“²&VæFW"‚“²ĞĞ¢–b†7F–öâÓÓÒ'6†÷r×&Wf–WrÖç7vW""’Æ•&Wf–Wu7VvvW7F–öâ‚“°Ğ¢–b†7F–öâÓÓÒ&W†—B×&Wf–Wr×G&–Â"’²7FFRç&Wf–WuG&–ÂÒçVÆÃ²&VæFW"‚“²ĞĞ¢–b†7F–öâÓÓÒ'&W6WB×&Wf–Wr×G&–Â"’²7&VFU&Wf–WuG&–Â‡7FFRç&Wf–WuG&–ÂçF&vWD–æFW‚“²&VæFW"‚“²ĞĞ¢–b†7F–öâÓÓÒ&–çf—FR"’Fö7B†vÖR–çf—FR6VçBFòG¶7F–öäVÂæFF6WBææÖWÖ“°Ğ¢–b†7F–öâÓÓÒ&6÷’ÖÆ–æ²"’°Ğ¢6öç7BfÇVRÒ&‡GG3¢òö&ö&F6ÆÂæö¦ö–âô$2ÓƒD³"#°Ğ¢æf–vF÷"æ6Æ—&ö&Còçw&—FUFW‡B‡fÇVR’æ6F6‚‚‚’Óâ·Ò“°Ğ¢Fö7B‚%&—fFR–çf—FRÆ–æ²6÷–VB"“°Ğ¢ĞĞ¢–b†7F–öâÓÓÒ&FBÖg&–VæB"’²7F–öäVÂæF—6&ÆVBÒG'VS²7F–öäVÂçFW‡D6öçFVçBÒ%&WVW7B6VçB#²Fö7B†g&–VæB&WVW7B6VçBFòG¶7F–öäVÂæFF6WBææÖWÖ“²ĞĞ¢–b†7F–öâÓÓÒ&g&–VæBÖÖVçR"’Fö7B‚$g&–VæB÷F–öç3¢–çf—FRÂf–Wr&öf–ÆRÂ÷"&VÖ÷fRg&–VæB"“°Ğ¢–b†7F–öâÓÓÒ&ff÷&—FRÖÆW76öâ"’°Ğ¢6öç7B–BÒçVÖ&W"†7F–öäVÂæFF6WBæ–B“°Ğ¢7FFRæff÷&—FW2æ†2†–B’ò7FFRæff÷&—FW2æFVÆWFR†–B’¢7FFRæff÷&—FW2æFB†–B“°Ğ¢&VæFW"‚“²Fö7B‡7FFRæff÷&—FW2æ†2†–B’ò$ÆW76öâ6fVB"¢$ÆW76öâ&VÖ÷fVBg&öÒ6fVB—FV×2"“°Ğ¢ĞĞ¢–b†7F–öâÓÓÒ'7F'BÖÆW76öâ"’²7FFRæ6ö×ÆWFVBæFB„çVÖ&W"†7F–öäVÂæFF6WBæ–B’“²&VæFW"‚“²Fö7B‚$ÆW76öâ÷VæVB(	B&öw&W72v–ÆÂ&R6fVB"“²ĞĞ¢–b†7F–öâÓÓÒ&VF—B×&öf–ÆR"’²7FFRæÖöFÂÒ'&öf–ÆR#²&VæFW"‚“²ĞĞ¢–b†7F–öâÓÓÒ'6fR×&öf–ÆR"’°¢6öç7BæÖRÒFö7VÖVçBçVW'•6VÆV7F÷"‚"7&öf–ÆRÖæÖR"“òçfÇVRÇÂ"#°¢–b‚fÆ–FFUW6W&æÖR†æÖR’çfÆ–B’²Fö7B‚%ÆV6RVçFW"fÆ–BÂ&W7V7FgVÂW6W&æÖR"“²&WGW&ã²Ğ¢G'’°¢6öç7B&W7VÇBÒv—B•&WVW7B‚"ö’÷&öf–ÆR÷W6W&æÖR"Â²ÖWF†öC¢%UB"Â&öG“¢²W6W&æÖS¢æÖRÒÒ“°¢Ç•W6W"‡&W7VÇBçW6W"“°¢7FFRæÖöFÂÒçVÆÃ°¢&VæFW"‚“°¢Fö7B‚%&öf–ÆRWFFVB"“°¢Ò6F6‚†W'&÷"’²Fö7B†W'&÷"æÖW76vR“²Ğ¢&WGW&ã°¢Ğ¢–b†7F–öâÓÓÒ&6†ævR×77v÷&B"’°¢G'’°¢v—B•&WVW7B‚"ö’ö66÷VçB÷77v÷&B÷&WVW7B"Â²ÖWF†öC¢%õ5B"Â&öG“¢·ÒÒ“°¢7FFRæÖöFÂÒ'77v÷&B#°¢&VæFW"‚“°¢Ò6F6‚†W'&÷"’²Fö7B†W'&÷"æÖW76vR“²Ğ¢&WGW&ã°¢Ğ¢–b…²&6†ævRÖVÖ–Â"Â&FWf–6R×FW7B"Â&æ÷F–f–6F–öç2%Òæ–æ6ÇVFW2†7F–öâ’’Fö7B‡°¢&6†ævRÖVÖ–Â#¢%6V7W&RVÖ–ÂWFFR÷VæVB"Â&FWf–6R×FW7B#¢$Ö–7&÷†öæRæB7V¶W"FW7B7F'FVB"Âæ÷F–f–6F–öç3¢%–÷Rw&RÆÂ6Vv‡BW ¢Õ¶7F–öåÒ“°¢–b†7F–öâÓÓÒ&Æöv÷WB"’°¢G'’²v—B•&WVW7B‚"ö’öWF‚öÆöv÷WB"Â²ÖWF†öC¢%õ5B"Â&öG“¢·ÒÒ“²Ò6F6‚·Ğ¢7FFRævÖRÒçVÆÃ°¢7FFRçW6W"Ò²–C¢çVÆÂÂW6W&æÖS¢%Æ–W""ÂVÖ–Ã¢""ÂfF#¢çVÆÂÂ&F–æs¢#Âv–ç3¢ÂÆ÷76W3¢Ó°¢7FFRçf–WrÒ'vVÆ6öÖR#°¢&VæFW"‚“°¢Fö7B‚$ÆövvVB÷WB6V7W&VÇ’"“°¢Ğ§Ò“° ¦æFDWfVçDÆ—7FVæW"‚'7V&Ö—B"Â7–æ2WfVçBÓâ°¢WfVçBç&WfVçDFVfVÇB‚“°Ğ¢6öç7Bf÷&ÒÒWfVçBçF&vWC°¢6öç7BFFÒæWrf÷&ÔFF†f÷&Ò“°¢–b†f÷&Òæ–BÓÓÒ'6–vçWÖf÷&Ò"’°¢6öç7BVÖ–ÂÒ7G&–ær†FFævWB‚&VÖ–Â"’ÇÂ""’çG&–Ò‚“°¢6öç7B77v÷&BÒ7G&–ær†FFævWB‚'77v÷&B"’ÇÂ""“°¢–b‡77v÷&BæÆVæwF‚Â‚’²7FFRæWF„W'&÷"Ò%77v÷&B×W7B&RBÆV7B‚6†&7FW'2â#²&VæFW"‚“²&WGW&ã²Ğ¢7FFRæWF„'W7’ÒG'VS°¢7FFRæWF„W'&÷"Ò"#°¢&VæFW"‚“°¢G'’°¢6öç7BVæF–ærÒv—B•&WVW7B‚"ö’öWF‚÷6–vçW"Â²ÖWF†öC¢%õ5B"Â&öG“¢²VÖ–ÂÂ77v÷&BÒÒ“°¢7FFRæWF„VÖ–ÂÒVæF–æræVÖ–Ã°¢7FFRçVæF–æu6–vçWÒVæF–æs°¢7FFRçW6W&æÖTG&gBÒ"#°¢G'’²6W76–öå7F÷&vRç6WD—FVÒ‚&&ö&F6ÆÃ§VæF–ær×6–vçW"Â¥4ôâç7G&–æv–g’‡VæF–ær’“²Ò6F6‚·Ğ¢7FFRçf–WrÒ'fW&–g’#°¢7FFRæWF„–æfòÒ%fW&–f–6F–öâ6öFR6VçBâ6†V6²–÷W"–æ&÷‚â#°¢Ò6F6‚†W'&÷"’°¢7FFRæWF„W'&÷"ÒW'&÷"æÖW76vS°¢Òf–æÆÇ’°¢7FFRæWF„'W7’ÒfÇ6S°¢&VæFW"‚“°¢Ğ¢&WGW&ã°¢Ğ¢–b†f÷&Òæ–BÓÓÒ&Æöv–âÖf÷&Ò"’°¢7FFRæWF„'W7’ÒG'VS°¢7FFRæWF„W'&÷"Ò"#°¢6öç7BVÖ–ÂÒ7G&–ær†FFævWB‚&VÖ–Â"’ÇÂ""’çG&–Ò‚“°¢6öç7B77v÷&BÒ7G&–ær†FFævWB‚'77v÷&B"’ÇÂ""“°¢6öç7B&VÖVÖ&W"ÒFFævWB‚'&VÖVÖ&W""’ÓÓÒ&öâ#°¢&VæFW"‚“°¢G'’°¢6öç7B&W7VÇBÒv—B•&WVW7B‚"ö’öWF‚öÆöv–â"Â²ÖWF†öC¢%õ5B"Â&öG“¢²VÖ–ÂÂ77v÷&BÂ&VÖVÖ&W"ÒÒ“°¢Ç•W6W"‡&W7VÇBçW6W"“°¢7FFRçf–WrÒ&W7VÇBçW6W"çW6W&æÖRò&†öÖR"¢'W6W&æÖR#°¢Fö7B‚%vVÆ6öÖR&6²Fò&ö&D6ÆÂ"“°¢Ò6F6‚†W'&÷"’°¢7FFRæWF„W'&÷"ÒW'&÷"æÖW76vS°¢Òf–æÆÇ’°¢7FFRæWF„'W7’ÒfÇ6S°¢&VæFW"‚“°¢Ğ¢&WGW&ã°¢Ğ¢–b†f÷&Òæ–BÓÓÒ'fW&–f–6F–öâÖf÷&Ò"’°¢–b‚7FFRçVæF–æu6–vçWòçVæF–æt–B’²7FFRæWF„W'&÷"Ò%7F'B66÷VçB7&VF–öâv–âFò&WVW7BæWr6öFRâ#²&VæFW"‚“²&WGW&ã²Ğ¢7FFRæWF„'W7’ÒG'VS°¢7FFRæWF„W'&÷"Ò"#°¢&VæFW"‚“°¢G'’°¢6öç7B&W7VÇBÒv—B•&WVW7B‚"ö’öWF‚÷6–vçW÷fW&–g’"Â²ÖWF†öC¢%õ5B"Â&öG“¢²VæF–æt–C¢7FFRçVæF–æu6–vçWçVæF–æt–BÂ6öFS¢7G&–ær†FFævWB‚&6öFR"’ÇÂ""’ÒÒ“°¢Ç•W6W"‡&W7VÇBçW6W"“°¢7FFRçVæF–æu6–vçWÒçVÆÃ°¢G'’²6W76–öå7F÷&vRç&VÖ÷fT—FVÒ‚&&ö&F6ÆÃ§VæF–ær×6–vçW"“²Ò6F6‚·Ğ¢7FFRçW6W&æÖTG&gBÒ"#°¢7FFRçf–WrÒ'W6W&æÖR#°¢Ò6F6‚†W'&÷"’°¢7FFRæWF„W'&÷"ÒW'&÷"æÖW76vS°¢Òf–æÆÇ’°¢7FFRæWF„'W7’ÒfÇ6S°¢&VæFW"‚“°¢Ğ¢&WGW&ã°¢Ğ¢–b†f÷&Òæ–BÓÓÒ&f÷&v÷BÖf÷&Ò"’°¢7FFRç77v÷&E&W6WDVÖ–ÂÒ7G&–ær†FFævWB‚&VÖ–Â"’ÇÂ""’çG&–Ò‚“°¢7FFRæWF„'W7’ÒG'VS°¢7FFRæWF„W'&÷"Ò"#°¢&VæFW"‚“°¢G'’°¢6öç7B&W7VÇBÒv—B•&WVW7B‚"ö’öWF‚÷77v÷&B×&W6WB÷&WVW7B"Â²ÖWF†öC¢%õ5B"Â&öG“¢²VÖ–Ã¢7FFRç77v÷&E&W6WDVÖ–ÂÒÒ“°¢7FFRçf–WrÒ'&W6WB#°¢7FFRæWF„–æfòÒ&W7VÇBæÖW76vS°¢Ò6F6‚†W'&÷"’²7FFRæWF„W'&÷"ÒW'&÷"æÖW76vS²Ğ¢f–æÆÇ’²7FFRæWF„'W7’ÒfÇ6S²&VæFW"‚“²Ğ¢&WGW&ã°¢Ğ¢–b†f÷&Òæ–BÓÓÒ'&W6WBÖf÷&Ò"’°¢6öç7B77v÷&BÒ7G&–ær†FFævWB‚'77v÷&B"’ÇÂ""“°¢–b‡77v÷&BæÆVæwF‚Â‚’²7FFRæWF„W'&÷"Ò%77v÷&B×W7B&RBÆV7B‚6†&7FW'2â#²&VæFW"‚“²&WGW&ã²Ğ¢7FFRæWF„'W7’ÒG'VS°¢7FFRæWF„W'&÷"Ò"#°¢&VæFW"‚“°¢G'’°¢v—B•&WVW7B‚"ö’öWF‚÷77v÷&B×&W6WBö6öæf—&Ò"Â²ÖWF†öC¢%õ5B"Â&öG“¢²VÖ–Ã¢7FFRç77v÷&E&W6WDVÖ–ÂÂ6öFS¢7G&–ær†FFævWB‚&6öFR"’ÇÂ""’Â77v÷&BÒÒ“°¢7FFRçf–WrÒ&Æöv–â#°¢7FFRæWF„–æfòÒ%77v÷&BWFFVBâÆör–âv—F‚–÷W"æWr77v÷&Bâ#°¢Ò6F6‚†W'&÷"’²7FFRæWF„W'&÷"ÒW'&÷"æÖW76vS²Ğ¢f–æÆÇ’²7FFRæWF„'W7’ÒfÇ6S²&VæFW"‚“²Ğ¢&WGW&ã°¢Ğ¢–b†f÷&Òæ–BÓÓÒ'W6W&æÖRÖf÷&Ò"’°¢6öç7BæÖRÒ7G&–ær†FFævWB‚'W6W&æÖR"’ÇÂ""’çG&–Ò‚“°¢–b‚fÆ–FFUW6W&æÖR†æÖR’çfÆ–B’²Fö7B‚%ÆV6Rf—‚F†RW6W&æÖR&Vf÷&R6öçF–çV–ær"“²&WGW&ã²Ğ¢G'’°¢6öç7B&W7VÇBÒv—B•&WVW7B‚"ö’÷&öf–ÆR÷W6W&æÖR"Â²ÖWF†öC¢%UB"Â&öG“¢²W6W&æÖS¢æÖRÒÒ“°¢Ç•W6W"‡&W7VÇBçW6W"“°¢6WEf–Wr‚&†öÖR"“°¢Fö7B†vVÆ6öÖRÂG¶æÖWÒ“°¢Ò6F6‚†W'&÷"’²Fö7B†W'&÷"æÖW76vR“²Ğ¢&WGW&ã°¢Ğ¢–b†f÷&Òæ–BÓÓÒ'77v÷&BÖ6†ævRÖf÷&Ò"’°¢6öç7B77v÷&BÒ7G&–ær†FFævWB‚'77v÷&B"’ÇÂ""“°¢–b‡77v÷&BæÆVæwF‚Â‚’²Fö7B‚%77v÷&B×W7B&RBÆV7B‚6†&7FW'2â"“²&WGW&ã²Ğ¢G'’°¢v—B•&WVW7B‚"ö’ö66÷VçB÷77v÷&Bö6öæf—&Ò"Â²ÖWF†öC¢%õ5B"Â&öG“¢²6öFS¢7G&–ær†FFævWB‚&6öFR"’ÇÂ""’Â77v÷&BÒÒ“°¢7FFRæÖöFÂÒçVÆÃ°¢&VæFW"‚“°¢Fö7B‚%77v÷&BWFFVB6V7W&VÇ’"“°¢Ò6F6‚†W'&÷"’²Fö7B†W'&÷"æÖW76vR“²Ğ¢&WGW&ã°¢Ğ¢–b†f÷&Òæ–BÓÓÒ&6†BÖf÷&Ò"’°Ğ¢6öç7BÖW76vRÒ7G&–ær†FFævWB‚&ÖW76vR"’ÇÂ""’çG&–Ò‚“°Ğ¢–b‚ÖW76vR’&WGW&ã°Ğ¢6öç7B'W6—fRÒ&Æö6¶VDæÖW2ç6öÖR‡v÷&BÓâÖW76vRçFôÆ÷vW$66R‚’æ–æ6ÇVFW2‡v÷&B’“°Ğ¢–b†'W6—fR’²Fö7B‚%ÆV6R¶VW6†B&W7V7FgVÂâF†BÖW76vRv6âwB6VçBâ"“²&WGW&ã²ĞĞ¢7FFRæÖW76vW2çW6‚‡²Ö–æS¢G'VRÂFW‡C¢ÖW76vRÂF–ÖS¢$æ÷r"Ò“°Ğ¢&VæFW"‚“°Ğ¢6WEF–ÖV÷WB‚‚’Óâ²–b‡7FFRçf–WrÓÓÒ&vÖR"’²7FFRæÖW76vW2çW6‚‡²Ö–æS¢fÇ6RÂFW‡C¢$æ–6RÆWBw2¶VWÆ––ær	ù˜""ÂF–ÖS¢$æ÷r"Ò“²&VæFW"‚“²ÒÒÂ““°Ğ¢ĞĞ¢–b†f÷&Òæ–BÓÓÒ&f–æBÖg&–VæBÖf÷&Ò"’°Ğ¢6öç7BW6W&æÖRÒ7G&–ær†FFævWB‚'W6W&æÖR"’ÇÂ""’çG&–Ò‚“°Ğ¢–b‚fÆ–FFUW6W&æÖR‡W6W&æÖR’çfÆ–B’²Fö7B‚$VçFW"fÆ–B&ö&D6ÆÂW6W&æÖR"“²&WGW&ã²ĞĞ¢Fö7B†g&–VæB&WVW7B6VçBFòG·W6W&æÖWÖ“²f÷&Òç&W6WB‚“°Ğ¢ĞĞ§Ò“°Ğ Ğ¦æFDWfVçDÆ—7FVæW"‚&–çWB"ÂWfVçBÓâ°Ğ¢–b†WfVçBçF&vWBæ–BÓÓÒ'W6W&æÖR"’°Ğ¢7FFRçW6W&æÖTG&gBÒWfVçBçF&vWBçfÇVS°Ğ¢6öç7B'VÆW2ÒfÆ–FFUW6W&æÖR‡7FFRçW6W&æÖTG&gB“°Ğ¢6öç7B&Wf–WrÒFö7VÖVçBçVW'•6VÆV7F÷"‚"çW6W&æÖR×&Wf–Wr7G&öær"“°Ğ¢6öç7B&Wf–WtfF"ÒFö7VÖVçBçVW'•6VÆV7F÷"‚"çW6W&æÖR×&Wf–WræfF""“°Ğ¢–b‡&Wf–Wr’&Wf–WrçFW‡D6öçFVçBÒ7FFRçW6W&æÖTG&gBÇÂ%–÷W"W6W&æÖR#°Ğ¢–b‡&Wf–WtfF"’&Wf–WtfF"çFW‡D6öçFVçBÒ–æ—F–Ç2‡7FFRçW6W&æÖTG&gBÇÂ$æWrÆ–W""“°Ğ¢6öç7B'WGFöâÒFö7VÖVçBçVW'•6VÆV7F÷"‚"7W6W&æÖRÖf÷&Ò'WGFöå·G—S×7V&Ö—EÒ"“°Ğ¢–b†'WGFöâ’'WGFöâæF—6&ÆVBÒ'VÆW2çfÆ–C°Ğ¢6öç7BVçG&–W2Ò·'VÆW2æÆWGFW'2Ç'VÆW2ææ÷DçVÖ&W'2Ç'VÆW2æF¦6Væ7’Ç'VÆW2æÆÆ÷vVBÇ'VÆW2æÆVæwF‚Ç'VÆW2ç&W7V7FgVÅÓ°Ğ¢Fö7VÖVçBçVW'•6VÆV7F÷$ÆÂ‚"ç'VÆR"’æf÷$V6‚‚†æöFRÆ–æFW‚’Óâ°Ğ¢æöFRæ6Æ74Æ—7BçFövvÆR‚&ö²"Â&ööÆVâ‡7FFRçW6W&æÖTG&gB’bbVçG&–W5¶–æFW…Ò“°Ğ¢æöFRæ6Æ74Æ—7BçFövvÆR‚&&B"Â&ööÆVâ‡7FFRçW6W&æÖTG&gB’bbVçG&–W5¶–æFW…Ò“°Ğ¢Ò“°Ğ¢ĞĞ¢–b†WfVçBçF&vWBæ–BÓÓÒ&g&–VæB×6V&6‚"’°Ğ¢6öç7BFW&ÒÒWfVçBçF&vWBçfÇVRçFôÆ÷vW$66R‚“°Ğ¢Fö7VÖVçBçVW'•6VÆV7F÷$ÆÂ‚%¶FFÖg&–VæBÖæÖUÒ"’æf÷$V6‚‡&÷rÓâ&÷ræ†–FFVâÒ&÷ræFF6WBæg&–VæDæÖRæ–æ6ÇVFW2‡FW&Ò’“°Ğ¢ĞĞ¢–b†WfVçBçF&vWBæ–BÓÓÒ'&Wf–Wr×6Æ–FW""’WFFU&Wf–Wt–æFW‚†WfVçBçF&vWBçfÇVR“°Ğ§Ò“°Ğ Ğ¦7–æ2gVæ7F–öâ&W&TfF"†f–ÆR’°¢–b‚f–ÆRÇÂ²&–ÖvRö§Vr"Â&–ÖvR÷ær"Â&–ÖvR÷vV'%Òæ–æ6ÇVFW2†f–ÆRçG—R’’F‡&÷ræWrW'&÷"‚%WÆöB¥rÂärÂ÷"vV%–ÖvRâ"“°¢–b†f–ÆRç6—¦RâR¢#B¢#B’F‡&÷ræWrW'&÷"‚%&öf–ÆR–7GW&R×W7B&R6ÖÆÆW"F†âRÔ"â"“°¢ÆWB–ÖvS°¢ÆWBö&¦V7EU$Ã°¢–b†vÆö&ÅF†—2æ7&VFT–ÖvT&—FÖ’°¢–ÖvRÒv—B7&VFT–ÖvT&—FÖ†f–ÆR“°¢ÒVÇ6R°¢ö&¦V7EU$ÂÒU$Âæ7&VFTö&¦V7EU$Â†f–ÆR“°¢–ÖvRÒv—BæWr&öÖ—6R‚‡&W6öÇfRÂ&V¦V7B’Óâ°¢6öç7BVÆVÖVçBÒæWr–ÖvR‚“°¢VÆVÖVçBæöæÆöBÒ‚’Óâ&W6öÇfR†VÆVÖVçB“°¢VÆVÖVçBæöæW'&÷"Ò‚’Óâ&V¦V7B†æWrW'&÷"‚%F†R6VÆV7FVB–ÖvR6÷VÆBæ÷B&R÷VæVBâ"’“°¢VÆVÖVçBç7&2Òö&¦V7EU$Ã°¢Ò“°¢Ğ¢6öç7Bv–GF‚Ò–ÖvRçv–GF‚ÇÂ–ÖvRææGW&Åv–GFƒ°¢6öç7B†V–v‡BÒ–ÖvRæ†V–v‡BÇÂ–ÖvRææGW&Ä†V–v‡C°¢6öç7B6—¦RÒÖF‚æÖ–â‡v–GF‚Â†V–v‡B“°¢6öç7B6çf2ÒFö7VÖVçBæ7&VFTVÆVÖVçB‚&6çf2"“°¢6çf2çv–GF‚Ò#Sc°¢6çf2æ†V–v‡BÒ#Sc°¢6öç7B6öçFW‡BÒ6çf2ævWD6öçFW‡B‚#&B"Â²Ç†¢fÇ6RÒ“°¢6öçFW‡Bæf–ÆÅ7G–ÆRÒ"6fffffb#°¢6öçFW‡Bæf–ÆÅ&V7BƒÂÂ#SbÂ#Sb“°¢6öçFW‡BæG&t–ÖvR†–ÖvRÂ‡v–GF‚Ò6—¦R’ò"Â††V–v‡BÒ6—¦R’ò"Â6—¦RÂ6—¦RÂÂÂ#SbÂ#Sb“°¢–ÖvRæ6Æ÷6Sòâ‚“°¢–b†ö&¦V7EU$Â’U$Âç&Wfö¶Tö&¦V7EU$Â†ö&¦V7EU$Â“°¢&WGW&â6çf2çFôFFU$Â‚&–ÖvR÷vV'"ÂãƒB“°§Ğ ¦æFDWfVçDÆ—7FVæW"‚&6†ævR"Â7–æ2WfVçBÓâ°¢–b†WfVçBçF&vWBæ–BÓÓÒ&7W7FöÒ×F–ÖR"’°¢7FFRç6WGWæ7W7FöÒÒÖF‚æÖ‚ƒÂÖF‚æÖ–âƒcÂçVÖ&W"†WfVçBçF&vWBçfÇVR’ÇÂR’“°¢&VæFW"‚“°¢Ğ¢–b†WfVçBçF&vWBæ–BÓÓÒ&Ö÷fR×6÷VæG2×6WGF–ær"’°¢WFFU6÷VæE&VfW&Væ6R†WfVçBçF&vWBæ6†V6¶VB“°¢Fö7B†WfVçBçF&vWBæ6†V6¶VBò$6†W726÷VæG2öâ"¢$6†W726÷VæG2öfb"“°¢Ğ¢–b†WfVçBçF&vWBæ–BÓÓÒ'&öf–ÆRÖfF"Öf–ÆR"’°¢G'’°¢Fö7B‚%&W&–ær&öf–ÆR–7GW&^(
b"“°¢6öç7BFFW&ÂÒv—B&W&TfF"†WfVçBçF&vWBæf–ÆW3òå³Ò“°¢6öç7B&W7VÇBÒv—B•&WVW7B‚"ö’÷&öf–ÆRöfF""Â²ÖWF†öC¢%õ5B"Â&öG“¢²FFW&ÂÒÒ“°¢Ç•W6W"‡&W7VÇBçW6W"“°¢&VæFW"‚“°¢Fö7B‚%&öf–ÆR–7GW&RWFFVB"“°¢Ò6F6‚†W'&÷"’²Fö7B†W'&÷"æÖW76vR“²Ğ¢Ğ§Ò“° Ğ§6WD–çFW'fÂ‚‚’Óâ°Ğ¢–b‡7FFRçf–WrÓÒ&vÖR"ÇÂ7FFRævÖRÇÂ7FFRævÖRç7FGW2ÓÒ&7F—fR"ÇÂ7FFRæÖF6†Ö¶–ær’&WGW&ã°Ğ¢6öç7B7F—fT6öÆ÷"Ò7FFRævÖRçGW&ã°Ğ¢7FFRævÖRæ6Æö6·5¶7F—fT6öÆ÷%ÒÓÒ°Ğ¢–b‡7FFRævÖRæ6Æö6·5¶7F—fT6öÆ÷%ÒÃÒ’°¢7FFRævÖRæ6Æö6·5¶7F—fT6öÆ÷%ÒÒ°¢F–ÖV÷WDvÖR‡7FFRævÖRÂ7F—fT6öÆ÷"“°¢&VæFW"‚“°¢6†V6´vÖT6ö×ÆWFR‚“°¢&WGW&ã°¢ĞĞ¢Fö7VÖVçBçVW'•6VÆV7F÷$ÆÂ†¶FFÖ6Æö6²Ö6öÆ÷#Ò"G¶7F—fT6öÆ÷'Ò%Ö’æf÷$V6‚†6Æö6²Óâ°Ğ¢6Æö6²çFW‡D6öçFVçBÒf÷&ÖD6Æö6²‡7FFRævÖRæ6Æö6·5¶7F—fT6öÆ÷%Ò“°Ğ¢Ò“°Ğ§ÒÂ“° ¦Fö7VÖVçBæFDWfVçDÆ—7FVæW"‚'ö–çFW&F÷vâ"Â‚’Óâ²VF–ô6öçFW‡B‚“²ÒÂ²öæ6S¢G'VRÂ76—fS¢G'VRÒ“° ¦7–æ2gVæ7F–öâ–æ—F–Æ—¦T‚’°¢G'’°¢6öç7B&W7VÇBÒv—B•&WVW7B‚"ö’öWF‚÷6W76–öâ"“°¢–b‡&W7VÇBæWF†VçF–6FVBbb&W7VÇBçW6W"’°¢Ç•W6W"‡&W7VÇBçW6W"“°¢7FFRçf–WrÒ&W7VÇBçW6W"çW6W&æÖRò&†öÖR"¢'W6W&æÖR#°¢ÒVÇ6R°¢G'’°¢6öç7BVæF–ærÒ¥4ôâç'6R‡6W76–öå7F÷&vRævWD—FVÒ‚&&ö&F6ÆÃ§VæF–ær×6–vçW"’ÇÂ&çVÆÂ"“°¢–b‡VæF–æsòçVæF–æt–BbbVæF–æsòæVÖ–Â’°¢7FFRçVæF–æu6–vçWÒVæF–æs°¢7FFRæWF„VÖ–ÂÒVæF–æræVÖ–Ã°¢7FFRçf–WrÒ'fW&–g’#°¢Ğ¢Ò6F6‚·Ğ¢Ğ¢Ò6F6‚°¢7FFRçf–WrÒ'vVÆ6öÖR#°¢Ğ¢&VæFW"‚“°§Ğ §fö–B–æ—F–Æ—¦T‚“°