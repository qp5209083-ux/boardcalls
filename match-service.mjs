import { randomUUID } from "node:crypto";
import { AccountError, STARTING_RATING, storedRating } from "./account-service.mjs";
import { normalizeCountryCode } from "./country-codes.mjs";
import { createGame, playMove, resignGame, timeoutGame } from "./chess-engine.js";

const WAITING_TTL_MS = 30_000;
const REMATCH_TTL_MS = 45_000;
const COMPLETED_MATCH_TTL_MS = 10 * 60_000;
const CHAT_BLOCKED_WORDS = ["idiot", "nazi", "racist", "fuck", "shit"];

function matchError(status, message, code) {
  return new AccountError(status, message, code);
}

function playerProfile(user) {
  return {
    id: user.id,
    username: user.username,
    avatar: user.avatar || null,
    countryCode: normalizeCountryCode(user.countryCode),
    rating: storedRating(user.rating),
    role: ["moderator", "admin", "owner"].includes(user.role) ? user.role : "user"
  };
}

function publicOpponent(player) {
  return {
    username: player.username,
    avatar: player.avatar,
    countryCode: normalizeCountryCode(player.countryCode),
    rating: player.rating,
    role: player.role || "user"
  };
}

function normalizeSettings(input = {}) {
  const minutes = Number(input.minutes);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 60) {
    throw matchError(400, "Choose a time control between 1 and 60 minutes.", "INVALID_TIME_CONTROL");
  }
  const mode = input.mode === "call" ? "call" : "chat";
  return { minutes, mode };
}

export class MatchService {
  constructor({ now = () => Date.now(), random = Math.random, rematchTtlMs = REMATCH_TTL_MS, completedMatchTtlMs = COMPLETED_MATCH_TTL_MS } = {}) {
    this.now = now;
    this.random = random;
    this.rematchTtlMs = Math.max(1_000, Number(rematchTtlMs) || REMATCH_TTL_MS);
    this.completedMatchTtlMs = Math.max(1, Number(completedMatchTtlMs) || COMPLETED_MATCH_TTL_MS);
    this.waiting = new Map();
    this.matches = new Map();
    this.userMatches = new Map();
    this.rematchRequests = new Map();
    this.rematchByMatch = new Map();
  }

  cleanupWaiting(now = this.now()) {
    for (const [userId, entry] of this.waiting) {
      if (entry.lastSeenAt + WAITING_TTL_MS <= now) this.waiting.delete(userId);
    }
  }

  cleanupMatches(now = this.now()) {
    const completed = [];
    for (const match of this.matches.values()) {
      if (match.game.status === "active") this.syncClock(match, now);
      if (match.game.status !== "active" && !match.historyRecorded && !match.historyRecording) completed.push(match);
    }
    for (const request of this.rematchRequests.values()) {
      if (request.status === "pending" && request.expiresAt <= now) this.expireRematch(request.id);
      if (request.status !== "pending" && request.updatedAt + this.completedMatchTtlMs <= now) {
        this.rematchRequests.delete(request.id);
        if (this.rematchByMatch.get(request.previousMatchId) === request.id) this.rematchByMatch.delete(request.previousMatchId);
      }
    }
    let removed = 0;
    for (const [matchId, match] of this.matches) {
      if (match.game.status === "active" || !match.historyRecorded || match.updatedAt + this.completedMatchTtlMs > now) continue;
      const request = this.rematchRequests.get(this.rematchByMatch.get(matchId));
      if (request?.status === "pending") continue;
      this.matches.delete(matchId);
      this.rematchByMatch.delete(matchId);
      for (const player of Object.values(match.players)) {
        if (this.userMatches.get(player.id) === matchId) this.userMatches.delete(player.id);
      }
      removed += 1;
    }
    return { completed, removed };
  }

  activeMatchFor(userId) {
    const id = this.userMatches.get(userId);
    return id ? this.matches.get(id) || null : null;
  }

  createPrivateMatch(challenger, receiver, input = {}) {
    this.cleanupMatches();
    if (!challenger?.id || !receiver?.id || challenger.id === receiver.id) {
      throw matchError(400, "Private match players are invalid.", "INVALID_PRIVATE_MATCH_PLAYERS");
    }
    const requestedId = typeof input.matchId === "string" && input.matchId ? input.matchId : null;
    const existing = requestedId ? this.matches.get(requestedId) : null;
    if (existing) {
      const existingIds = new Set([existing.players.w.id, existing.players.b.id]);
      if (existingIds.has(challenger.id) && existingIds.has(receiver.id)) return existing;
      throw matchError(409, "Private match ID is already in use.", "PRIVATE_MATCH_ID_CONFLICT");
    }
    const settings = normalizeSettings(input);
    if (this.activeMatchFor(challenger.id)?.game?.status === "active" || this.activeMatchFor(receiver.id)?.game?.status === "active") {
      throw matchError(409, "One of the players is already in a game.", "PLAYER_IN_GAME");
    }
    this.waiting.delete(challenger.id);
    this.waiting.delete(receiver.id);
    const challengerProfile = playerProfile(challenger);
    const receiverProfile = playerProfile(receiver);
    const challengerIsWhite = input.color === "w" ? true : input.color === "b" ? false : this.random() >= .5;
    const now = this.now();
    const match = {
      id: requestedId || randomUUID(),
      players: challengerIsWhite ? { w: challengerProfile, b: receiverProfile } : { w: receiverProfile, b: challengerProfile },
      minutes: settings.minutes,
      mode: settings.mode,
      rated: input.rated !== false,
      source: input.source === "rematch" ? "rematch" : "challenge",
      game: createGame(settings.minutes),
      messages: [], drawOfferBy: null, processedMoveIds: new Map(), revision: 0, positionRevision: 0,
      createdAt: now, updatedAt: now, turnStartedAt: now
    };
    this.matches.set(match.id, match);
    this.userMatches.set(challenger.id, match.id);
    this.userMatches.set(receiver.id, match.id);
    return match;
  }

  join(user, input) {
    if (!user?.id) throw matchError(401, "Please log in to find an opponent.", "AUTH_REQUIRED");
    if (!user.username) throw matchError(409, "Choose your BoardCalls username before joining matchmaking.", "USERNAME_REQUIRED");
    const settings = normalizeSettings(input);
    const now = this.now();
    this.cleanupMatches(now);
    this.cleanupWaiting(now);

    const previous = this.activeMatchFor(user.id);
    if (previous?.game.status === "active") {
      const result = this.snapshot(previous, user.id);
      if (previous.game.status !== "active") this.userMatches.delete(user.id);
      return result;
    }
    if (previous) this.userMatches.delete(user.id);

    const existing = this.waiting.get(user.id);
    if (existing) {
      existing.lastSeenAt = now;
      return { status: "waiting", minutes: existing.minutes, mode: existing.mode };
    }

    const candidate = [...this.waiting.values()].find(entry =>
      entry.user.id !== user.id && entry.minutes === settings.minutes && entry.mode === settings.mode
    );
    if (!candidate) {
      this.waiting.set(user.id, { user: playerProfile(user), ...settings, createdAt: now, lastSeenAt: now });
      return { status: "waiting", ...settings };
    }

    this.waiting.delete(candidate.user.id);
    const joiningPlayer = playerProfile(user);
    const joiningIsWhite = this.random() >= 0.5;
    const match = {
      id: randomUUID(),
      players: joiningIsWhite ? { w: joiningPlayer, b: candidate.user } : { w: candidate.user, b: joiningPlayer },
      minutes: settings.minutes,
      mode: settings.mode,
      rated: true,
      source: "matchmaking",
      game: createGame(settings.minutes),
      messages: [],
      drawOfferBy: null,
      processedMoveIds: new Map(),
      revision: 0,
      positionRevision: 0,
      createdAt: now,
      updatedAt: now,
      turnStartedAt: now
    };
    this.matches.set(match.id, match);
    this.userMatches.set(match.players.w.id, match.id);
    this.userMatches.set(match.players.b.id, match.id);
    return this.snapshot(match, user.id);
  }

  status(user) {
    if (!user?.id) throw matchError(401, "Please log in to continue.", "AUTH_REQUIRED");
    this.cleanupMatches();
    const match = this.activeMatchFor(user.id);
    if (match) {
      if (match.game.status !== "active") {
        this.userMatches.delete(user.id);
        return { status: "idle" };
      }
      const result = this.snapshot(match, user.id);
      if (match.game.status !== "active") this.userMatches.delete(user.id);
      return result;
    }
    const waiting = this.waiting.get(user.id);
    if (!waiting) return { status: "idle" };
    waiting.lastSeenAt = this.now();
    return { status: "waiting", minutes: waiting.minutes, mode: waiting.mode };
  }

  cancel(user) {
    if (!user?.id) throw matchError(401, "Please log in to continue.", "AUTH_REQUIRED");
    this.waiting.delete(user.id);
    return { status: "idle" };
  }

  getForUser(matchId, userId) {
    this.cleanupMatches();
    const match = this.matches.get(matchId);
    if (!match || !Object.values(match.players).some(player => player.id === userId)) {
      throw matchError(404, "Match not found.", "MATCH_NOT_FOUND");
    }
    return match;
  }

  rematchRequestView(request, userId) {
    if (!request || ![request.fromUserId, request.toUserId].includes(userId)) return null;
    const match = this.matches.get(request.previousMatchId);
    const otherId = request.fromUserId === userId ? request.toUserId : request.fromUserId;
    const other = Object.values(match?.players || {}).find(player => player.id === otherId);
    return {
      id: request.id,
      direction: request.fromUserId === userId ? "outgoing" : "incoming",
      previousMatchId: request.previousMatchId,
      player: other ? publicOpponent(other) : { username: "Opponent", avatar: null, countryCode: null, rating: STARTING_RATING },
      settings: {
        minutes: request.settings.minutes,
        mode: request.settings.mode,
        rated: request.settings.rated,
        color: "swap"
      },
      status: request.status,
      createdAt: request.createdAt,
      expiresAt: request.expiresAt
    };
  }

  pendingRematchFor(matchId, userId) {
    const requestId = this.rematchByMatch.get(matchId);
    const request = requestId ? this.rematchRequests.get(requestId) : null;
    if (!request || request.status !== "pending") return null;
    if (request.expiresAt <= this.now()) {
      this.expireRematch(request.id);
      return null;
    }
    return this.rematchRequestView(request, userId);
  }

  requestRematch(user, matchId) {
    const match = this.getForUser(matchId, user.id);
    if (match.game.status === "active") throw matchError(409, "Finish this game before requesting a rematch.", "REMATCH_GAME_ACTIVE");
    const existingId = this.rematchByMatch.get(match.id);
    const existing = existingId ? this.rematchRequests.get(existingId) : null;
    if (existing?.status === "pending" && existing.expiresAt > this.now()) {
      const message = existing.fromUserId === user.id ? "A rematch request is already pending." : "Your opponent already requested a rematch.";
      throw matchError(409, message, existing.fromUserId === user.id ? "REMATCH_PENDING" : "REMATCH_RESPONSE_REQUIRED");
    }
    if (existing) this.expireRematch(existing.id, { force: true });
    const fromColor = this.colorFor(match, user.id);
    const toColor = fromColor === "w" ? "b" : "w";
    const activeRequester = this.activeMatchFor(user.id);
    const activeOpponent = this.activeMatchFor(match.players[toColor].id);
    if ((activeRequester && activeRequester.id !== match.id && activeRequester.game.status === "active")
      || (activeOpponent && activeOpponent.id !== match.id && activeOpponent.game.status === "active")) {
      throw matchError(409, "One of the players is already in another game.", "REMATCH_PLAYER_IN_GAME");
    }
    const now = this.now();
    const request = {
      id: randomUUID(), previousMatchId: match.id,
      fromUserId: user.id, toUserId: match.players[toColor].id,
      settings: { minutes: match.minutes, mode: match.mode, rated: match.rated !== false },
      status: "pending", createdAt: now, updatedAt: now,
      expiresAt: now + this.rematchTtlMs, matchId: null
    };
    this.rematchRequests.set(request.id, request);
    this.rematchByMatch.set(match.id, request.id);
    return request;
  }

  respondRematch(user, matchId, requestId, action) {
    if (!['accept', 'decline'].includes(action)) throw matchError(400, "Choose a valid rematch response.", "INVALID_REMATCH_ACTION");
    const previousMatch = this.getForUser(matchId, user.id);
    const request = this.rematchRequests.get(requestId);
    if (!request || request.previousMatchId !== previousMatch.id || request.toUserId !== user.id || request.status !== "pending") {
      throw matchError(404, "Rematch request not found.", "REMATCH_NOT_FOUND");
    }
    if (request.expiresAt <= this.now()) {
      this.expireRematch(request.id, { force: true });
      throw matchError(410, "Rematch request expired.", "REMATCH_EXPIRED");
    }
    request.updatedAt = this.now();
    if (action === "decline") {
      request.status = "declined";
      this.rematchByMatch.delete(previousMatch.id);
      return { request, match: null };
    }
    for (const userId of [request.fromUserId, request.toUserId]) {
      const active = this.activeMatchFor(userId);
      if (active && active.id !== previousMatch.id && active.game.status === "active") {
        throw matchError(409, "One of the players is already in another game.", "REMATCH_PLAYER_IN_GAME");
      }
    }
    const fromColor = this.colorFor(previousMatch, request.fromUserId);
    const toColor = fromColor === "w" ? "b" : "w";
    const currentProfile = color => ({
      ...previousMatch.players[color],
      rating: storedRating(previousMatch.ratingResults?.[color]?.after, storedRating(previousMatch.players[color].rating))
    });
    const rematch = this.createPrivateMatch(currentProfile(fromColor), currentProfile(toColor), {
      ...request.settings,
      color: fromColor === "w" ? "b" : "w",
      source: "rematch"
    });
    request.status = "accepted";
    request.matchId = rematch.id;
    this.rematchByMatch.delete(previousMatch.id);
    return { request, match: rematch };
  }

  cancelRematch(user, matchId, requestId) {
    const previousMatch = this.getForUser(matchId, user.id);
    const request = this.rematchRequests.get(requestId);
    if (!request || request.previousMatchId !== previousMatch.id || request.fromUserId !== user.id || request.status !== "pending") {
      throw matchError(404, "Rematch request not found.", "REMATCH_NOT_FOUND");
    }
    request.status = "cancelled";
    request.updatedAt = this.now();
    this.rematchByMatch.delete(previousMatch.id);
    return request;
  }

  expireRematch(requestId, { force = false } = {}) {
    const request = this.rematchRequests.get(requestId);
    if (!request || request.status !== "pending" || (!force && request.expiresAt > this.now())) return null;
    request.status = "expired";
    request.updatedAt = this.now();
    this.rematchByMatch.delete(request.previousMatchId);
    return request;
  }

  colorFor(match, userId) {
    return match.players.w.id === userId ? "w" : match.players.b.id === userId ? "b" : null;
  }

  syncClock(match, now = this.now()) {
    if (match.game.status !== "active") return now;
    const color = match.game.turn;
    const elapsed = Math.max(0, (now - match.turnStartedAt) / 1000);
    match.game.clocks[color] = Math.max(0, match.game.clocks[color] - elapsed);
    match.turnStartedAt = now;
    if (match.game.clocks[color] <= 0) {
      timeoutGame(match.game, color);
      match.updatedAt = now;
      match.revision += 1;
      match.positionRevision += 1;
    }
    return now;
  }

  snapshot(match, userId) {
    const serverNow = this.syncClock(match);
    const playerColor = this.colorFor(match, userId);
    if (!playerColor) throw matchError(404, "Match not found.", "MATCH_NOT_FOUND");
    const opponentColor = playerColor === "w" ? "b" : "w";
    return {
      status: "matched",
      match: {
        id: match.id,
        playerColor,
        opponent: publicOpponent(match.players[opponentColor]),
        minutes: match.minutes,
        mode: match.mode,
        rated: match.rated !== false,
        source: match.source || "matchmaking",
        revision: match.revision,
        positionRevision: match.positionRevision,
        timing: {
          serverNow,
          turnStartedAt: match.turnStartedAt,
          turnDeadlineAt: match.game.status === "active"
            ? serverNow + Math.max(0, match.game.clocks[match.game.turn]) * 1000
            : null
        },
        game: structuredClone(match.game),
        messages: match.messages.map(message => ({
          id: message.id,
          text: message.text,
          username: message.username,
          createdAt: message.createdAt,
          mine: message.userId === userId
        })),
        ratingResult: match.ratingResults?.[playerColor] || null,
        drawOffer: Boolean(match.drawOfferBy && match.drawOfferBy !== userId),
        drawOfferPending: match.drawOfferBy === userId
      }
    };
  }

  move(user, matchId, input) {
    const match = this.getForUser(matchId, user.id);
    this.syncClock(match);
    if (match.game.status !== "active") throw matchError(409, "This match has already ended.", "MATCH_COMPLETE");
    const clientMoveId = String(input?.clientMoveId || "").trim();
    const moveKey = clientMoveId ? `${user.id}:${clientMoveId}` : null;
    if (moveKey && match.processedMoveIds.has(moveKey)) return this.snapshot(match, user.id);
    const expectedPositionRevision = input?.expectedPositionRevision;
    const expectedLegacyRevision = input?.expectedRevision;
    if ((Number.isInteger(expectedPositionRevision) && expectedPositionRevision !== match.positionRevision)
      || (!Number.isInteger(expectedPositionRevision) && Number.isInteger(expectedLegacyRevision) && expectedLegacyRevision !== match.revision)) {
      throw matchError(409, "The game position changed before that move arrived.", "STALE_MATCH_REVISION");
    }
    const color = this.colorFor(match, user.id);
    if (match.game.turn !== color) throw matchError(409, "Wait for your opponent's move.", "NOT_YOUR_TURN");
    const record = playMove(match.game, input || {});
    if (!record) throw matchError(409, "That move is not legal in the current position.", "ILLEGAL_MOVE");
    match.drawOfferBy = null;
    match.updatedAt = this.now();
    match.turnStartedAt = match.updatedAt;
    match.revision += 1;
    match.positionRevision += 1;
    if (moveKey) {
      match.processedMoveIds.set(moveKey, match.positionRevision);
      while (match.processedMoveIds.size > 100) match.processedMoveIds.delete(match.processedMoveIds.keys().next().value);
    }
    return this.snapshot(match, user.id);
  }

  resign(user, matchId) {
    const match = this.getForUser(matchId, user.id);
    this.syncClock(match);
    if (match.game.status === "active") {
      resignGame(match.game, this.colorFor(match, user.id));
      match.updatedAt = this.now();
      match.revision += 1;
      match.positionRevision += 1;
    }
    return this.snapshot(match, user.id);
  }

  draw(user, matchId, action) {
    const match = this.getForUser(matchId, user.id);
    this.syncClock(match);
    if (match.game.status !== "active") throw matchError(409, "This match has already ended.", "MATCH_COMPLETE");
    if (action === "offer") {
      if (match.drawOfferBy && match.drawOfferBy !== user.id) {
        throw matchError(409, "Your opponent already offered a draw.", "DRAW_RESPONSE_REQUIRED");
      }
      if (match.drawOfferBy === user.id) return this.snapshot(match, user.id);
      match.drawOfferBy = user.id;
    } else if (action === "accept") {
      if (!match.drawOfferBy || match.drawOfferBy === user.id) throw matchError(409, "There is no draw offer to accept.", "NO_DRAW_OFFER");
      match.game.status = "draw";
      match.game.winner = null;
      match.drawOfferBy = null;
    } else if (action === "decline") {
      if (!match.drawOfferBy || match.drawOfferBy === user.id) throw matchError(409, "There is no draw offer to decline.", "NO_DRAW_OFFER");
      match.drawOfferBy = null;
    } else {
      throw matchError(400, "Choose a valid draw response.", "INVALID_DRAW_ACTION");
    }
    match.updatedAt = this.now();
    match.revision += 1;
    if (match.game.status !== "active") match.positionRevision += 1;
    return this.snapshot(match, user.id);
  }

  sendMessage(user, matchId, value) {
    const match = this.getForUser(matchId, user.id);
    const text = String(value || "").trim();
    if (!text || text.length > 180) throw matchError(400, "Chat messages must be between 1 and 180 characters.", "INVALID_MESSAGE");
    if (CHAT_BLOCKED_WORDS.some(word => text.toLowerCase().includes(word))) {
      throw matchError(400, "Please keep chat respectful. That message wasn't sent.", "MESSAGE_BLOCKED");
    }
    match.messages.push({ id: randomUUID(), userId: user.id, username: user.username, text, createdAt: this.now() });
    match.messages = match.messages.slice(-100);
    match.updatedAt = this.now();
    match.revision += 1;
    return this.snapshot(match, user.id);
  }
}
