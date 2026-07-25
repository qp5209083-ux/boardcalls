import { createHash, createPublicKey, createVerify, randomBytes, randomInt, randomUUID, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { createGame, playMove } from "./chess-engine.js";
import { normalizeCountryCode } from "./country-codes.mjs";
import { BOARD_THEME_IDS, DEFAULT_BOARD_THEME, normalizeBoardTheme } from "./board-themes.js";

const scrypt = promisify(scryptCallback);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_PATTERN = /^[a-zA-Z0-9_.]+$/;
const LOWERCASE_USERNAME_PATTERN = /^[a-z0-9_.]+$/;
const BLOCKED_NAMES = ["admin", "moderator", "idiot", "nazi", "racist", "fuck", "shit"];
const SPECIAL_ADMIN_EMAIL = "mm4329824@gmail.com";
const SPECIAL_ADMIN_USERNAME = "M";
const CODE_TTL_MS = 10 * 60 * 1000;
const CODE_COOLDOWN_MS = 60 * 1000;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const REMEMBERED_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_CODE_ATTEMPTS = 5;
const MAX_AVATAR_BYTES = 350_000;
const GENDERS = new Set(["male", "female"]);
const THEMES = new Set(["system", "light", "dark", "midnight"]);
const BOARD_THEMES = new Set(BOARD_THEME_IDS);
const LANGUAGES = new Set(["en", "ar", "fr", "es", "de", "pt", "it", "nl", "tr", "ru", "zh-CN", "hi", "ur", "bn", "ja", "ko", "id", "fa", "pl", "vi"]);
const PIECE_ANIMATIONS = new Set(["off", "fast", "smooth"]);
export const STARTING_RATING = 400;
export const MINIMUM_RATING = 100;

export function storedRating(value, fallback = STARTING_RATING) {
  const rating = Number(value);
  return Number.isFinite(rating) && rating >= MINIMUM_RATING ? Math.round(rating) : fallback;
}

export const ACCOUNT_ERRORS = {
  accountExists: "An account with this email already exists. Please log in instead.",
  accountMissing: "No account found with this email. Please create an account first.",
  invalidCredentials: "Incorrect email or password.",
  signInUnavailable: "Unable to sign in right now. Please try again.",
  passwordLength: "Password must be at least 8 characters."
};

export class AccountError extends Error {
  constructor(status, message, code = "ACCOUNT_ERROR", details = undefined) {
    super(message);
    this.name = "AccountError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function createEmptyDatabase() {
  return {
    version: 7,
    users: [], pending: [], sessions: [], resets: [], passwordChanges: [],
    friendships: [], friendRequests: [], blocks: [], notifications: [], challenges: [],
    conversations: [], directMessages: [], messageReads: [],
    games: [], practiceGames: [], reports: [], bans: [], moderationActions: [],
    identityProviders: [], oauthPending: []
  };
}

function readCollections(store, collections, callback) {
  return typeof store.readCollections === "function"
    ? store.readCollections(collections, callback)
    : store.read(callback);
}

function userPreferences(user) {
  const theme = THEMES.has(user.preferences?.theme) ? user.preferences.theme : "light";
  return {
    premove: user.preferences?.premove !== false,
    theme,
    boardTheme: normalizeBoardTheme(user.preferences?.boardTheme),
    language: LANGUAGES.has(user.preferences?.language) ? user.preferences.language : "en",
    pieceAnimation: PIECE_ANIMATIONS.has(user.preferences?.pieceAnimation) ? user.preferences.pieceAnimation : "fast",
    notifFriendRequests: user.preferences?.notifFriendRequests !== false,
    notifGameInvites: user.preferences?.notifGameInvites !== false,
    notifLessonReminders: user.preferences?.notifLessonReminders === true,
    notifRatingUpdates: user.preferences?.notifRatingUpdates !== false
  };
}

export function validateGender(value) {
  const gender = String(value || "").trim().toLowerCase();
  if (!GENDERS.has(gender)) throw new AccountError(400, "Choose Male or Female.", "INVALID_GENDER");
  return gender;
}

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function validateEmail(email) {
  if (!EMAIL_PATTERN.test(email) || email.length > 254) throw new AccountError(400, "Enter a valid email address.", "INVALID_EMAIL");
}

export function validatePassword(password) {
  if (typeof password !== "string" || password.length < 8) {
    throw new AccountError(400, ACCOUNT_ERRORS.passwordLength, "PASSWORD_TOO_SHORT");
  }
  if (password.length > 256) throw new AccountError(400, "Password is too long.", "PASSWORD_TOO_LONG");
}

export function validateUsername(username, role = null, email = null) {
  const input = String(username || "").trim();
  const isAdmin = role === "admin" || role === "owner";
  const isSpecialAdmin = isAdmin && String(email || "").toLowerCase() === SPECIAL_ADMIN_EMAIL && input === SPECIAL_ADMIN_USERNAME;
  if (isSpecialAdmin) return SPECIAL_ADMIN_USERNAME;
  const name = input.toLowerCase();
  const letters = (name.match(/[a-z]/gi) || []).length;
  const blocked = BLOCKED_NAMES.some(word => name.toLowerCase().includes(word));
  const valid = (isAdmin ? name.length >= 1 : name.length >= 3) && name.length <= 20 && (isAdmin ? letters >= 1 : letters >= 3) && !/^\d+$/.test(name)
    && !/\._|_\./.test(name) && LOWERCASE_USERNAME_PATTERN.test(name) && !blocked;
  if (!valid) throw new AccountError(400, "Please enter a valid, respectful username.", "INVALID_USERNAME");
  return name;
}

function hashToken(value) {
  return createHash("sha256").update(value).digest("hex");
}

function safeHexEqual(left, right) {
  if (!left || !right || left.length !== right.length) return false;
  return timingSafeEqual(Buffer.from(left, "hex"), Buffer.from(right, "hex"));
}

async function hashPassword(password) {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64, { N: 16_384, r: 8, p: 1 });
  return `scrypt-v1$${salt.toString("hex")}$${Buffer.from(derived).toString("hex")}`;
}

async function passwordMatches(password, encoded) {
  const [version, saltHex, expectedHex] = String(encoded || "").split("$");
  if (version !== "scrypt-v1" || !saltHex || !expectedHex) return false;
  const derived = await scrypt(password, Buffer.from(saltHex, "hex"), 64, { N: 16_384, r: 8, p: 1 });
  return safeHexEqual(Buffer.from(derived).toString("hex"), expectedHex);
}

const GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const GOOGLE_ISSUERS = new Set(["accounts.google.com", "https://accounts.google.com"]);

let googleJwksCache = null;
export async function getGoogleJwks() {
  if (googleJwksCache) return googleJwksCache;
  const response = await fetch(GOOGLE_JWKS_URL);
  if (!response.ok) throw new AccountError(502, "Could not verify Google identity.", "IDP_UNAVAILABLE");
  googleJwksCache = (await response.json()).keys || [];
  return googleJwksCache;
}

function parseJwtPayload(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) throw new AccountError(400, "Invalid authentication token format.", "INVALID_CREDENTIALS");
  const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
  const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  const signature = Buffer.from(parts[2], "base64url");
  return { header, payload, signature, signedInput: `${parts[0]}.${parts[1]}` };
}

function verifyJwtSignature({ signedInput, signature, header }, jwk) {
  const key = createPublicKey({ key: jwk, format: "jwk" });
  const accepted = {
    RS256: "RSA-SHA256", RS384: "RSA-SHA384", RS512: "RSA-SHA512",
    ES256: "sha256", ES384: "sha384", ES512: "sha512"
  };
  const algorithm = accepted[header.alg];
  if (!algorithm) throw new AccountError(400, "Unsupported token algorithm.", "INVALID_CREDENTIALS");
  const verified = createVerify(algorithm).update(signedInput).verify(key, signature);
  if (!verified) throw new AccountError(401, "Token signature verification failed.", "INVALID_CREDENTIALS");
}

export function verifyGoogleIdToken(idToken, clientId) {
  const parsed = parseJwtPayload(idToken);
  const { payload, header } = parsed;
  if (payload.aud !== clientId) throw new AccountError(401, "Token audience mismatch.", "INVALID_CREDENTIALS");
  if (!GOOGLE_ISSUERS.has(payload.iss)) throw new AccountError(401, "Invalid token issuer.", "INVALID_CREDENTIALS");
  if (!payload.sub || !payload.email) throw new AccountError(401, "Incomplete identity token.", "INVALID_CREDENTIALS");
  if (payload.email_verified !== true) throw new AccountError(401, "Email not verified by Google.", "EMAIL_NOT_VERIFIED");
  return function verify(keys) {
    const key = keys.find(k => k.kid === header.kid);
    if (!key) throw new AccountError(502, "Could not verify token signature.", "IDP_UNAVAILABLE");
    verifyJwtSignature(parsed, key);
    return { sub: payload.sub, email: payload.email, name: payload.name || null };
  };
}

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    avatar: user.avatar || null,
    countryCode: normalizeCountryCode(user.countryCode),
    gender: GENDERS.has(user.gender) ? user.gender : null,
    rating: storedRating(user.rating),
    wins: user.wins,
    losses: user.losses,
    role: ["moderator", "admin", "owner"].includes(user.role) ? user.role : "user",
    accountStatus: ["suspended", "permanently_banned"].includes(user.accountStatus) ? user.accountStatus : "active",
    preferences: userPreferences(user),
    createdAt: user.createdAt
  };
}

function gameForUser(record, userId, database, includeMoves = false) {
  const playerColor = record.players.w.id === userId ? "w" : record.players.b.id === userId ? "b" : null;
  if (!playerColor) return null;
  const opponentColor = playerColor === "w" ? "b" : "w";
  const savedOpponent = record.players[opponentColor];
  const currentOpponent = database.users.find(user => user.id === savedOpponent.id);
  const result = record.winner == null ? "draw" : record.winner === playerColor ? "win" : "loss";
  return {
    id: record.id,
    playerColor,
    opponent: {
      username: currentOpponent?.username || savedOpponent.username || "Former player",
      avatar: currentOpponent?.avatar || null,
      countryCode: normalizeCountryCode(currentOpponent?.countryCode || savedOpponent.countryCode),
      rating: storedRating(savedOpponent.rating, storedRating(currentOpponent?.rating)),
      role: currentOpponent?.role || savedOpponent.role || "user"
    },
    minutes: record.minutes,
    mode: record.mode,
    rated: record.rated !== false,
    ratingChange: Number(record.ratingChanges?.[playerColor]) || 0,
    status: record.status,
    winner: record.winner,
    result,
    moveCount: Math.ceil(record.moves.length / 2),
    plies: record.moves.length,
    completedAt: record.completedAt,
    ...(includeMoves ? { moves: structuredClone(record.moves), clocks: structuredClone(record.clocks) } : {})
  };
}

function ratingResultsForRecord(record) {
  return Object.fromEntries(["w", "b"].map(color => {
    const before = storedRating(record.players?.[color]?.rating);
    const change = Number(record.ratingChanges?.[color]) || 0;
    return [color, { before, change, after: Math.max(100, before + change) }];
  }));
}

function newCodeChallenge(email, now, previous = null) {
  let code;
  do {
    code = String(randomInt(0, 10_000)).padStart(4, "0");
  } while ((previous?.codeSalt || previous?.usedCodeSalt) && (previous?.codeHash || previous?.usedCodeHash)
    && safeHexEqual(hashToken(`${previous.codeSalt || previous.usedCodeSalt}:${code}`), previous.codeHash || previous.usedCodeHash));
  const salt = randomBytes(12).toString("hex");
  return {
    code,
    record: {
      id: randomUUID(),
      email,
      codeSalt: salt,
      codeHash: hashToken(`${salt}:${code}`),
      attempts: 0,
      createdAt: now,
      lastSentAt: now,
      expiresAt: now + CODE_TTL_MS
    }
  };
}

function verifyCodeRecord(record, code, now) {
  if (!record) return { status: 400, message: "Code is incorrect.", code: "INVALID_CODE" };
  if (record.attempts >= MAX_CODE_ATTEMPTS) return { status: 429, message: "Too many attempts. Please request a new code.", code: "TOO_MANY_ATTEMPTS" };
  if (record.expiresAt <= now) return { status: 410, message: "Code expired. Please request a new code.", code: "CODE_EXPIRED" };
  const candidate = hashToken(`${record.codeSalt}:${String(code || "").trim()}`);
  if (!/^\d{4}$/.test(String(code || "").trim()) || !safeHexEqual(candidate, record.codeHash)) {
    record.attempts += 1;
    if (record.attempts >= MAX_CODE_ATTEMPTS) return { status: 429, message: "Too many attempts. Please request a new code.", code: "TOO_MANY_ATTEMPTS" };
    return { status: 400, message: "Code is incorrect.", code: "INVALID_CODE" };
  }
  return null;
}

function issueProof(record, now) {
  const proof = randomBytes(32).toString("base64url");
  record.usedCodeSalt = record.codeSalt;
  record.usedCodeHash = record.codeHash;
  record.codeSalt = null;
  record.codeHash = null;
  record.verifiedAt = now;
  record.proofHash = hashToken(proof);
  record.proofExpiresAt = Math.min(record.expiresAt, now + CODE_TTL_MS);
  return proof;
}

function verifyProofRecord(record, proof, now) {
  if (!record?.proofHash || !record.proofExpiresAt || record.proofExpiresAt <= now) {
    return { status: 410, message: "Code expired. Please request a new code.", code: "CODE_EXPIRED" };
  }
  if (!safeHexEqual(hashToken(String(proof || "")), record.proofHash)) {
    return { status: 403, message: "Password reset authorization is invalid. Please request a new code.", code: "INVALID_RESET_PROOF" };
  }
  return null;
}

function createSessionRecord(userId, remember, now) {
  const token = randomBytes(32).toString("base64url");
  const ttl = remember ? REMEMBERED_SESSION_TTL_MS : SESSION_TTL_MS;
  return {
    token,
    record: {
      id: randomUUID(),
      userId,
      tokenHash: hashToken(token),
      remember: Boolean(remember),
      createdAt: now,
      lastSeenAt: now,
      expiresAt: now + ttl
    },
    maxAge: remember ? Math.floor(ttl / 1000) : null
  };
}

function avatarBuffer(dataUrl) {
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ""));
  if (!match) throw new AccountError(400, "Upload a JPG, PNG, or WebP image.", "INVALID_AVATAR_TYPE");
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length || bytes.length > MAX_AVATAR_BYTES) throw new AccountError(413, "Profile picture must be smaller than 350 KB after resizing.", "AVATAR_TOO_LARGE");
  const type = match[1];
  const valid = type === "png"
    ? bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    : type === "jpeg"
      ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
      : bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP";
  if (!valid) throw new AccountError(400, "The uploaded image file is invalid.", "INVALID_AVATAR_FILE");
  return bytes;
}

export class AccountStore {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.filePath = join(dataDir, "boardcall-accounts.json");
    this.data = createEmptyDatabase();
    this.queue = Promise.resolve();
  }

  async initialize() {
    await mkdir(this.dataDir, { recursive: true });
    try {
      const saved = JSON.parse(await readFile(this.filePath, "utf8"));
      const legacyFriendships = Array.isArray(saved.friendships) ? saved.friendships : [];
      const seenFriendships = new Set();
      const friendships = legacyFriendships.flatMap(friendship => {
        const userIds = Array.isArray(friendship.userIds)
          ? friendship.userIds.map(String).sort()
          : [friendship.userId, friendship.friendId].filter(Boolean).map(String).sort();
        if (userIds.length !== 2 || userIds[0] === userIds[1]) return [];
        const key = userIds.join(":");
        if (seenFriendships.has(key)) return [];
        seenFriendships.add(key);
        return [{ id: friendship.id || randomUUID(), userIds, createdAt: friendship.createdAt || Date.now() }];
      });
      this.data = {
        ...createEmptyDatabase(),
        ...saved,
        version: 7,
        friendships,
        friendRequests: Array.isArray(saved.friendRequests) ? saved.friendRequests : [],
        blocks: Array.isArray(saved.blocks) ? saved.blocks : [],
        notifications: Array.isArray(saved.notifications) ? saved.notifications : [],
        challenges: Array.isArray(saved.challenges) ? saved.challenges : [],
        games: Array.isArray(saved.games) ? saved.games : [],
        practiceGames: Array.isArray(saved.practiceGames) ? saved.practiceGames : [],
        reports: Array.isArray(saved.reports) ? saved.reports : [],
        conversations: Array.isArray(saved.conversations) ? saved.conversations : [],
        directMessages: Array.isArray(saved.directMessages) ? saved.directMessages : [],
        messageReads: Array.isArray(saved.messageReads) ? saved.messageReads : [],
        bans: Array.isArray(saved.bans) ? saved.bans : [],
        moderationActions: Array.isArray(saved.moderationActions) ? saved.moderationActions : [],
        users: (Array.isArray(saved.users) ? saved.users : []).map(user => ({
          ...user,
          role: ["moderator", "admin", "owner"].includes(user.role) ? user.role : "user",
          accountStatus: ["suspended", "permanently_banned"].includes(user.accountStatus) ? user.accountStatus : "active",
          countryCode: normalizeCountryCode(user.countryCode),
          preferences: userPreferences(user)
        }))
      };
      await this.persist(this.data);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      await this.persist(this.data);
    }
    return this;
  }

  async persist(data) {
    const temporary = `${this.filePath}.${process.pid}.tmp`;
    await writeFile(temporary, `${JSON.stringify(data, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
    await rename(temporary, this.filePath);
  }

  async mutate(callback) {
    const operation = async () => {
      const draft = structuredClone(this.data);
      const result = await callback(draft);
      this.data = draft;
      await this.persist(draft);
      return result;
    };
    const result = this.queue.then(operation, operation);
    this.queue = result.catch(() => {});
    return result;
  }

  async read(callback) {
    await this.queue;
    return callback(structuredClone(this.data));
  }
}

export class AccountService {
  constructor({ store, sendEmail, logEmailError = () => {}, logAuthEvent = () => {}, now = () => Date.now() }) {
    this.store = store;
    this.sendEmail = sendEmail;
    this.logEmailError = logEmailError;
    this.logAuthEvent = logAuthEvent;
    this.now = now;
  }

  reportEmailFailure(purpose, error) {
    this.logEmailError({ purpose, code: String(error?.code || "EMAIL_SEND_FAILED") });
  }

  async signup({ email: inputEmail, password, gender: inputGender, language: inputLanguage = "en" }) {
    const email = normalizeEmail(inputEmail);
    this.logAuthEvent({ event: "signup.request", emailNormalized: email !== String(inputEmail || "") });
    validateEmail(email);
    validatePassword(password);
    const gender = validateGender(inputGender);
    const language = LANGUAGES.has(inputLanguage) ? inputLanguage : "en";
    const passwordHash = await hashPassword(password);
    const now = this.now();
    const result = await this.store.mutate(database => {
      if (database.users.some(user => user.email === email)) throw new AccountError(409, ACCOUNT_ERRORS.accountExists, "ACCOUNT_EXISTS");
      database.pending = database.pending.filter(record => record.email !== email);
      const user = {
        id: randomUUID(),
        email,
        passwordHash,
        username: null,
        avatar: null,
        countryCode: null,
        gender,
        rating: STARTING_RATING,
        wins: 0,
        losses: 0,
        role: "user",
        accountStatus: "active",
        preferences: { premove: true, theme: "system", boardTheme: DEFAULT_BOARD_THEME, language, pieceAnimation: "fast" },
        createdAt: now,
        updatedAt: now
      };
      const session = createSessionRecord(user.id, false, now);
      database.users.push(user);
      database.sessions.push(session.record);
      return { user: publicUser(user), session };
    });
    try {
      await this.sendEmail({ to: email, purpose: "welcome", username: result.user.username || "player" });
      this.logAuthEvent({ event: "signup.welcome-email", delivered: true });
    } catch (error) {
      this.reportEmailFailure("welcome", error);
      this.logAuthEvent({ event: "signup.welcome-email", delivered: false, code: String(error?.code || "EMAIL_SEND_FAILED") });
    }
    this.logAuthEvent({ event: "signup.complete", created: true });
    return result;
  }

  async login({ email: inputEmail, password, remember = false }) {
    const email = normalizeEmail(inputEmail);
    this.logAuthEvent({ event: "login.request", emailNormalized: email !== String(inputEmail || "") });
    validateEmail(email);
    const now = this.now();
    try {
      return await this.store.mutate(async database => {
        const user = database.users.find(candidate => candidate.email === email);
        this.logAuthEvent({ event: "login.lookup", found: Boolean(user), storageAvailable: true });
        if (!user) throw new AccountError(404, ACCOUNT_ERRORS.accountMissing, "ACCOUNT_NOT_FOUND");
        const passwordValid = await passwordMatches(String(password || ""), user.passwordHash);
        this.logAuthEvent({ event: "login.password", matched: passwordValid });
        if (!passwordValid) throw new AccountError(401, ACCOUNT_ERRORS.invalidCredentials, "INVALID_CREDENTIALS");
        database.sessions = database.sessions.filter(session => session.expiresAt > now);
        const session = createSessionRecord(user.id, remember, now);
        database.sessions.push(session.record);
        this.logAuthEvent({ event: "login.complete", authenticated: true, remembered: Boolean(remember) });
        return { user: publicUser(user), session };
      });
    } catch (error) {
      if (error instanceof AccountError) throw error;
      this.logAuthEvent({ event: "login.lookup", found: false, storageAvailable: false, code: "ACCOUNT_STORE_ERROR" });
      throw new AccountError(503, ACCOUNT_ERRORS.signInUnavailable, "AUTH_SERVICE_UNAVAILABLE");
    }
  }

  async session(rawToken) {
    if (!rawToken) return null;
    const now = this.now();
    const tokenHash = hashToken(rawToken);
    if (typeof this.store.sessionUser === "function") {
      const user = await this.store.sessionUser(tokenHash, now);
      return user ? publicUser(user) : null;
    }
    return this.store.mutate(database => {
      database.sessions = database.sessions.filter(session => session.expiresAt > now);
      const session = database.sessions.find(candidate => safeHexEqual(candidate.tokenHash, tokenHash));
      if (!session) return null;
      const user = database.users.find(candidate => candidate.id === session.userId);
      if (!user) return null;
      session.lastSeenAt = now;
      return publicUser(user);
    });
  }

  async logout(rawToken) {
    if (!rawToken) return;
    const tokenHash = hashToken(rawToken);
    if (typeof this.store.deleteSession === "function") {
      await this.store.deleteSession(tokenHash);
      return;
    }
    await this.store.mutate(database => {
      database.sessions = database.sessions.filter(session => !safeHexEqual(session.tokenHash, tokenHash));
    });
  }

  async updateUsername(userId, input) {
    const user = await this.store.read(database => database.users.find(candidate => candidate.id === userId));
    if (!user) throw new AccountError(404, "Account not found.", "ACCOUNT_NOT_FOUND");
    const username = validateUsername(input, user.role, user.email);
    const now = this.now();
    return this.store.mutate(database => {
      if (database.users.some(user => user.id !== userId && user.username?.toLowerCase() === username.toLowerCase())) {
        throw new AccountError(409, "That username is already taken.", "USERNAME_TAKEN");
      }
      const user = database.users.find(candidate => candidate.id === userId);
      if (!user) throw new AccountError(404, "Account not found.", "ACCOUNT_NOT_FOUND");
      user.username = username;
      user.updatedAt = now;
      return publicUser(user);
    });
  }

  async updateAvatar(userId, dataUrl) {
    avatarBuffer(dataUrl);
    const now = this.now();
    return this.store.mutate(database => {
      const user = database.users.find(candidate => candidate.id === userId);
      if (!user) throw new AccountError(404, "Account not found.", "ACCOUNT_NOT_FOUND");
      user.avatar = dataUrl;
      user.updatedAt = now;
      return publicUser(user);
    });
  }

  async updatePreferences(userId, input = {}) {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new AccountError(400, "Invalid preferences.", "INVALID_PREFERENCES");
    if (Object.hasOwn(input, "premove") && typeof input.premove !== "boolean") throw new AccountError(400, "Premove must be on or off.", "INVALID_PREMOVE_PREFERENCE");
    if (Object.hasOwn(input, "theme") && !THEMES.has(input.theme)) throw new AccountError(400, "Choose a valid appearance theme.", "INVALID_THEME");
    if (Object.hasOwn(input, "boardTheme") && !BOARD_THEMES.has(input.boardTheme)) throw new AccountError(400, "Choose a valid chessboard theme.", "INVALID_BOARD_THEME");
    if (Object.hasOwn(input, "language") && !LANGUAGES.has(input.language)) throw new AccountError(400, "Choose a supported language.", "INVALID_LANGUAGE");
    if (Object.hasOwn(input, "pieceAnimation") && !PIECE_ANIMATIONS.has(input.pieceAnimation)) throw new AccountError(400, "Choose a valid piece animation.", "INVALID_PIECE_ANIMATION");
    const NOTIF_KEYS = ["notifFriendRequests", "notifGameInvites", "notifLessonReminders", "notifRatingUpdates"];
    for (const key of NOTIF_KEYS) {
      if (Object.hasOwn(input, key) && typeof input[key] !== "boolean") throw new AccountError(400, `${key} must be on or off.`, "INVALID_NOTIFICATION_PREFERENCE");
    }
    return this.store.mutate(database => {
      const user = database.users.find(candidate => candidate.id === userId);
      if (!user) throw new AccountError(404, "Account not found.", "ACCOUNT_NOT_FOUND");
      user.preferences = {
        ...userPreferences(user),
        ...(typeof input.premove === "boolean" ? { premove: input.premove } : {}),
        ...(THEMES.has(input.theme) ? { theme: input.theme } : {}),
        ...(BOARD_THEMES.has(input.boardTheme) ? { boardTheme: input.boardTheme } : {}),
        ...(LANGUAGES.has(input.language) ? { language: input.language } : {}),
        ...(PIECE_ANIMATIONS.has(input.pieceAnimation) ? { pieceAnimation: input.pieceAnimation } : {}),
        ...(typeof input.notifFriendRequests === "boolean" ? { notifFriendRequests: input.notifFriendRequests } : {}),
        ...(typeof input.notifGameInvites === "boolean" ? { notifGameInvites: input.notifGameInvites } : {}),
        ...(typeof input.notifLessonReminders === "boolean" ? { notifLessonReminders: input.notifLessonReminders } : {}),
        ...(typeof input.notifRatingUpdates === "boolean" ? { notifRatingUpdates: input.notifRatingUpdates } : {})
      };
      user.updatedAt = this.now();
      return { user: publicUser(user) };
    });
  }

  async updateGender(userId, inputGender) {
    const gender = validateGender(inputGender);
    return this.store.mutate(database => {
      const user = database.users.find(candidate => candidate.id === userId);
      if (!user) throw new AccountError(404, "Account not found.", "ACCOUNT_NOT_FOUND");
      user.gender = gender;
      user.updatedAt = this.now();
      return { user: publicUser(user) };
    });
  }

  async updateCountry(userId, inputCountryCode) {
    const raw = String(inputCountryCode || "").trim();
    const countryCode = raw ? normalizeCountryCode(raw) : null;
    if (raw && !countryCode) throw new AccountError(400, "Choose a valid country.", "INVALID_COUNTRY");
    return this.store.mutate(database => {
      const user = database.users.find(candidate => candidate.id === userId);
      if (!user) throw new AccountError(404, "Account not found.", "ACCOUNT_NOT_FOUND");
      user.countryCode = countryCode;
      user.updatedAt = this.now();
      return { user: publicUser(user) };
    });
  }

  async createReport(reporterId, { targetUserId, gameId = null, category = "other", details = "", metadata = {} } = {}) {
    const allowedCategories = new Set(["harassment", "username", "cheating", "other"]);
    const normalizedCategory = allowedCategories.has(category) ? category : "other";
    const now = this.now();
    return this.store.mutate(database => {
      database.reports ||= [];
      const reporter = database.users.find(user => user.id === reporterId);
      const target = database.users.find(user => user.id === targetUserId);
      if (!reporter || !target || reporter.id === target.id) {
        throw new AccountError(404, "Player could not be reported.", "REPORT_TARGET_NOT_FOUND");
      }
      const report = {
        id: randomUUID(), reporterId, targetUserId,
        gameId: gameId || null, category: normalizedCategory,
        details: String(details || "").trim().slice(0, 1000) || null,
        status: "open", metadata: metadata && typeof metadata === "object" ? structuredClone(metadata) : {},
        createdAt: now, updatedAt: now
      };
      database.reports.push(report);
      return { id: report.id, status: report.status };
    });
  }

  async recordGame(input) {
    if (!input?.id || !input.players?.w?.id || !input.players?.b?.id || input.status === "active") {
      throw new AccountError(400, "Completed game data is invalid.", "INVALID_GAME_RECORD");
    }
    const now = this.now();
    return this.store.mutate(database => {
      database.games ||= [];
      const existing = database.games.find(game => game.id === input.id);
      if (existing) return { recorded: false, ratingResults: ratingResultsForRecord(existing) };
      const white = database.users.find(user => user.id === input.players.w.id);
      const black = database.users.find(user => user.id === input.players.b.id);
      if (!white || !black) throw new AccountError(404, "A game participant account was not found.", "GAME_PLAYER_NOT_FOUND");
      const moves = (Array.isArray(input.moves) ? input.moves : []).map(move => ({
        from: { row: Number(move.from?.row), col: Number(move.from?.col) },
        to: { row: Number(move.to?.row), col: Number(move.to?.col) },
        promotion: move.promotion || null
      }));
      const record = {
        id: input.id,
        players: {
          w: { id: white.id, username: String(white.username || "").toLowerCase(), countryCode: normalizeCountryCode(white.countryCode), rating: storedRating(input.players.w.rating, storedRating(white.rating)) },
          b: { id: black.id, username: String(black.username || "").toLowerCase(), countryCode: normalizeCountryCode(black.countryCode), rating: storedRating(input.players.b.rating, storedRating(black.rating)) }
        },
        minutes: Number(input.minutes) || 5,
        mode: input.mode === "call" ? "call" : "chat",
        rated: input.rated !== false,
        source: input.source === "challenge" ? "challenge" : "matchmaking",
        status: String(input.status),
        winner: input.winner === "w" || input.winner === "b" ? input.winner : null,
        moves,
        clocks: {
          w: Math.max(0, Number(input.clocks?.w) || 0),
          b: Math.max(0, Number(input.clocks?.b) || 0)
        },
        createdAt: Number(input.createdAt) || now,
        completedAt: Number(input.completedAt) || now
      };
      record.ratingChanges = { w: 0, b: 0 };
      if (record.rated) {
        const whiteRating = storedRating(white.rating);
        const blackRating = storedRating(black.rating);
        const whiteScore = record.winner === "w" ? 1 : record.winner === "b" ? 0 : .5;
        const expectedWhite = 1 / (1 + 10 ** ((blackRating - whiteRating) / 400));
        const whiteChange = Math.round(24 * (whiteScore - expectedWhite));
        const nextWhiteRating = Math.max(MINIMUM_RATING, whiteRating + whiteChange);
        const nextBlackRating = Math.max(MINIMUM_RATING, blackRating - whiteChange);
        record.players.w.rating = whiteRating;
        record.players.b.rating = blackRating;
        record.ratingChanges = { w: nextWhiteRating - whiteRating, b: nextBlackRating - blackRating };
        white.rating = nextWhiteRating;
        black.rating = nextBlackRating;
      }
      database.games.push(record);
      database.games.sort((left, right) => right.completedAt - left.completedAt);
      database.games = database.games.slice(0, 1000);
      if (record.winner) {
        const winner = record.winner === "w" ? white : black;
        const loser = record.winner === "w" ? black : white;
        winner.wins = (Number(winner.wins) || 0) + 1;
        loser.losses = (Number(loser.losses) || 0) + 1;
        winner.updatedAt = record.completedAt;
        loser.updatedAt = record.completedAt;
      }
      return { recorded: true, ratingResults: ratingResultsForRecord(record) };
    });
  }

  async recordPracticeGame(userId, input = {}) {
    const bot = input.bot || {};
    const color = input.playerColor === "b" ? "b" : "w";
    const moves = Array.isArray(input.moves) ? input.moves.slice(0, 1000) : [];
    const minutes = 60;
    const replay = createGame(minutes);
    for (const move of moves) {
      if (!playMove(replay, move)) throw new AccountError(400, "Practice game contains an illegal move.", "INVALID_PRACTICE_GAME");
    }
    replay.status = ["active", "checkmate", "stalemate", "draw", "resigned"].includes(input.status)
      ? input.status : replay.status;
    replay.winner = replay.status !== "active" && (input.winner === "w" || input.winner === "b") ? input.winner : null;
    const now = this.now();
    return this.store.mutate(database => {
      const user = database.users.find(candidate => candidate.id === userId);
      if (!user) throw new AccountError(404, "Account not found.", "ACCOUNT_NOT_FOUND");
      database.practiceGames ||= [];
      const existing = input.id && database.practiceGames.find(game => game.id === input.id && game.userId === userId);
      if (existing) return { game: existing };
      const record = {
        id: input.id || randomUUID(), userId, playerColor: color,
        bot: {
          id: String(bot.id || "club"), name: String(bot.name || "Club Bot").slice(0, 40),
          level: String(bot.level || "Intermediate").slice(0, 30), elo: String(bot.elo || "1200").slice(0, 12)
        },
        minutes: null,
        noTimer: true,
        assistance: {
          showLegal: input.assistance?.showLegal !== false,
          allowUndo: input.assistance?.allowUndo !== false,
          coachHints: Boolean(input.assistance?.coachHints)
        },
        status: replay.status,
        winner: replay.winner,
        moves: replay.history.map(move => ({ from: move.from, to: move.to, promotion: move.promotion || null })),
        clocks: structuredClone(input.clocks || replay.clocks),
        createdAt: Number(input.createdAt) || now,
        completedAt: Number(input.completedAt) || now
      };
      database.practiceGames.unshift(record);
      database.practiceGames = database.practiceGames.slice(0, 500);
      return { game: structuredClone(record) };
    });
  }

  async listPracticeGames(userId, limit = 20) {
    return readCollections(this.store, ["practiceGames"], database => ({
      games: (database.practiceGames || []).filter(game => game.userId === userId)
        .slice(0, Math.max(1, Math.min(100, Number(limit) || 20)))
        .map(game => ({
          id: game.id, bot: game.bot, playerColor: game.playerColor, minutes: game.minutes,
          noTimer: game.noTimer, status: game.status, winner: game.winner,
          result: game.winner == null ? "draw" : game.winner === game.playerColor ? "win" : "loss",
          moveCount: Math.ceil(game.moves.length / 2), completedAt: game.completedAt
        }))
    }));
  }

  async getPracticeGame(userId, gameId) {
    return readCollections(this.store, ["practiceGames"], database => {
      const game = (database.practiceGames || []).find(candidate => candidate.id === gameId && candidate.userId === userId);
      if (!game) throw new AccountError(404, "Practice game not found.", "PRACTICE_GAME_NOT_FOUND");
      return { game: structuredClone(game) };
    });
  }

  async listGames(userId, limit = 30) {
    return readCollections(this.store, ["users", "games"], database => {
      database.games ||= [];
      const user = database.users.find(candidate => candidate.id === userId);
      if (!user) throw new AccountError(404, "Account not found.", "ACCOUNT_NOT_FOUND");
      const safeLimit = Math.max(1, Math.min(100, Number(limit) || 30));
      const games = database.games
        .map(record => gameForUser(record, userId, database))
        .filter(Boolean)
        .sort((left, right) => right.completedAt - left.completedAt)
        .slice(0, safeLimit);
      return { games, stats: { wins: Number(user.wins) || 0, losses: Number(user.losses) || 0, rating: storedRating(user.rating) } };
    });
  }

  async getGame(userId, gameId) {
    return readCollections(this.store, ["users", "games"], database => {
      database.games ||= [];
      const record = database.games.find(candidate => candidate.id === gameId);
      const game = record ? gameForUser(record, userId, database, true) : null;
      if (!game) throw new AccountError(404, "Saved game not found.", "GAME_NOT_FOUND");
      return game;
    });
  }

  async getGameForViewer(viewerId, gameId) {
    return readCollections(this.store, ["users", "games"], database => {
      database.games ||= [];
      const record = database.games.find(candidate => candidate.id === gameId);
      if (!record) throw new AccountError(404, "Saved game not found.", "GAME_NOT_FOUND");
      if (record.status === "active") throw new AccountError(400, "Cannot review an in-progress game.", "GAME_NOT_COMPLETE");
      const viewerColor = record.players.w.id === viewerId ? "w" : record.players.b.id === viewerId ? "b" : null;
      if (viewerColor) return gameForUser(record, viewerId, database, true);
      const viewer = database.users.find(user => user.id === viewerId);
      const isAdmin = ["admin", "owner"].includes(viewer?.role);
      if (!isAdmin) throw new AccountError(403, "You do not have access to this game.", "GAME_ACCESS_DENIED");
      const white = database.users.find(user => user.id === record.players.w.id);
      const black = database.users.find(user => user.id === record.players.b.id);
      return {
        id: record.id,
        playerColor: null,
        opponent: { username: "Game viewer", avatar: null, countryCode: null, rating: 0, role: "user" },
        minutes: record.minutes,
        mode: record.mode,
        rated: record.rated !== false,
        status: record.status,
        winner: record.winner,
        result: record.winner == null ? "draw" : "win",
        moveCount: Math.ceil((record.moves?.length || 0) / 2),
        plies: record.moves?.length || 0,
        completedAt: record.completedAt,
        moves: structuredClone(record.moves || []),
        clocks: structuredClone(record.clocks || {}),
        whitePlayer: { id: record.players.w.id, username: String(white?.username || record.players.w.username || "Player"), avatar: white?.avatar || null, countryCode: normalizeCountryCode(white?.countryCode || record.players.w.countryCode), rating: storedRating(white?.rating || record.players.w.rating) },
        blackPlayer: { id: record.players.b.id, username: String(black?.username || record.players.b.username || "Player"), avatar: black?.avatar || null, countryCode: normalizeCountryCode(black?.countryCode || record.players.b.countryCode), rating: storedRating(black?.rating || record.players.b.rating) }
      };
    });
  }

  async requestPasswordReset(inputEmail) {
    const email = normalizeEmail(inputEmail);
    this.logAuthEvent({ event: "password-reset.request", emailNormalized: email !== String(inputEmail || "") });
    if (!EMAIL_PATTERN.test(email)) {
      this.logAuthEvent({ event: "password-reset.lookup", found: false, validEmail: false });
      return { accepted: true, retryAfter: Math.ceil(CODE_COOLDOWN_MS / 1000) };
    }
    const now = this.now();
    return this.store.mutate(async database => {
      const user = database.users.find(candidate => candidate.email === email);
      this.logAuthEvent({ event: "password-reset.lookup", found: Boolean(user), validEmail: true });
      if (!user) return { accepted: true, retryAfter: Math.ceil(CODE_COOLDOWN_MS / 1000) };
      const recent = database.resets.find(record => record.email === email && record.expiresAt > now);
      if (recent?.codeHash && now - recent.lastSentAt < CODE_COOLDOWN_MS) {
        this.logAuthEvent({ event: "password-reset.cooldown", active: true });
        return { accepted: true, retryAfter: Math.ceil((CODE_COOLDOWN_MS - (now - recent.lastSentAt)) / 1000) };
      }
      const challenge = newCodeChallenge(email, now, recent);
      try {
        await this.sendEmail({ to: email, code: challenge.code, purpose: "reset-password" });
        this.logAuthEvent({ event: "password-reset.email", delivered: true });
      } catch (error) {
        this.reportEmailFailure("reset-password", error);
        this.logAuthEvent({ event: "password-reset.email", delivered: false, code: String(error?.code || "EMAIL_SEND_FAILED") });
        throw new AccountError(503, "Could not send password reset email. Please try again.", "EMAIL_SEND_FAILED");
      }
      database.resets = database.resets.filter(record => record.email !== email);
      database.resets.push(challenge.record);
      this.logAuthEvent({ event: "password-reset.record", created: true, codeHashed: true });
      return { accepted: true, retryAfter: Math.ceil(CODE_COOLDOWN_MS / 1000) };
    });
  }

  async verifyPasswordReset({ email: inputEmail, code }) {
    const email = normalizeEmail(inputEmail);
    const now = this.now();
    const result = await this.store.mutate(database => {
      const record = database.resets.find(candidate => candidate.email === email);
      const problem = verifyCodeRecord(record, code, now);
      if (problem) {
        if (["TOO_MANY_ATTEMPTS", "CODE_EXPIRED"].includes(problem.code)) {
          database.resets = database.resets.filter(candidate => candidate.email !== email);
        }
        return { problem };
      }
      return { proof: issueProof(record, now), expiresAt: record.expiresAt };
    });
    if (result.problem) throw new AccountError(result.problem.status, result.problem.message, result.problem.code);
    return { proof: result.proof, expiresIn: Math.max(1, Math.ceil((result.expiresAt - now) / 1000)) };
  }

  async completePasswordReset({ email: inputEmail, proof, password }) {
    const email = normalizeEmail(inputEmail);
    validatePassword(password);
    const passwordHash = await hashPassword(password);
    const now = this.now();
    const result = await this.store.mutate(database => {
      const record = database.resets.find(candidate => candidate.email === email);
      const problem = verifyProofRecord(record, proof, now);
      if (problem) return { problem };
      const user = database.users.find(candidate => candidate.email === email);
      if (user) {
        user.passwordHash = passwordHash;
        user.updatedAt = now;
        database.sessions = database.sessions.filter(session => session.userId !== user.id);
      }
      database.resets = database.resets.filter(candidate => candidate.email !== email);
      return { success: true };
    });
    if (result.problem) throw new AccountError(result.problem.status, result.problem.message, result.problem.code);
    return result;
  }

  async resetPassword({ email, code, password }) {
    validatePassword(password);
    const verified = await this.verifyPasswordReset({ email, code });
    return this.completePasswordReset({ email, proof: verified.proof, password });
  }

  async requestPasswordChange(userId, currentPassword = null) {
    const now = this.now();
    return this.store.mutate(async database => {
      const user = database.users.find(candidate => candidate.id === userId);
      if (!user) throw new AccountError(404, "Account not found.", "ACCOUNT_NOT_FOUND");
      const recent = database.passwordChanges.find(record => record.userId === userId && record.expiresAt > now);
      if (!recent && !await passwordMatches(String(currentPassword || ""), user.passwordHash)) {
        throw new AccountError(401, "Current password is incorrect.", "INVALID_CURRENT_PASSWORD");
      }
      if (recent?.codeHash && now - recent.lastSentAt < CODE_COOLDOWN_MS) {
        throw new AccountError(429, "Please wait before requesting another code.", "CODE_COOLDOWN", { retryAfter: Math.ceil((CODE_COOLDOWN_MS - (now - recent.lastSentAt)) / 1000) });
      }
      const challenge = newCodeChallenge(user.email, now, recent);
      try {
        await this.sendEmail({ to: user.email, code: challenge.code, purpose: "change-password" });
      } catch (error) {
        this.reportEmailFailure("change-password", error);
        throw new AccountError(503, "Could not send email. Please try again later.", "EMAIL_SEND_FAILED");
      }
      database.passwordChanges = database.passwordChanges.filter(record => record.userId !== userId);
      database.passwordChanges.push({ ...challenge.record, userId });
      return { accepted: true, retryAfter: Math.ceil(CODE_COOLDOWN_MS / 1000) };
    });
  }

  async verifyPasswordChange({ userId, code }) {
    const now = this.now();
    const result = await this.store.mutate(database => {
      const record = database.passwordChanges.find(candidate => candidate.userId === userId);
      const problem = verifyCodeRecord(record, code, now);
      if (problem) {
        if (["TOO_MANY_ATTEMPTS", "CODE_EXPIRED"].includes(problem.code)) {
          database.passwordChanges = database.passwordChanges.filter(candidate => candidate.userId !== userId);
        }
        return { problem };
      }
      return { proof: issueProof(record, now), expiresAt: record.expiresAt };
    });
    if (result.problem) throw new AccountError(result.problem.status, result.problem.message, result.problem.code);
    return { proof: result.proof, expiresIn: Math.max(1, Math.ceil((result.expiresAt - now) / 1000)) };
  }

  async completePasswordChange({ userId, rawToken, proof, password }) {
    validatePassword(password);
    const passwordHash = await hashPassword(password);
    const now = this.now();
    const currentTokenHash = rawToken ? hashToken(rawToken) : null;
    const result = await this.store.mutate(database => {
      const record = database.passwordChanges.find(candidate => candidate.userId === userId);
      const problem = verifyProofRecord(record, proof, now);
      if (problem) return { problem };
      const user = database.users.find(candidate => candidate.id === userId);
      if (!user) return { problem: { status: 404, message: "Account not found.", code: "ACCOUNT_NOT_FOUND" } };
      user.passwordHash = passwordHash;
      user.updatedAt = now;
      database.sessions = database.sessions.filter(session => session.userId !== userId || (currentTokenHash && safeHexEqual(session.tokenHash, currentTokenHash)));
      database.passwordChanges = database.passwordChanges.filter(candidate => candidate.userId !== userId);
      return { success: true };
    });
    if (result.problem) throw new AccountError(result.problem.status, result.problem.message, result.problem.code);
    return result;
  }

  async oauthLogin({ provider, providerUserId, email, remember = false }) {
    const now = this.now();
    const allowed = ["google"];
    if (!allowed.includes(provider)) throw new AccountError(400, "Unsupported authentication provider.", "INVALID_PROVIDER");
    if (!providerUserId) throw new AccountError(400, "Provider identity is required.", "INVALID_CREDENTIALS");
    const normalizedEmail = email ? normalizeEmail(email) : null;

    const result = await this.store.mutate(database => {
      const existingProvider = (database.identityProviders || []).find(
        p => p.provider === provider && p.providerUserId === providerUserId
      );
      if (existingProvider) {
        const user = database.users.find(u => u.id === existingProvider.userId);
        if (!user) throw new AccountError(404, "Account not found.", "ACCOUNT_NOT_FOUND");
        const session = createSessionRecord(user.id, remember, now);
        database.sessions.push(session.record);
        return { user: publicUser(user), session };
      }

      if (normalizedEmail) {
        const userByEmail = database.users.find(u => u.email === normalizedEmail);
        if (userByEmail) {
          const linkRecord = {
            id: randomUUID(), userId: userByEmail.id, provider, providerUserId,
            email: normalizedEmail, createdAt: now, updatedAt: now
          };
          database.identityProviders = database.identityProviders || [];
          database.identityProviders.push(linkRecord);
          const session = createSessionRecord(userByEmail.id, remember, now);
          database.sessions.push(session.record);
          return { user: publicUser(userByEmail), session };
        }
      }

      const localPart = (normalizedEmail || "").split("@")[0].replace(/[^a-zA-Z0-9_]/g, "").toLowerCase();
      const generatedUsername = localPart.length > 2 ? localPart : null;
      const newUser = {
        id: randomUUID(), email: normalizedEmail || `${provider}_${providerUserId}@boardcalls.internal`,
        passwordHash: null, username: generatedUsername, avatar: null, countryCode: null,
        gender: null, rating: STARTING_RATING, wins: 0, losses: 0, role: "user",
        accountStatus: "active", preferences: { premove: true, theme: "system", boardTheme: DEFAULT_BOARD_THEME, language: "en", pieceAnimation: "fast" },
        createdAt: now, updatedAt: now
      };
      database.users.push(newUser);
      const linkRecord = {
        id: randomUUID(), userId: newUser.id, provider, providerUserId,
        email: normalizedEmail, createdAt: now, updatedAt: now
      };
      database.identityProviders = database.identityProviders || [];
      database.identityProviders.push(linkRecord);
      const session = createSessionRecord(newUser.id, remember, now);
      database.sessions.push(session.record);
      const pendingIndex = database.pending.findIndex(p => p.email === normalizedEmail);
      if (pendingIndex >= 0) database.pending.splice(pendingIndex, 1);
      return { user: publicUser(newUser), session };
    });

    return result;
  }

  async getLinkedProviders(userId) {
    const database = await this.store.read(db => db);
    const providers = (database.identityProviders || []).filter(p => p.userId === userId);
    return providers.map(p => ({ provider: p.provider, email: p.email, createdAt: p.createdAt }));
  }

  async findUserByProvider(provider, providerUserId) {
    const database = await this.store.read(db => db);
    const link = (database.identityProviders || []).find(
      p => p.provider === provider && p.providerUserId === providerUserId
    );
    if (!link) return null;
    return database.users.find(u => u.id === link.userId) || null;
  }

  async findUserByEmail(email) {
    if (!email) return null;
    const normalized = normalizeEmail(email);
    const database = await this.store.read(db => db);
    return database.users.find(u => u.email === normalized) || null;
  }

  async createSession(userId, remember) {
    const now = this.now();
    return this.store.mutate(database => {
      const user = database.users.find(u => u.id === userId);
      if (!user) throw new AccountError(404, "Account not found.", "ACCOUNT_NOT_FOUND");
      const session = createSessionRecord(userId, Boolean(remember), now);
      database.sessions.push(session.record);
      return session;
    });
  }

  async unlinkProvider(userId, provider) {
    const result = await this.store.mutate(database => {
      const user = database.users.find(u => u.id === userId);
      if (!user) throw new AccountError(404, "Account not found.", "ACCOUNT_NOT_FOUND");
      const hasPassword = user.passwordHash && user.passwordHash.length > 0;
      const providerCount = (database.identityProviders || []).filter(p => p.userId === userId).length;
      const targetProvider = (database.identityProviders || []).find(
        p => p.userId === userId && p.provider === provider
      );
      if (!targetProvider) throw new AccountError(404, "Provider not linked to this account.", "PROVIDER_NOT_FOUND");
      if (!hasPassword && providerCount <= 1) {
        throw new AccountError(400, "Cannot remove the only sign-in method. Add a password or another provider first.", "LAST_AUTH_METHOD");
      }
      database.identityProviders = (database.identityProviders || []).filter(
        p => !(p.userId === userId && p.provider === provider)
      );
      return { removed: provider };
    });
    return result;
  }

  async exchangeNativeOauth({ token, remember = false }) {
    const now = this.now();
    const tokenHash = hashToken(token);
    return this.store.mutate(database => {
      const pending = (database.oauthPending || []).find(p => p.tokenHash === tokenHash);
      if (!pending) throw new AccountError(404, "Auth session not found.", "AUTH_NOT_FOUND");
      if (pending.expiresAt < now) throw new AccountError(410, "Auth session expired.", "AUTH_EXPIRED");

      const existingProvider = (database.identityProviders || []).find(
        p => p.provider === pending.provider && p.providerUserId === pending.providerUserId
      );
      if (existingProvider) {
        const user = database.users.find(u => u.id === existingProvider.userId);
        if (!user) throw new AccountError(404, "Account not found.", "ACCOUNT_NOT_FOUND");
        const session = createSessionRecord(user.id, Boolean(remember), now);
        database.sessions.push(session.record);
        database.oauthPending = (database.oauthPending || []).filter(p => p.tokenHash !== tokenHash);
        return { user: publicUser(user), session };
      }

      if (pending.email) {
        const userByEmail = database.users.find(u => u.email === pending.email);
        if (userByEmail) {
          database.oauthPending = (database.oauthPending || []).filter(p => p.tokenHash !== tokenHash);
          return { needsAccountLinking: true, email: pending.email };
        }
      }

      return { needsOnboarding: true, onboardingToken: token };
    });
  }

  async changePassword({ userId, rawToken, code, password }) {
    validatePassword(password);
    const verified = await this.verifyPasswordChange({ userId, code });
    return this.completePasswordChange({ userId, rawToken, proof: verified.proof, password });
  }

  async storePendingOauth({ provider, providerUserId, email }) {
    const now = this.now();
    const token = randomBytes(32).toString("base64url");
    const tokenHash = hashToken(token);
    const expiresAt = now + 15 * 60 * 1000;
    const record = {
      id: randomUUID(), provider, providerUserId, email: email || null,
      tokenHash, createdAt: now, expiresAt
    };
    await this.store.mutate(database => {
      database.oauthPending = database.oauthPending || [];
      database.oauthPending = database.oauthPending.filter(p => p.expiresAt > now);
      database.oauthPending.push(record);
    });
    return { token, expiresAt };
  }

  async getPendingOauth(token) {
    const now = this.now();
    const tokenHash = hashToken(token);
    const database = await this.store.read(db => db);
    const pending = (database.oauthPending || []).find(p => p.tokenHash === tokenHash);
    if (!pending) throw new AccountError(404, "Onboarding session not found or expired.", "ONBOARDING_NOT_FOUND");
    if (pending.expiresAt < now) throw new AccountError(410, "Onboarding session expired. Please sign in with Google again.", "ONBOARDING_EXPIRED");
    return { provider: pending.provider, providerUserId: pending.providerUserId, email: pending.email };
  }

  async deletePendingOauth(token) {
    const tokenHash = hashToken(token);
    await this.store.mutate(database => {
      database.oauthPending = (database.oauthPending || []).filter(p => p.tokenHash !== tokenHash);
    });
  }

  async completeOauthSignup({ token, username, gender, remember = false }) {
    const now = this.now();
    const tokenHash = hashToken(token);

    return this.store.mutate(database => {
      const pending = (database.oauthPending || []).find(p => p.tokenHash === tokenHash);
      if (!pending) throw new AccountError(404, "Onboarding session not found. Please sign in with Google again.", "ONBOARDING_NOT_FOUND");
      if (pending.expiresAt < now) throw new AccountError(410, "Onboarding session expired. Please sign in with Google again.", "ONBOARDING_EXPIRED");

      const normalizedEmail = pending.email || `${pending.provider}_${pending.providerUserId}@boardcalls.internal`;

      if (normalizedEmail && database.users.some(u => u.email === normalizedEmail)) {
        database.oauthPending = (database.oauthPending || []).filter(p => p.tokenHash !== tokenHash);
        throw new AccountError(409, "An account with this email already exists. Please log in and link your Google account.", "ACCOUNT_EXISTS");
      }

      const name = String(username || "").trim().toLowerCase();
      const valid = validateUsername(name, null, normalizedEmail);
      const allowed = /^[a-zA-Z0-9_.]+$/.test(name);
      const letters = (name.match(/[a-z]/gi) || []).length;
      const adjacency = /\._|_\./.test(name);
      const { BLOCKED_NAMES } = { BLOCKED_NAMES: ["admin", "moderator", "idiot", "nazi", "racist", "fuck", "shit"] };
      const offensive = BLOCKED_NAMES.some(word => name.toLowerCase().includes(word));
      if (typeof name !== "string" || name.length < 3 || name.length > 20
        || letters < 3 || /^\d+$/.test(name) || adjacency || !allowed || offensive) {
        database.oauthPending = (database.oauthPending || []).filter(p => p.tokenHash !== tokenHash);
        throw new AccountError(400, "Invalid username. Please check the rules and try again.", "INVALID_USERNAME");
      }
      if (database.users.some(u => u.username?.toLowerCase() === name)) {
        throw new AccountError(409, "This username is already taken. Please choose another.", "USERNAME_TAKEN");
      }

      const selectedGender = String(gender || "").toLowerCase();
      if (!["male", "female"].includes(selectedGender)) {
        throw new AccountError(400, "Choose Male or Female.", "INVALID_GENDER");
      }

      const user = {
        id: randomUUID(), email: normalizedEmail, passwordHash: null,
        username: name, avatar: null, countryCode: null, gender: selectedGender,
        rating: STARTING_RATING, wins: 0, losses: 0, role: "user",
        accountStatus: "active",
        preferences: { premove: true, theme: "system", boardTheme: DEFAULT_BOARD_THEME, language: "en", pieceAnimation: "fast" },
        createdAt: now, updatedAt: now
      };
      database.users.push(user);

      const linkRecord = {
        id: randomUUID(), userId: user.id, provider: pending.provider,
        providerUserId: pending.providerUserId, email: pending.email || null,
        createdAt: now, updatedAt: now
      };
      database.identityProviders = database.identityProviders || [];
      database.identityProviders.push(linkRecord);

      const session = createSessionRecord(user.id, Boolean(remember), now);
      database.sessions.push(session.record);

      const pendingIndex = database.pending.findIndex(p => p.email === normalizedEmail);
      if (pendingIndex >= 0) database.pending.splice(pendingIndex, 1);

      database.oauthPending = (database.oauthPending || []).filter(p => p.tokenHash !== tokenHash);

      return { user: publicUser(user), session };
    });
  }

  async checkUsername(username) {
    const name = String(username || "").trim().toLowerCase();
    if (!name) return { available: false, error: "Enter a username." };
    const database = await this.store.read(db => db);
    const taken = database.users.some(u => u.username?.toLowerCase() === name);
    return { available: !taken, error: taken ? "Username already taken." : null };
  }
}

export function sessionCookie(token, { maxAge = null, secure = false } = {}) {
  const parts = [`bc_session=${encodeURIComponent(token)}`, "Path=/", "HttpOnly", "SameSite=Lax"];
  if (secure) parts.push("Secure");
  if (Number.isInteger(maxAge)) parts.push(`Max-Age=${maxAge}`);
  return parts.join("; ");
}

export function clearSessionCookie({ secure = false } = {}) {
  return sessionCookie("", { maxAge: 0, secure });
}
