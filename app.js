import {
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
  user: { id: null, username: "Player", email: "", avatar: null, rating: 1200, wins: 0, losses: 0, createdAt: null, preferences: { premove: true, maxPremoves: 5 } },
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
  moveSubmitting: false,
  gameId: null,
  opponent: null,
  matchRevision: -1,
  matchPollTimer: null,
  matchPollInFlight: false,
  drawOfferPending: false,
  incomingDrawOffer: false,
  gamePanel: "moves",
  messages: [
    { mine: false, text: "Good luck â€” have fun!", time: "Now" }
  ],
  call: {
    mic: false,
    camera: false,
    remoteCamera: false,
    peerPresent: false,
    status: "idle",
    error: "",
    needsPlayback: false,
    endedByUser: false,
    turnAvailable: false
  },
  realtime: { status: "offline", latency: null },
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
  resultVisible: false,
  matchmaking: false,
  matchmakingStep: 0,
  practice: {
    bot: null, setup: { time: "none", custom: 15, color: "random", showLegal: true, allowUndo: true, coachHints: false },
    thinking: false, savedId: null, noTimer: true
  },
  settingsTab: "Account",
  usernameDraft: "",
  authError: "",
  authInfo: "",
  authBusy: false,
  passwordResetEmail: "",
  privacyContactEmail: "privacy@boardcalls.com",
  friends: [],
  friendsOnline: 0,
  friendRequests: [],
  outgoingRequests: [],
  blockedUsers: [],
  notifications: [],
  unreadNotifications: 0,
  challenges: [],
  recentGames: [],
  practiceHistory: [],
  historySyncedGameId: null,
  soundsEnabled: initialSoundEnabled,
  audioContext: null,
  endSoundForGame: null
};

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
const practiceRuntime = { worker: null, requestId: 0, pending: null };

const callRuntime = {
  peer: null,
  localStream: null,
  remoteStream: null,
  videoSender: null,
  rtcConfig: null,
  pendingCandidates: [],
  reconnectTimer: null,
  starting: null
};

const dragRuntime = {
  pointerId: null,
  from: null,
  startX: 0,
  startY: 0,
  sourcePiece: null,
  ghost: null,
  moved: false,
  suppressClickUntil: 0
};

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

function applyFriends(result) {
  state.friends = Array.isArray(result?.friends) ? result.friends : [];
  state.friendsOnline = Number(result?.onlineCount) || 0;
}

function applySocial(result) {
  if (!result) return;
  applyFriends(result);
  state.friendRequests = Array.isArray(result.incomingRequests) ? result.incomingRequests : [];
  state.outgoingRequests = Array.isArray(result.outgoingRequests) ? result.outgoingRequests : [];
  state.blockedUsers = Array.isArray(result.blocked) ? result.blocked : [];
  state.notifications = Array.isArray(result.notifications) ? result.notifications : [];
  state.unreadNotifications = Number(result.unreadCount) || 0;
  state.challenges = Array.isArray(result.challenges) ? result.challenges : [];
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
  if (rerender && ["home", "friends"].includes(state.view)) render();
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
  if (!state.user.id) { state.practiceHistory = []; return; }
  try { state.practiceHistory = (await apiRequest("/api/practice-games?limit=20")).games || []; }
  catch (error) { if (error.code === "AUTH_REQUIRED") state.practiceHistory = []; }
  if (rerender && ["practice", "profile"].includes(state.view)) render();
}

async function refreshAccountData({ rerender = true } = {}) {
  await Promise.all([refreshFriends({ rerender: false }), refreshGameHistory({ rerender: false }), refreshPracticeHistory({ rerender: false })]);
  if (rerender && ["home", "friends", "profile", "practice"].includes(state.view)) render();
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
    losses: Number(user.losses) || 0,
    createdAt: Number(user.createdAt) || null,
    preferences: { premove: user.preferences?.premove !== false, maxPremoves: 5 }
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
    oscillatçÎõæÚ$z{-®éÜj×66÷VçB÷77v÷&B÷&WVW7B"Â²ÖWF†öC¢%õ5B"Â&öG“¢·ÒÒ“°¢7FFRæÖöFÂÒ'77v÷&B#°¢&VæFW"‚“°¢Ò6F6‚†W'&÷"’²Fö7B†W'&÷"æÖW76vR“²Ğ¢&WGW&ã°¢Ğ¢–b†7F–öâÓÓÒ&FWf–6R×FW7B"’²v—BFW7DVF–ôFWf–6W2‚“²&WGW&ã²Ğ¢–b†7F–öâÓÓÒ&6†ævRÖVÖ–Â"’Fö7B‚%6V7W&RVÖ–ÂWFFR÷VæVB"“°¢–b†7F–öâÓÓÒ&Æöv÷WB"’°¢–b‡7FFRæÖF6†Ö¶–ær’²G'’²v—B•&WVW7B‚"ö’öÖF6†Ö¶–ær"Â²ÖWF†öC¢$DTÄUDR"Ò“²Ò6F6‚·ÒĞ¢G'’²v—B•&WVW7B‚"ö’öWF‚öÆöv÷WB"Â²ÖWF†öC¢%õ5B"Â&öG“¢·ÒÒ“²Ò6F6‚·Ğ¢7F÷ÖF6…öÆÆ–ær‚“°¢F—66öææV7E6ö6–Å&VÇF–ÖR‚“°¢7FFRævÖRÒçVÆÃ°¢7FFRævÖT–BÒçVÆÃ°¢7FFRæ÷öæVçBÒçVÆÃ°¢7FFRçW6W"Ò²–C¢çVÆÂÂW6W&æÖS¢%Æ–W""ÂVÖ–Ã¢""ÂfF#¢çVÆÂÂ&F–æs¢#Âv–ç3¢ÂÆ÷76W3¢Â7&VFVDC¢çVÆÂÂ&VfW&Væ6W3¢²&VÖ÷fS¢G'VRÂÖ…&VÖ÷fW3¢RÒÓ°¢Ç”g&–VæG2‡²g&–VæG3¢µÒÂöæÆ–æT6÷VçC¢Ò“°¢Ç”vÖT†—7F÷'’‡²vÖW3¢µÒÂ7FG3¢²v–ç3¢ÂÆ÷76W3¢ÒÒ“°¢7FFRçf–WrÒ'vVÆ6öÖR#°¢&VæFW"‚“°¢Fö7B‚$ÆövvVB÷WB6V7W&VÇ’"“°¢Ğ§Ò“° ¦æFDWfVçDÆ—7FVæW"‚'7V&Ö—B"Â7–æ2WfVçBÓâ°¢WfVçBç&WfVçDFVfVÇB‚“°¢6öç7Bf÷&ÒÒWfVçBçF&vWC°¢6öç7BFFÒæWrf÷&ÔFF†f÷&Ò“°¢–b†f÷&Òæ–BÓÓÒ'&7F–6R×6WGWÖf÷&Ò"’°¢6öç7BF–ÖRÒ7G&–ær†FFævWB‚'&7F–6UF–ÖR"’ÇÂ&æöæR"“°¢6öç7B7W7FöÒÒçVÖ&W"†FFævWB‚&7W7FöÔÖ–çWFW2"’“°¢–b‡F–ÖRÓÓÒ&7W7FöÒ"bb‚çVÖ&W"æ—4–çFVvW"†7W7FöÒ’ÇÂ7W7FöÒÂÇÂ7W7FöÒâc’’²Fö7B‚$6†ö÷6R7W7FöÒF–ÖR&WGvVVâæBcÖ–çWFW2â"“²&WGW&ã²Ğ¢7FFRç&7F–6Rç6WGWÒ°¢F–ÖRÂ7W7FöÓ¢çVÖ&W"æ—4–çFVvW"†7W7FöÒ’ò7W7FöÒ¢RÀ¢6öÆ÷#¢²'r"Â&"%Òæ–æ6ÇVFW2…7G&–ær†FFævWB‚'&7F–6T6öÆ÷""’’’ò7G&–ær†FFævWB‚'&7F–6T6öÆ÷""’’¢'&æFöÒ"À¢6†÷tÆVvÃ¢FFævWB‚'6†÷tÆVvÂ"’ÓÓÒ&öâ"ÂÆÆ÷uVæFó¢FFævWB‚&ÆÆ÷uVæFò"’ÓÓÒ&öâ"Â6ö6„†–çG3¢FFævWB‚&6ö6„†–çG2"’ÓÓÒ&öâ ¢Ó°¢7F'E&7F–6TvÖR‚“°¢&WGW&ã°¢Ğ¢–b†f÷&Òæ–BÓÓÒ&6†ÆÆVævRÖf÷&Ò"’°¢6öç7B6VÆV7FVBÒ7G&–ær†FFævWB‚&Ö–çWFW2"’ÇÂ#R"“°¢6öç7BÖ–çWFW2Ò6VÆV7FVBÓÓÒ&7W7FöÒ"òçVÖ&W"†FFævWB‚&7W7FöÔÖ–çWFW2"’’¢çVÖ&W"‡6VÆV7FVB“°¢–b‚çVÖ&W"æ—4–çFVvW"†Ö–çWFW2’ÇÂÖ–çWFW2ÂÇÂÖ–çWFW2âc’²Fö7B‚$6†ö÷6RF–ÖR6öçG&öÂ&WGvVVâæBcÖ–çWFW2â"“²&WGW&ã²Ğ¢G'’°¢Ç•6ö6–Â†v—B•&WVW7B‚"ö’ö6†ÆÆVævW2"Â²ÖWF†öC¢%õ5B"Â&öG“¢°¢g&–VæD–C¢7FFRæÖöFÄFFòæg&–VæD–BÂÖ–çWFW2ÂÖöFS¢FFævWB‚&ÖöFR"’Â&FVC¢FFævWB‚'&FVB"’ÓÓÒ'G'VR"Â6öÆ÷#¢FFævWB‚&6öÆ÷""¢×Ò’“°¢7FFRæÖöFÂÒçVÆÃ²7FFRæÖöFÄFFÒçVÆÃ²&VæFW"‚“²Fö7B‚$6†ÆÆVævR6VçB"“°¢Ò6F6‚†W'&÷"’²Fö7B†W'&÷"æÖW76vR“²Ğ¢&WGW&ã°¢Ğ¢–b†f÷&Òæ–BÓÓÒ'6–vçWÖf÷&Ò"’°¢6öç7BVÖ–ÂÒ7G&–ær†FFævWB‚&VÖ–Â"’ÇÂ""’çG&–Ò‚“°¢6öç7B77v÷&BÒ7G&–ær†FFævWB‚'77v÷&B"’ÇÂ""“°¢–b†FFævWB‚'FW&×2"’ÓÒ&öâ"’²7FFRæWF„W'&÷"Ò%–÷R×W7Bw&VRFòF†RFW&×2öbÆ’æB&—f7’öÆ–7’Fò6öçF–çVRâ#²&VæFW"‚“²&WGW&ã²Ğ¢–b‡77v÷&BæÆVæwF‚Â‚’²7FFRæWF„W'&÷"Ò%77v÷&B×W7B&RBÆV7B‚6†&7FW'2â#²&VæFW"‚“²&WGW&ã²Ğ¢7FFRæWF„'W7’ÒG'VS°¢7FFRæWF„W'&÷"Ò"#°¢&VæFW"‚“°¢G'’°¢6öç7B&W7VÇBÒv—B•&WVW7B‚"ö’öWF‚÷6–vçW"Â²ÖWF†öC¢%õ5B"Â&öG“¢²VÖ–ÂÂ77v÷&BÒÒ“°¢Ç•W6W"‡&W7VÇBçW6W"“°¢7FFRçW6W&æÖTG&gBÒ"#°¢7FFRçf–WrÒ'W6W&æÖR#°¢Ò6F6‚†W'&÷"’°¢7FFRæWF„W'&÷"ÒW'&÷"æÖW76vS°¢Òf–æÆÇ’°¢7FFRæWF„'W7’ÒfÇ6S°¢&VæFW"‚“°¢Ğ¢&WGW&ã°¢Ğ¢–b†f÷&Òæ–BÓÓÒ&Æöv–âÖf÷&Ò"’°¢7FFRæWF„'W7’ÒG'VS°¢7FFRæWF„W'&÷"Ò"#°¢6öç7BVÖ–ÂÒ7G&–ær†FFævWB‚&VÖ–Â"’ÇÂ""’çG&–Ò‚“°¢6öç7B77v÷&BÒ7G&–ær†FFævWB‚'77v÷&B"’ÇÂ""“°¢6öç7B&VÖVÖ&W"ÒFFævWB‚'&VÖVÖ&W""’ÓÓÒ&öâ#°¢&VæFW"‚“°¢G'’°¢6öç7B&W7VÇBÒv—B•&WVW7B‚"ö’öWF‚öÆöv–â"Â²ÖWF†öC¢%õ5B"Â&öG“¢²VÖ–ÂÂ77v÷&BÂ&VÖVÖ&W"ÒÒ“°¢Ç•W6W"‡&W7VÇBçW6W"“°¢–b‡&W7VÇBçW6W"çW6W&æÖR’v—B&Vg&W6„66÷VçDFF‡²&W&VæFW#¢fÇ6RÒ“°¢–b‡&W7VÇBçW6W"çW6W&æÖR’6öææV7E6ö6–Å&VÇF–ÖR‚“°¢7FFRçf–WrÒ&W7VÇBçW6W"çW6W&æÖRò&†öÖR"¢'W6W&æÖR#°¢Fö7B‚%vVÆ6öÖR&6²Fò&ö&D6ÆÂ"“°¢Ò6F6‚†W'&÷"’°¢7FFRæWF„W'&÷"ÒW'&÷"æÖW76vS°¢Òf–æÆÇ’°¢7FFRæWF„'W7’ÒfÇ6S°¢&VæFW"‚“°¢Ğ¢&WGW&ã°¢Ğ¢–b†f÷&Òæ–BÓÓÒ&f÷&v÷BÖf÷&Ò"’°¢7FFRç77v÷&E&W6WDVÖ–ÂÒ7G&–ær†FFævWB‚&VÖ–Â"’ÇÂ""’çG&–Ò‚“°¢7FFRæWF„'W7’ÒG'VS°¢7FFRæWF„W'&÷"Ò"#°¢&VæFW"‚“°¢G'’°¢6öç7B&W7VÇBÒv—B•&WVW7B‚"ö’öWF‚÷77v÷&B×&W6WB÷&WVW7B"Â²ÖWF†öC¢%õ5B"Â&öG“¢²VÖ–Ã¢7FFRç77v÷&E&W6WDVÖ–ÂÒÒ“°¢7FFRçf–WrÒ'&W6WB#°¢7FFRæWF„–æfòÒ&W7VÇBæÖW76vS°¢Ò6F6‚†W'&÷"’²7FFRæWF„W'&÷"ÒW'&÷"æÖW76vS²Ğ¢f–æÆÇ’²7FFRæWF„'W7’ÒfÇ6S²&VæFW"‚“²Ğ¢&WGW&ã°¢Ğ¢–b†f÷&Òæ–BÓÓÒ'&W6WBÖf÷&Ò"’°¢6öç7B77v÷&BÒ7G&–ær†FFævWB‚'77v÷&B"’ÇÂ""“°¢–b‡77v÷&BæÆVæwF‚Â‚’²7FFRæWF„W'&÷"Ò%77v÷&B×W7B&RBÆV7B‚6†&7FW'2â#²&VæFW"‚“²&WGW&ã²Ğ¢7FFRæWF„'W7’ÒG'VS°¢7FFRæWF„W'&÷"Ò"#°¢&VæFW"‚“°¢G'’°¢v—B•&WVW7B‚"ö’öWF‚÷77v÷&B×&W6WBö6öæf—&Ò"Â²ÖWF†öC¢%õ5B"Â&öG“¢²VÖ–Ã¢7FFRç77v÷&E&W6WDVÖ–ÂÂ6öFS¢7G&–ær†FFævWB‚&6öFR"’ÇÂ""’Â77v÷&BÒÒ“°¢7FFRçf–WrÒ&Æöv–â#°¢7FFRæWF„–æfòÒ%77v÷&BWFFVBâÆör–âv—F‚–÷W"æWr77v÷&Bâ#°¢Ò6F6‚†W'&÷"’²7FFRæWF„W'&÷"ÒW'&÷"æÖW76vS²Ğ¢f–æÆÇ’²7FFRæWF„'W7’ÒfÇ6S²&VæFW"‚“²Ğ¢&WGW&ã°¢Ğ¢–b†f÷&Òæ–BÓÓÒ'W6W&æÖRÖf÷&Ò"’°¢6öç7BæÖRÒ7G&–ær†FFævWB‚'W6W&æÖR"’ÇÂ""’çG&–Ò‚“°¢–b‚fÆ–FFUW6W&æÖR†æÖR’çfÆ–B’²Fö7B‚%ÆV6Rf—‚F†RW6W&æÖR&Vf÷&R6öçF–çV–ær"“²&WGW&ã²Ğ¢G'’°¢6öç7B&W7VÇBÒv—B•&WVW7B‚"ö’÷&öf–ÆR÷W6W&æÖR"Â²ÖWF†öC¢%UB"Â&öG“¢²W6W&æÖS¢æÖRÒÒ“°¢Ç•W6W"‡&W7VÇBçW6W"“°¢v—B&Vg&W6„66÷VçDFF‡²&W&VæFW#¢fÇ6RÒ“°¢6öææV7E6ö6–Å&VÇF–ÖR‚“°¢6WEf–Wr‚&†öÖR"“°¢Fö7B†vVÆ6öÖRÂG¶æÖWÒ“°¢Ò6F6‚†W'&÷"’²Fö7B†W'&÷"æÖW76vR“²Ğ¢&WGW&ã°¢Ğ¢–b†f÷&Òæ–BÓÓÒ'77v÷&BÖ6†ævRÖf÷&Ò"’°¢6öç7B77v÷&BÒ7G&–ær†FFævWB‚'77v÷&B"’ÇÂ""“°¢–b‡77v÷&BæÆVæwF‚Â‚’²Fö7B‚%77v÷&B×W7B&RBÆV7B‚6†&7FW'2â"“²&WGW&ã²Ğ¢G'’°¢v—B•&WVW7B‚"ö’ö66÷VçB÷77v÷&Bö6öæf—&Ò"Â²ÖWF†öC¢%õ5B"Â&öG“¢²6öFS¢7G&–ær†FFævWB‚&6öFR"’ÇÂ""’Â77v÷&BÒÒ“°¢7FFRæÖöFÂÒçVÆÃ°¢&VæFW"‚“°¢Fö7B‚%77v÷&BWFFVB6V7W&VÇ’"“°¢Ò6F6‚†W'&÷"’²Fö7B†W'&÷"æÖW76vR“²Ğ¢&WGW&ã°¢Ğ¢–b†f÷&Òæ–BÓÓÒ&6†BÖf÷&Ò"’°¢6öç7BÖW76vRÒ7G&–ær†FFævWB‚&ÖW76vR"’ÇÂ""’çG&–Ò‚“°¢–b‚ÖW76vR’&WGW&ã°¢6öç7B'W6—fRÒ&Æö6¶VDæÖW2ç6öÖR‡v÷&BÓâÖW76vRçFôÆ÷vW$66R‚’æ–æ6ÇVFW2‡v÷&B’“°¢–b†'W6—fR’²Fö7B‚%ÆV6R¶VW6†B&W7V7FgVÂâF†BÖW76vRv6âwB6VçBâ"“²&WGW&ã²Ğ¢G'’°¢6öç7B&W7VÇBÒv—B•&WVW7B†ö’öÖF6†W2òG·7FFRævÖT–GÒöÖW76vW6Â²ÖWF†öC¢%õ5B"Â&öG“¢²FW‡C¢ÖW76vRÒÒ“°¢Ç”ÖF6…6æ6†÷B‡&W7VÇBæÖF6‚“°¢Ò6F6‚†W'&÷"’²Fö7B†W'&÷"æÖW76vR“²Ğ¢&WGW&ã°¢Ğ¢–b†f÷&Òæ–BÓÓÒ&f–æBÖg&–VæBÖf÷&Ò"’°¢6öç7BW6W&æÖRÒ7G&–ær†FFævWB‚'W6W&æÖR"’ÇÂ""’çG&–Ò‚“°¢–b‚fÆ–FFUW6W&æÖR‡W6W&æÖR’çfÆ–B’²Fö7B‚$VçFW"fÆ–B&ö&D6ÆÂW6W&æÖR"“²&WGW&ã²Ğ¢G'’°¢Ç•6ö6–Â†v—B•&WVW7B‚"ö’ög&–VæG2"Â²ÖWF†öC¢%õ5B"Â&öG“¢²W6W&æÖRÒÒ’“°¢f÷&Òç&W6WB‚“°¢&VæFW"‚“°¢Fö7B†g&–VæB&WVW7B6VçBFòG·W6W&æÖWÖ“°¢Ò6F6‚†W'&÷"’²Fö7B†W'&÷"æÖW76vR“²Ğ¢&WGW&ã°¢Ğ§Ò“° ¦æFDWfVçDÆ—7FVæW"‚&–çWB"ÂWfVçBÓâ°¢–b†WfVçBçF&vWBæ–BÓÓÒ'W6W&æÖR"’°¢7FFRçW6W&æÖTG&gBÒWfVçBçF&vWBçfÇVS°¢6öç7B'VÆW2ÒfÆ–FFUW6W&æÖR‡7FFRçW6W&æÖTG&gB“°¢6öç7B&Wf–WrÒFö7VÖVçBçVW'•6VÆV7F÷"‚"çW6W&æÖR×&Wf–Wr7G&öær"“°¢6öç7B&Wf–WtfF"ÒFö7VÖVçBçVW'•6VÆV7F÷"‚"çW6W&æÖR×&Wf–WræfF""“°¢–b‡&Wf–Wr’&Wf–WrçFW‡D6öçFVçBÒ7FFRçW6W&æÖTG&gBÇÂ%–÷W"W6W&æÖR#°¢–b‡&Wf–WtfF"’&Wf–WtfF"çFW‡D6öçFVçBÒ–æ—F–Ç2‡7FFRçW6W&æÖTG&gBÇÂ$æWrÆ–W""“°¢6öç7B'WGFöâÒFö7VÖVçBçVW'•6VÆV7F÷"‚"7W6W&æÖRÖf÷&Ò'WGFöå·G—S×7V&Ö—EÒ"“°¢–b†'WGFöâ’'WGFöâæF—6&ÆVBÒ'VÆW2çfÆ–C°¢6öç7BVçG&–W2Ò·'VÆW2æÆWGFW'2Ç'VÆW2ææ÷DçVÖ&W'2Ç'VÆW2æF¦6Væ7’Ç'VÆW2æÆÆ÷vVBÇ'VÆW2æÆVæwF‚Ç'VÆW2ç&W7V7FgVÅÓ°¢Fö7VÖVçBçVW'•6VÆV7F÷$ÆÂ‚"ç'VÆR"’æf÷$V6‚‚†æöFRÆ–æFW‚’Óâ°¢æöFRæ6Æ74Æ—7BçFövvÆR‚&ö²"Â&ööÆVâ‡7FFRçW6W&æÖTG&gB’bbVçG&–W5¶–æFW…Ò“°¢æöFRæ6Æ74Æ—7BçFövvÆR‚&&B"Â&ööÆVâ‡7FFRçW6W&æÖTG&gB’bbVçG&–W5¶–æFW…Ò“°¢Ò“°¢Ğ¢–b†WfVçBçF&vWBæ–BÓÓÒ&g&–VæB×6V&6‚"’°¢6öç7BFW&ÒÒWfVçBçF&vWBçfÇVRçFôÆ÷vW$66R‚“°¢Fö7VÖVçBçVW'•6VÆV7F÷$ÆÂ‚%¶FFÖg&–VæBÖæÖUÒ"’æf÷$V6‚‡&÷rÓâ&÷ræ†–FFVâÒ&÷ræFF6WBæg&–VæDæÖRæ–æ6ÇVFW2‡FW&Ò’“°¢Ğ¢–b†WfVçBçF&vWBæ–BÓÓÒ'&Wf–Wr×6Æ–FW""’WFFU&Wf–Wt–æFW‚†WfVçBçF&vWBçfÇVR“°§Ò“° ¦7–æ2gVæ7F–öâ&W&TfF"†f–ÆR’°¢–b‚f–ÆRÇÂ²&–ÖvRö§Vr"Â&–ÖvR÷ær"Â&–ÖvR÷vV'%Òæ–æ6ÇVFW2†f–ÆRçG—R’’F‡&÷ræWrW'&÷"‚%WÆöB¥rÂärÂ÷"vV%–ÖvRâ"“°¢–b†f–ÆRç6—¦RâR¢#B¢#B’F‡&÷ræWrW'&÷"‚%&öf–ÆR–7GW&R×W7B&R6ÖÆÆW"F†âRÔ"â"“°¢ÆWB–ÖvS°¢ÆWBö&¦V7EU$Ã°¢–b†vÆö&ÅF†—2æ7&VFT–ÖvT&—FÖ’°¢–ÖvRÒv—B7&VFT–ÖvT&—FÖ†f–ÆR“°¢ÒVÇ6R°¢ö&¦V7EU$ÂÒU$Âæ7&VFTö&¦V7EU$Â†f–ÆR“°¢–ÖvRÒv—BæWr&öÖ—6R‚‡&W6öÇfRÂ&V¦V7B’Óâ°¢6öç7BVÆVÖVçBÒæWr–ÖvR‚“°¢VÆVÖVçBæöæÆöBÒ‚’Óâ&W6öÇfR†VÆVÖVçB“°¢VÆVÖVçBæöæW'&÷"Ò‚’Óâ&V¦V7B†æWrW'&÷"‚%F†R6VÆV7FVB–ÖvR6÷VÆBæ÷B&R÷VæVBâ"’“°¢VÆVÖVçBç7&2Òö&¦V7EU$Ã°¢Ò“°¢Ğ¢6öç7Bv–GF‚Ò–ÖvRçv–GF‚ÇÂ–ÖvRææGW&Åv–GFƒ°¢6öç7B†V–v‡BÒ–ÖvRæ†V–v‡BÇÂ–ÖvRææGW&Ä†V–v‡C°¢6öç7B6—¦RÒÖF‚æÖ–â‡v–GF‚Â†V–v‡B“°¢6öç7B6çf2ÒFö7VÖVçBæ7&VFTVÆVÖVçB‚&6çf2"“°¢6çf2çv–GF‚Ò#Sc°¢6çf2æ†V–v‡BÒ#Sc°¢6öç7B6öçFW‡BÒ6çf2ævWD6öçFW‡B‚#&B"Â²Ç†¢fÇ6RÒ“°¢6öçFW‡Bæf–ÆÅ7G–ÆRÒ"6fffffb#°¢6öçFW‡Bæf–ÆÅ&V7BƒÂÂ#SbÂ#Sb“°¢6öçFW‡BæG&t–ÖvR†–ÖvRÂ‡v–GF‚Ò6—¦R’ò"Â††V–v‡BÒ6—¦R’ò"Â6—¦RÂ6—¦RÂÂÂ#SbÂ#Sb“°¢–ÖvRæ6Æ÷6Sòâ‚“°¢–b†ö&¦V7EU$Â’U$Âç&Wfö¶Tö&¦V7EU$Â†ö&¦V7EU$Â“°¢&WGW&â6çf2çFôFFU$Â‚&–ÖvR÷vV'"ÂãƒB“°§Ğ ¦æFDWfVçDÆ—7FVæW"‚&6†ævR"Â7–æ2WfVçBÓâ°¢–b†WfVçBçF&vWBæ–BÓÓÒ'&VÖ÷fR×6WGF–ær"’°¢G'’°¢6öç7B&W7VÇBÒv—B•&WVW7B‚"ö’ö66÷VçB÷&VfW&Væ6W2"Â²ÖWF†öC¢%D4‚"Â&öG“¢²&VÖ÷fS¢WfVçBçF&vWBæ6†V6¶VBÒÒ“°¢Ç•W6W"‡&W7VÇBçW6W"“°¢–b‚WfVçBçF&vWBæ6†V6¶VB’6ÆV%&VÖ÷fR‚“°¢&VæFW"‚“°¢Fö7B†WfVçBçF&vWBæ6†V6¶VBò%&VÖ÷fR—2öâ"¢%&VÖ÷fR—2öfb"“°¢Ò6F6‚†W'&÷"’²WfVçBçF&vWBæ6†V6¶VBÒWfVçBçF&vWBæ6†V6¶VC²Fö7B†W'&÷"æÖW76vR“²Ğ¢&WGW&ã°¢Ğ¢–b†WfVçBçF&vWBæ–BÓÓÒ&7W7FöÒ×F–ÖR"’°¢7FFRç6WGWæ7W7FöÒÒÖF‚æÖ‚ƒÂÖF‚æÖ–âƒcÂçVÖ&W"†WfVçBçF&vWBçfÇVR’ÇÂR’“°¢&VæFW"‚“°¢Ğ¢–b†WfVçBçF&vWBæ–BÓÓÒ&Ö÷fR×6÷VæG2×6WGF–ær"’°¢WFFU6÷VæE&VfW&Væ6R†WfVçBçF&vWBæ6†V6¶VB“°¢Fö7B†WfVçBçF&vWBæ6†V6¶VBò$6†W726÷VæG2öâ"¢$6†W726÷VæG2öfb"“°¢Ğ¢–b†WfVçBçF&vWBæ–BÓÓÒ'&öf–ÆRÖfF"Öf–ÆR"’°¢G'’°¢Fö7B‚%&W&–ær&öf–ÆR–7GW&^(
b"“°¢6öç7BFFW&ÂÒv—B&W&TfF"†WfVçBçF&vWBæf–ÆW3òå³Ò“°¢6öç7B&W7VÇBÒv—B•&WVW7B‚"ö’÷&öf–ÆRöfF""Â²ÖWF†öC¢%õ5B"Â&öG“¢²FFW&ÂÒÒ“°¢Ç•W6W"‡&W7VÇBçW6W"“°¢&VæFW"‚“°¢Fö7B‚%&öf–ÆR–7GW&RWFFVB"“°¢Ò6F6‚†W'&÷"’²Fö7B†W'&÷"æÖW76vR“²Ğ¢Ğ§Ò“° §6WD–çFW'fÂ‚‚’Óâ°¢–b‡7FFRçf–WrÓÒ&vÖR"ÇÂ7FFRævÖRÇÂ7FFRævÖRç7FGW2ÓÒ&7F—fR"ÇÂ7FFRæÖF6†Ö¶–ær’&WGW&ã°¢6öç7B7F—fT6öÆ÷"Ò7FFRævÖRçGW&ã°¢–b‡7FFRç6WGWçG—RÓÓÒ&öæÆ–æR"bb7FFRævÖT–B’°¢Fö7VÖVçBçVW'•6VÆV7F÷$ÆÂ‚%¶FFÖ6Æö6²Ö6öÆ÷%Ò"’æf÷$V6‚†6Æö6²Óâ°¢6Æö6²çFW‡D6öçFVçBÒf÷&ÖD6Æö6²‡f—6–&ÆT6Æö6²†6Æö6²æFF6WBæ6Æö6´6öÆ÷"’“°¢Ò“°¢&WGW&ã°¢Ğ¢–b‡7FFRç6WGWçG—RÓÓÒ'&7F–6R"bb7FFRç&7F–6RææõF–ÖW"’&WGW&ã°¢7FFRævÖRæ6Æö6·5¶7F—fT6öÆ÷%ÒÓÒã#S°¢–b‡7FFRævÖRæ6Æö6·5¶7F—fT6öÆ÷%ÒÃÒ’°¢7FFRævÖRæ6Æö6·5¶7F—fT6öÆ÷%ÒÒ°¢F–ÖV÷WDvÖR‡7FFRævÖRÂ7F—fT6öÆ÷"“°¢&VæFW"‚“°¢6†V6´vÖT6ö×ÆWFR‚“°¢&WGW&ã°¢Ğ¢Fö7VÖVçBçVW'•6VÆV7F÷$ÆÂ†¶FFÖ6Æö6²Ö6öÆ÷#Ò"G¶7F—fT6öÆ÷'Ò%Ö’æf÷$V6‚†6Æö6²Óâ°¢6Æö6²çFW‡D6öçFVçBÒf÷&ÖD6Æö6²‡7FFRævÖRæ6Æö6·5¶7F—fT6öÆ÷%Ò“°¢Ò“°§ÒÂ#S“° ¦Fö7VÖVçBæFDWfVçDÆ—7FVæW"‚'ö–çFW&F÷vâ"Â‚’Óâ²VF–ô6öçFW‡B‚“²ÒÂ²öæ6S¢G'VRÂ76—fS¢G'VRÒ“° §v–æF÷ræFDWfVçDÆ—7FVæW"‚'vV†–FR"Â‚’Óâ°¢6ÆVçW6ÆÂ‡²æ÷F–g“¢G'VRÂ&W&VæFW#¢fÇ6RÒ“°¢F—66öææV7E&VÇF–ÖR‡²&V6öææV7C¢fÇ6RÒ“°¢F—66öææV7E6ö6–Å&VÇF–ÖR‚“°§Ò“° ¦Fö7VÖVçBæFDWfVçDÆ—7FVæW"‚'f—6–&–Æ—G–6†ævR"Â‚’Óâ°¢–b†Fö7VÖVçBçf—6–&–Æ—G•7FFRÓÒ'f—6–&ÆR"ÇÂ7FFRçf–WrÓÒ&vÖR"ÇÂ7FFRævÖSòç7FGW2ÓÒ&7F—fR"’&WGW&ã°¢–b‡&VÇF–ÖU'VçF–ÖRç6ö6¶WCòç&VG•7FFRÓÒvV%6ö6¶WBäõTâ’6öææV7E&VÇF–ÖR‡7FFRævÖT–B“°¢–b‡7FFRç6WGWæÖöFRÓÓÒ&6ÆÂ"bb7FFRæ6ÆÂæVæFVD'•W6W"bb²&f–ÆVB"Â&F—66öææV7FVB"Â&6Æ÷6VB%Òæ–æ6ÇVFW2†6ÆÅ'VçF–ÖRçVW#òæ6öææV7F–öå7FFR’’°¢&W7F'D6ÆÂ‚'&V6öææV7F–ær"“°¢Ğ¢7–æ46ÆÄÖVF–VÆVÖVçG2‚“°§Ò“° ¦7–æ2gVæ7F–öâ–æ—F–Æ—¦T‚’°¢6öç7B–æ—F–ÅV&Æ–5f–WrÒV&Æ–5&÷WFW5·v–æF÷ræÆö6F–öâçF†æÖUÓ°¢6öç7B–æ—F–Äf–WrÒ&÷WFW5·v–æF÷ræÆö6F–öâçF†æÖUÓ°¢–b‡v–æF÷ræÆö6F–öâçF†æÖRÓÓÒ"ö6Æ76W2"’v–æF÷ræ†—7F÷'’ç&WÆ6U7FFR‡²f–Ws¢'&7F–6R"ÒÂ""Â"÷&7F–6R"“°¢G'’°¢6öç7B6öæf–rÒv—B•&WVW7B‚"ö’ö6öæf–r"“°¢–b‡G—Vöb6öæf–rç&—f7”6öçF7DVÖ–ÂÓÓÒ'7G&–ær"bb6öæf–rç&—f7”6öçF7DVÖ–Â’7FFRç&—f7”6öçF7DVÖ–ÂÒ6öæf–rç&—f7”6öçF7DVÖ–Ã°¢Ò6F6‚·Ğ¢G'’°¢6öç7B&W7VÇBÒv—B•&WVW7B‚"ö’öWF‚÷6W76–öâ"“°¢–b‡&W7VÇBæWF†VçF–6FVBbb&W7VÇBçW6W"’°¢Ç•W6W"‡&W7VÇBçW6W"“°¢7FFRçf–WrÒ&W7VÇBçW6W"çW6W&æÖRò†–æ—F–Äf–WrÇÂ&†öÖR"’¢'W6W&æÖR#°¢–b‡&W7VÇBçW6W"çW6W&æÖRbb–æ—F–ÅV&Æ–5f–Wr’°¢v—B&Vg&W6„66÷VçDFF‡²&W&VæFW#¢fÇ6RÒ“°¢6öææV7E6ö6–Å&VÇF–ÖR‚“°¢G'’°¢6öç7BÖF6…7FGW2Òv—B•&WVW7B‚"ö’öÖF6†Ö¶–ær÷7FGW2"“°¢–b†ÖF6…7FGW2ç7FGW2ÓÓÒ&ÖF6†VB"’°¢÷VäÖF6†VDvÖR†ÖF6…7FGW2æÖF6‚“°¢&WGW&ã°¢Ğ¢–b†ÖF6…7FGW2ç7FGW2ÓÓÒ'v—F–ær"’°¢7FFRç6WGWÒ²ââç7FFRç6WGWÂG—S¢&öæÆ–æR"ÂÖ–çWFW3¢ÖF6…7FGW2æÖ–çWFW2ÂÖöFS¢ÖF6…7FGW2æÖöFRÓ°¢7FFRçf–WrÒ&vÖU6WGW#°¢7FFRæÖF6†Ö¶–ærÒG'VS°¢6öç7BFö¶VâÒ7–Ö&öÂ‚'&W7VÖVBÖÖF6‚"“°¢7FFRæÖF6…Fö¶VâÒFö¶Vã°¢&VæFW"‚“°¢7FFRæÖF6…öÆÅF–ÖW"Ò6WEF–ÖV÷WB‚‚’ÓâöÆÄÖF6†Ö¶–ær‡Fö¶Vâ’ÂS“°¢&WGW&ã°¢Ğ¢Ò6F6‚·Ğ¢Ğ¢Ğ¢Ò6F6‚°¢7FFRçf–WrÒ'vVÆ6öÖR#°¢Ğ¢–b†–æ—F–ÅV&Æ–5f–Wr’7FFRçf–WrÒ–æ—F–ÅV&Æ–5f–Ws°¢&VæFW"‚“°§Ğ §v–æF÷ræFDWfVçDÆ—7FVæW"‚'÷7FFR"Â‚’Óâ°¢6öç7BV&Æ–5f–WrÒV&Æ–5&÷WFW5·v–æF÷ræÆö6F–öâçF†æÖUÓ°¢6öç7Bf–WrÒ&÷WFW5·v–æF÷ræÆö6F–öâçF†æÖUÓ°¢7FFRçf–WrÒV&Æ–5f–WrÇÂ‡7FFRçW6W"æ–Bò‡7FFRçW6W"çW6W&æÖRò†f–WrÇÂ&†öÖR"’¢'W6W&æÖR"’¢'vVÆ6öÖR"“°¢7FFRæÖöFÂÒçVÆÃ°¢7FFRæWF„W'&÷"Ò"#°¢7FFRæWF„–æfòÒ"#°¢&VæFW"‚“°§Ò“° §fö–B–æ—F–Æ—¦T‚“°