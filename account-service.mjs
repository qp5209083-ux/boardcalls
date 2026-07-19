import { createHash, randomBytes, randomInt, randomUUID, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

const scrypt = promisify(scryptCallback);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_PATTERN = /^[a-zA-Z0-9_.]+$/;
const BLOCKED_NAMES = ["admin", "moderator", "idiot", "nazi", "racist", "fuck", "shit"];
const CODE_TTL_MS = 10 * 60 * 1000;
const CODE_COOLDOWN_MS = 60 * 1000;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const REMEMBERED_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_CODE_ATTEMPTS = 5;
const MAX_AVATAR_BYTES = 350_000;

export const ACCOUNT_ERRORS = {
  accountExists: "An account with this email already exists. Please log in instead.",
  accountMissing: "No account found with this email. Please create an account first.",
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

function emptyDatabase() {
  return { version: 3, users: [], pending: [], sessions: [], resets: [], passwordChanges: [], friendships: [], games: [] };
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

export function validateUsername(username) {
  const name = String(username || "").trim();
  const letters = (name.match(/[a-z]/gi) || []).length;
  const blocked = BLOCKED_NAMES.some(word => name.toLowerCase().includes(word));
  const valid = name.length >= 3 && name.length <= 20 && letters >= 3 && !/^\d+$/.test(name)
    && !/\._|_\./.test(name) && USERNAME_PATTERN.test(name) && !blocked;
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

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    avatar: user.avatar || null,
    rating: user.rating,
    wins: user.wins,
    losses: user.losses,
    createdAt: user.createdAt
  };
}

function publicFriend(user, database, now) {
  const online = database.sessions.some(session =>
    session.userId === user.id && session.expiresAt > now && session.lastSeenAt > now - 5 * 60 * 1000
  );
  return {
    id: user.id,
    username: user.username,
    avatar: user.avatar || null,
    rating: Number(user.rating) || 1200,
    online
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
      rating: Number(savedOpponent.rating) || Number(currentOpponent?.rating) || 1200
    },
    minutes: record.minutes,
    mode: record.mode,
    status: record.status,
    winner: record.winner,
    result,
    moveCount: Math.ceil(record.moves.length / 2),
    plies: record.moves.length,
    completedAt: record.completedAt,
    ...(includeMoves ? { moves: structuredClone(record.moves), clocks: structuredClone(record.clocks) } : {})
  };
}

function newCodeChallenge(email, now) {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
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
  if (!record) return { status: 400, message: "Verification code is incorrect.", code: "INVALID_CODE" };
  if (record.attempts >= MAX_CODE_ATTEMPTS) return { status: 429, message: "Too many attempts. Please request a new code.", code: "TOO_MANY_ATTEMPTS" };
  if (record.expiresAt <= now) return { status: 410, message: "Verification code expired. Please request a new code.", code: "CODE_EXPIRED" };
  const candidate = hashToken(`${record.codeSalt}:${String(code || "").trim()}`);
  if (!safeHexEqual(candidate, record.codeHash)) return { status: 400, message: "Verification code is incorrect.", code: "INVALID_CODE" };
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
    this.data = emptyDatabase();
    this.queue = Promise.resolve();
  }

  async initialize() {
    await mkdir(this.dataDir, { recursive: true });
    try {
      const saved = JSON.parse(await readFile(this.filePath, "utf8"));
      this.data = {
        ...emptyDatabase(),
        ...saved,
        version: 3,
        friendships: Array.isArray(saved.friendships) ? saved.friendships : [],
        games: Array.isArray(saved.games) ? saved.games : []
      };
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
  constructor({ store, sendEmail, now = () => Date.now() }) {
    this.store = store;
    this.sendEmail = sendEmail;
    this.now = now;
  }

  async signup({ email: inputEmail, password }) {
    const email = normalizeEmail(inputEmail);
    validateEmail(email);
    validatePassword(password);
    const passwordHash = await hashPassword(password);
    const now = this.now();
    return this.store.mutate(database => {
      if (database.users.some(user => user.email === email)) throw new AccountError(409, ACCOUNT_ERRORS.accountExists, "ACCOUNT_EXISTS");
      database.pending = database.pending.filter(record => record.email !== email);
      const user = {
        id: randomUUID(),
        email,
        passwordHash,
        username: null,
        avatar: null,
        rating: 1200,
        wins: 0,
        losses: 0,
        createdAt: now,
        updatedAt: now
      };
      const session = createSessionRecord(user.id, false, now);
      database.users.push(user);
      database.sessions.push(session.record);
      return { user: publicUser(user), session };
    });
  }

  async login({ email: inputEmail, password, remember = false }) {
    const email = normalizeEmail(inputEmail);
    validateEmail(email);
    const now = this.now();
    return this.store.mutate(async database => {
      const user = database.users.find(candidate => candidate.email === email);
      if (!user) throw new AccountError(404, ACCOUNT_ERRORS.accountMissing, "ACCOUNT_NOT_FOUND");
      if (!await passwordMatches(String(password || ""), user.passwordHash)) throw new AccountError(401, "Email or password is incorrect.", "INVALID_CREDENTIALS");
      database.sessions = database.sessions.filter(session => session.expiresAt > now);
      const session = createSessionRecord(user.id, remember, now);
      database.sessions.push(session.record);
      return { user: publicUser(user), session };
    });
  }

  async session(rawToken) {
    if (!rawToken) return null;
    const now = this.now();
    return this.store.mutate(database => {
      database.sessions = database.sessions.filter(session => session.expiresAt > now);
      const session = database.sessions.find(candidate => safeHexEqual(candidate.tokenHash, hashToken(rawToken)));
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
    await this.store.mutate(database => {
      database.sessions = database.sessions.filter(session => !safeHexEqual(session.tokenHash, tokenHash));
    });
  }

  async updateUsername(userId, input) {
    const username = validateUsername(input);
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

  async listFriends(userId) {
    const now = this.now();
    return this.store.read(database => {
      database.friendships ||= [];
      const friendIds = database.friendships
        .filter(friendship => friendship.userId === userId)
        .map(friendship => friendship.friendId);
      const friends = friendIds
        .map(friendId => database.users.find(user => user.id === friendId))
        .filter(user => user?.username)
        .map(user => publicFriend(user, database, now))
        .sort((left, right) => Number(right.online) - Number(left.online) || left.username.localeCompare(right.username));
      return { friends, onlineCount: friends.filter(friend => friend.online).length };
    });
  }

  async addFriend(userId, inputUsername) {
    const username = validateUsername(inputUsername);
    const now = this.now();
    return this.store.mutate(database => {
      database.friendships ||= [];
      const user = database.users.find(candidate => candidate.id === userId);
      if (!user) throw new AccountError(404, "Account not found.", "ACCOUNT_NOT_FOUND");
      const friend = database.users.find(candidate => candidate.username?.toLowerCase() === username.toLowerCase());
      if (!friend) throw new AccountError(404, "No BoardCall player found with that username.", "PLAYER_NOT_FOUND");
      if (friend.id === userId) throw new AccountError(409, "You cannot add yourself as a friend.", "CANNOT_ADD_SELF");
      const exists = database.friendships.some(friendship => friendship.userId === userId && friendship.friendId === friend.id);
      if (!exists) database.friendships.push({ id: randomUUID(), userId, friendId: friend.id, createdAt: now });
      const friends = database.friendships
        .filter(friendship => friendship.userId === userId)
        .map(friendship => database.users.find(candidate => candidate.id === friendship.friendId))
        .filter(candidate => candidate?.username)
        .map(candidate => publicFriend(candidate, database, now))
        .sort((left, right) => Number(right.online) - Number(left.online) || left.username.localeCompare(right.username));
      return { friend: publicFriend(friend, database, now), friends, onlineCount: friends.filter(candidate => candidate.online).length };
    });
  }

  async removeFriend(userId, friendId) {
    const now = this.now();
    return this.store.mutate(database => {
      database.friendships ||= [];
      const before = database.friendships.length;
      database.friendships = database.friendships.filter(friendship => !(friendship.userId === userId && friendship.friendId === friendId));
      if (database.friendships.length === before) throw new AccountError(404, "Friend not found.", "FRIEND_NOT_FOUND");
      const friends = database.friendships
        .filter(friendship => friendship.userId === userId)
        .map(friendship => database.users.find(candidate => candidate.id === friendship.friendId))
        .filter(candidate => candidate?.username)
        .map(candidate => publicFriend(candidate, database, now))
        .sort((left, right) => Number(right.online) - Number(left.online) || left.username.localeCompare(right.username));
      return { friends, onlineCount: friends.filter(friend => friend.online).length };
    });
  }

  async recordGame(input) {
    if (!input?.id || !input.players?.w?.id || !input.players?.b?.id || input.status === "active") {
      throw new AccountError(400, "Completed game data is invalid.", "INVALID_GAME_RECORD");
    }
    const now = this.now();
    return this.store.mutate(database => {
      database.games ||= [];
      if (database.games.some(game => game.id === input.id)) return { recorded: false };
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
          w: { id: white.id, username: white.username, rating: Number(input.players.w.rating) || white.rating },
          b: { id: black.id, username: black.username, rating: Number(input.players.b.rating) || black.rating }
        },
        minutes: Number(input.minutes) || 5,
        mode: input.mode === "call" ? "call" : "chat",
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
      return { recorded: true };
    });
  }

  async listGames(userId, limit = 30) {
    return this.store.read(database => {
      database.games ||= [];
      const user = database.users.find(candidate => candidate.id === userId);
      if (!user) throw new AccountError(404, "Account not found.", "ACCOUNT_NOT_FOUND");
      const safeLimit = Math.max(1, Math.min(100, Number(limit) || 30));
      const games = database.games
        .map(record => gameForUser(record, userId, database))
        .filter(Boolean)
        .sort((left, right) => right.completedAt - left.completedAt)
        .slice(0, safeLimit);
      return { games, stats: { wins: Number(user.wins) || 0, losses: Number(user.losses) || 0 } };
    });
  }

  async getGame(userId, gameId) {
    return this.store.read(database => {
      database.games ||= [];
      const record = database.games.find(candidate => candidate.id === gameId);
      const game = record ? gameForUser(record, userId, database, true) : null;
      if (!game) throw new AccountError(404, "Saved game not found.", "GAME_NOT_FOUND");
      return game;
    });
  }

  async requestPasswordReset(inputEmail) {
    const email = normalizeEmail(inputEmail);
    if (!EMAIL_PATTERN.test(email)) return { accepted: true };
    const now = this.now();
    await this.store.mutate(async database => {
      const user = database.users.find(candidate => candidate.email === email);
      if (!user) return;
      const recent = database.resets.find(record => record.email === email && record.expiresAt > now);
      if (recent && now - recent.lastSentAt < CODE_COOLDOWN_MS) return;
      const challenge = newCodeChallenge(email, now);
      try {
        await this.sendEmail({ to: email, code: challenge.code, purpose: "reset-password" });
      } catch (error) {
        console.error("BoardCall password reset email delivery failed:", error.code || "EMAIL_UNAVAILABLE");
        return;
      }
      database.resets = database.resets.filter(record => record.email !== email);
      database.resets.push(challenge.record);
    });
    return { accepted: true };
  }

  async resetPassword({ email: inputEmail, code, password }) {
    const email = normalizeEmail(inputEmail);
    validatePassword(password);
    const passwordHash = await hashPassword(password);
    const now = this.now();
    const result = await this.store.mutate(database => {
      const record = database.resets.find(candidate => candidate.email === email);
      const problem = verifyCodeRecord(record, code, now);
      if (problem) {
        if (record && problem.code === "INVALID_CODE") record.attempts += 1;
        return { problem };
      }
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

  async requestPasswordChange(userId) {
    const now = this.now();
    return this.store.mutate(async database => {
      const user = database.users.find(candidate => candidate.id === userId);
      if (!user) throw new AccountError(404, "Account not found.", "ACCOUNT_NOT_FOUND");
      const recent = database.passwordChanges.find(record => record.userId === userId && record.expiresAt > now);
      if (recent && now - recent.lastSentAt < CODE_COOLDOWN_MS) {
        throw new AccountError(429, "Please wait before requesting another code.", "CODE_COOLDOWN", { retryAfter: Math.ceil((CODE_COOLDOWN_MS - (now - recent.lastSentAt)) / 1000) });
      }
      const challenge = newCodeChallenge(user.email, now);
      try {
        await this.sendEmail({ to: user.email, code: challenge.code, purpose: "change-password" });
      } catch {
        throw new AccountError(503, "Could not send password verification email. Please try again.", "PASSWORD_EMAIL_FAILED");
      }
      database.passwordChanges = database.passwordChanges.filter(record => record.userId !== userId);
      database.passwordChanges.push({ ...challenge.record, userId });
      return { accepted: true, retryAfter: Math.ceil(CODE_COOLDOWN_MS / 1000) };
    });
  }

  async changePassword({ userId, rawToken, code, password }) {
    validatePassword(password);
    const passwordHash = await hashPassword(password);
    const now = this.now();
    const currentTokenHash = rawToken ? hashToken(rawToken) : null;
    const result = await this.store.mutate(database => {
      const record = database.passwordChanges.find(candidate => candidate.userId === userId);
      const problem = verifyCodeRecord(record, code, now);
      if (problem) {
        if (record && problem.code === "INVALID_CODE") record.attempts += 1;
        return { problem };
      }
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
