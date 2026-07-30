import { randomUUID } from "node:crypto";
import { AccountError, storedRating } from "./account-service.mjs";
import { normalizeCountryCode } from "./country-codes.mjs";
import { validateUsernameLookup } from "./username-policy.js";

const CHALLENGE_TTL_MS = 60_000;

function readCollections(store, collections, callback) {
  return typeof store.readCollections === "function"
    ? store.readCollections(collections, callback)
    : store.read(callback);
}

function mutateCollections(store, collections, callback) {
  return typeof store.mutateCollections === "function"
    ? store.mutateCollections(collections, callback)
    : store.mutate(callback);
}

function pair(left, right) {
  return [String(left), String(right)].sort();
}

function hasPair(record, left, right) {
  const expected = pair(left, right);
  const actual = Array.isArray(record.userIds) ? [...record.userIds].sort() : [];
  return actual[0] === expected[0] && actual[1] === expected[1];
}

function isBlocked(database, left, right) {
  return database.blocks.some(block =>
    (block.blockerId === left && block.blockedId === right)
    || (block.blockerId === right && block.blockedId === left)
  );
}

function publicPlayer(user, isOnline, inGame = false) {
  return {
    id: user.id,
    username: user.username,
    avatar: user.avatar || null,
    countryCode: normalizeCountryCode(user.countryCode),
    rating: storedRating(user.rating),
    role: ["moderator", "admin", "owner"].includes(user.role) ? user.role : "user",
    online: Boolean(isOnline(user.id)),
    inGame: Boolean(inGame)
  };
}

function publicGame(record, userId, database) {
  const color = record.players?.w?.id === userId ? "w" : record.players?.b?.id === userId ? "b" : null;
  if (!color) return null;
  const opponentColor = color === "w" ? "b" : "w";
  const savedOpponent = record.players[opponentColor];
  const currentOpponent = database.users.find(user => user.id === savedOpponent.id);
  return {
    id: record.id,
    playerColor: color,
    opponent: {
      username: currentOpponent?.username || savedOpponent.username || "Former player",
      avatar: currentOpponent?.avatar || null,
      countryCode: normalizeCountryCode(currentOpponent?.countryCode || savedOpponent.countryCode),
      rating: storedRating(savedOpponent.rating, storedRating(currentOpponent?.rating)),
      role: currentOpponent?.role || savedOpponent.role || "user"
    },
    result: record.winner == null ? "draw" : record.winner === color ? "win" : "loss",
    minutes: Number(record.minutes) || 5,
    mode: record.mode === "call" ? "call" : "chat",
    rated: record.rated !== false,
    moveCount: Math.ceil((record.moves?.length || 0) / 2),
    completedAt: record.completedAt
  };
}

function notification(database, userId, type, message, actor = null, entityId = null, data = {}) {
  const entry = {
    id: randomUUID(), userId, type, message, actorId: actor?.id || null,
    actor: actor ? { id: actor.id, username: actor.username, avatar: actor.avatar || null, countryCode: normalizeCountryCode(actor.countryCode), rating: storedRating(actor.rating), role: actor.role || "user" } : null,
    entityId, data, read: false, createdAt: Date.now()
  };
  database.notifications.unshift(entry);
  database.notifications = database.notifications.slice(0, 2000);
  return entry;
}

function normalizeChallengeSettings(input = {}) {
  const minutes = Number(input.minutes);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 60) {
    throw new AccountError(400, "Choose a time control between 1 and 60 minutes.", "INVALID_TIME_CONTROL");
  }
  return {
    minutes,
    mode: input.mode === "call" ? "call" : "chat",
    rated: input.rated !== false,
    color: ["w", "b"].includes(input.color) ? input.color : "random"
  };
}

export class SocialService {
  constructor({ store, isOnline = () => false, activeMatchFor = () => null, createPrivateMatch = null, now = () => Date.now(), publish = async () => {} }) {
    this.store = store;
    this.isOnline = isOnline;
    this.activeMatchFor = activeMatchFor;
    this.createPrivateMatch = createPrivateMatch;
    this.now = now;
    this.publish = publish;
  }

  setPublisher(publish) {
    this.publish = publish || (async () => {});
  }

  async overview(userId) {
    return readCollections(this.store, ["users", "friendships", "friendRequests", "blocks", "notifications", "challenges"], database => {
      const user = database.users.find(candidate => candidate.id === userId);
      if (!user) throw new AccountError(404, "Account not found.", "ACCOUNT_NOT_FOUND");
      const friendIds = database.friendships.filter(friendship => friendship.userIds?.includes(userId))
        .map(friendship => friendship.userIds.find(id => id !== userId));
      const friends = friendIds.map(id => database.users.find(candidate => candidate.id === id)).filter(candidate => candidate?.username)
        .map(candidate => publicPlayer(candidate, this.isOnline, this.activeMatchFor(candidate.id)?.game?.status === "active"))
        .sort((left, right) => Number(right.online) - Number(left.online) || left.username.localeCompare(right.username));
      const requestView = request => {
        const otherId = request.fromUserId === userId ? request.toUserId : request.fromUserId;
        const other = database.users.find(candidate => candidate.id === otherId);
        return other ? { id: request.id, createdAt: request.createdAt, player: publicPlayer(other, this.isOnline) } : null;
      };
      const incomingRequests = database.friendRequests.filter(request => request.toUserId === userId && request.status === "pending").map(requestView).filter(Boolean);
      const outgoingRequests = database.friendRequests.filter(request => request.fromUserId === userId && request.status === "pending").map(requestView).filter(Boolean);
      const blocked = database.blocks.filter(block => block.blockerId === userId).map(block => {
        const player = database.users.find(candidate => candidate.id === block.blockedId);
        return player ? { ...publicPlayer(player, () => false), blockedAt: block.createdAt } : null;
      }).filter(Boolean);
      const challenges = database.challenges.filter(challenge =>
        challenge.status === "pending" && (challenge.fromUserId === userId || challenge.toUserId === userId)
      ).map(challenge => {
        const otherId = challenge.fromUserId === userId ? challenge.toUserId : challenge.fromUserId;
        const other = database.users.find(candidate => candidate.id === otherId);
        return {
          id: challenge.id, direction: challenge.fromUserId === userId ? "outgoing" : "incoming",
          player: other ? publicPlayer(other, this.isOnline) : null,
          settings: structuredClone(challenge.settings), status: challenge.status,
          createdAt: challenge.createdAt, expiresAt: challenge.expiresAt
        };
      });
      const notifications = database.notifications.filter(entry => entry.userId === userId).slice(0, 50);
      const activeChallengeMatch = this.activeMatchFor(userId);
      return {
        friends, onlineCount: friends.filter(friend => friend.online).length,
        incomingRequests, outgoingRequests, blocked, challenges,
        notifications, unreadCount: notifications.filter(entry => !entry.read).length,
        activeChallengeMatchId: activeChallengeMatch?.source === "challenge" && activeChallengeMatch.game?.status === "active" ? activeChallengeMatch.id : null
      };
    });
  }

  async publicProfile(viewerId, inputUsername) {
    const lookup = validateUsernameLookup(inputUsername);
    if (!lookup.valid) throw new AccountError(404, "Player not found.", "PLAYER_NOT_FOUND");
    const username = lookup.canonical;
    return readCollections(this.store, ["users", "friendships", "friendRequests", "blocks", "games", "bans", "moderationActions"], database => {
      database.games ||= [];
      const target = database.users.find(candidate => candidate.username?.toLowerCase() === username);
      if (!target?.username) throw new AccountError(404, "Player not found.", "PLAYER_NOT_FOUND");
      const viewer = viewerId ? database.users.find(candidate => candidate.id === viewerId) : null;
      const roleRank = { user: 0, moderator: 1, admin: 2, owner: 3 };
      const viewerRole = roleRank[viewer?.role] ? viewer.role : "user";
      const targetRole = roleRank[target.role] ? target.role : "user";
      const viewerIsStaff = ["admin", "owner"].includes(viewerRole);
      const viewerBlockedTarget = Boolean(viewer && database.blocks.some(block => block.blockerId === viewer.id && block.blockedId === target.id));
      const targetBlockedViewer = Boolean(viewer && !viewerIsStaff && database.blocks.some(block => block.blockerId === target.id && block.blockedId === viewer.id));
      let relationship = "guest";
      let requestId = null;
      if (viewer?.id === target.id) relationship = "self";
      else if (viewerBlockedTarget) relationship = "blocked";
      else if (targetBlockedViewer) relationship = "unavailable";
      else if (viewer && database.friendships.some(friendship => hasPair(friendship, viewer.id, target.id))) relationship = "friends";
      else if (viewer) {
        const outgoing = database.friendRequests.find(request => request.fromUserId === viewer.id && request.toUserId === target.id && request.status === "pending");
        const incoming = database.friendRequests.find(request => request.fromUserId === target.id && request.toUserId === viewer.id && request.status === "pending");
        if (outgoing) { relationship = "outgoing-request"; requestId = outgoing.id; }
        else if (incoming) { relationship = "incoming-request"; requestId = incoming.id; }
        else relationship = "none";
      }
      if (targetBlockedViewer) {
        return {
          username: target.username,
          avatar: target.avatar || null,
          countryCode: normalizeCountryCode(target.countryCode),
          role: targetRole,
          limited: true,
          relationship: { status: relationship, requestId: null, canInteract: false }
        };
      }
      const games = database.games.map(record => publicGame(record, target.id, database)).filter(Boolean)
        .sort((left, right) => right.completedAt - left.completedAt);
      const wins = games.filter(game => game.result === "win").length;
      const losses = games.filter(game => game.result === "loss").length;
      const draws = games.filter(game => game.result === "draw").length;
      const canModerate = Boolean(viewerIsStaff && viewer.id !== target.id && roleRank[viewerRole] > roleRank[targetRole]);
      const activeBan = canModerate ? database.bans.find(ban => ban.userId === target.id && ban.status === "active") : null;
      return {
        username: target.username,
        avatar: target.avatar || null,
        countryCode: normalizeCountryCode(target.countryCode),
        role: targetRole,
        rating: storedRating(target.rating),
        wins,
        losses,
        draws,
        totalGames: games.length,
        winRate: games.length ? Math.round((wins / games.length) * 100) : 0,
        online: Boolean(this.isOnline(target.id)),
        inGame: this.activeMatchFor(target.id)?.game?.status === "active",
        createdAt: target.createdAt,
        recentGames: games.slice(0, 10),
        limited: false,
        canModerate,
        ...(canModerate ? {
          moderationTargetId: target.id,
          moderation: {
            accountStatus: target.accountStatus || "active",
            warningsCount: database.moderationActions.filter(action => action.targetUserId === target.id && action.action === "WARNING").length,
            banCount: database.bans.filter(ban => ban.userId === target.id).length,
            currentBan: activeBan ? {
              reason: activeBan.reason,
              permanent: Boolean(activeBan.permanent),
              expiresAt: activeBan.expiresAt || null
            } : null
          }
        } : {}),
        relationship: { status: relationship, requestId, canInteract: !["blocked", "unavailable", "guest"].includes(relationship) }
      };
    });
  }

  async sendFriendRequest(userId, inputUsername) {
    const lookup = validateUsernameLookup(inputUsername);
    if (lookup.code === "USERNAME_REQUIRED") throw new AccountError(400, "Enter a username.", lookup.code);
    if (!lookup.valid) throw new AccountError(400, "That username format is not valid.", lookup.code);
    const username = lookup.canonical;
    const now = this.now();
    const result = await mutateCollections(this.store, ["users", "blocks", "friendships", "friendRequests", "notifications"], database => {
      const sender = database.users.find(candidate => candidate.id === userId);
      const target = database.users.find(candidate => candidate.username?.toLowerCase() === username);
      if (!target) throw new AccountError(404, "No BoardCalls user was found with that username.", "USER_NOT_FOUND");
      if (target.id === userId) throw new AccountError(409, "You cannot add yourself as a friend.", "CANNOT_ADD_SELF");
      if (target.accountStatus && target.accountStatus !== "active") throw new AccountError(403, "You cannot add this user.", "FRIEND_INTERACTION_BLOCKED");
      if (isBlocked(database, userId, target.id)) throw new AccountError(403, "You cannot add this user.", "FRIEND_INTERACTION_BLOCKED");
      if (database.friendships.some(friendship => hasPair(friendship, userId, target.id))) {
        throw new AccountError(409, "You are already friends.", "ALREADY_FRIENDS");
      }
      if (database.friendRequests.some(request => request.fromUserId === userId && request.toUserId === target.id && request.status === "pending")) {
        throw new AccountError(409, "A friend request is already pending.", "FRIEND_REQUEST_EXISTS");
      }
      if (database.friendRequests.some(request => request.fromUserId === target.id && request.toUserId === userId && request.status === "pending")) {
        throw new AccountError(409, "A friend request is already pending.", "INCOMING_FRIEND_REQUEST_EXISTS");
      }
      const request = { id: randomUUID(), fromUserId: userId, toUserId: target.id, status: "pending", createdAt: now, updatedAt: now };
      database.friendRequests.push(request);
      notification(database, target.id, "friend-request", `${sender.username} sent you a friend request.`, sender, request.id);
      return { request, targetId: target.id };
    });
    await this.publish([userId, result.targetId], { type: "friend-request", requestId: result.request.id });
    return this.overview(userId);
  }

  async respondFriendRequest(userId, requestId, action) {
    if (!['accept', 'decline', 'block'].includes(action)) throw new AccountError(400, "Choose a valid friend request action.", "INVALID_FRIEND_ACTION");
    if (action === "block") {
      const request = await readCollections(this.store, ["friendRequests"], database => (database.friendRequests || []).find(candidate => candidate.id === requestId && candidate.toUserId === userId));
      if (!request) throw new AccountError(404, "Friend request not found.", "FRIEND_REQUEST_NOT_FOUND");
      return this.blockUser(userId, request.fromUserId);
    }
    const now = this.now();
    const result = await mutateCollections(this.store, ["users", "blocks", "friendships", "friendRequests", "notifications"], database => {
      const request = database.friendRequests.find(candidate => candidate.id === requestId && candidate.toUserId === userId && candidate.status === "pending");
      if (!request) throw new AccountError(404, "Friend request not found.", "FRIEND_REQUEST_NOT_FOUND");
      const sender = database.users.find(candidate => candidate.id === request.fromUserId);
      const receiver = database.users.find(candidate => candidate.id === userId);
      if (action === "accept" && sender?.accountStatus && sender.accountStatus !== "active") {
        throw new AccountError(403, "You cannot interact with this user.", "INTERACTION_BLOCKED");
      }
      if (isBlocked(database, userId, request.fromUserId)) throw new AccountError(403, "You cannot interact with this user.", "INTERACTION_BLOCKED");
      request.status = action === "accept" ? "accepted" : "declined";
      request.updatedAt = now;
      if (action === "accept" && !database.friendships.some(friendship => hasPair(friendship, userId, request.fromUserId))) {
        database.friendships.push({ id: randomUUID(), userIds: pair(userId, request.fromUserId), createdAt: now });
        notification(database, request.fromUserId, "friend-accepted", `${receiver.username} accepted your friend request.`, receiver, request.id);
      } else if (action === "decline") {
        notification(database, request.fromUserId, "friend-declined", `${receiver.username} declined your friend request.`, receiver, request.id);
      }
      return { otherId: sender.id };
    });
    await this.publish([userId, result.otherId], { type: `friend-request-${action}`, requestId });
    return this.overview(userId);
  }

  async removeFriend(userId, friendId) {
    const result = await mutateCollections(this.store, ["friendships"], database => {
      const before = database.friendships.length;
      database.friendships = database.friendships.filter(friendship => !hasPair(friendship, userId, friendId));
      if (database.friendships.length === before) throw new AccountError(404, "Friend not found.", "FRIEND_NOT_FOUND");
      return { otherId: friendId };
    });
    await this.publish([userId, result.otherId], { type: "friend-removed" });
    return this.overview(userId);
  }

  async blockUser(userId, blockedId) {
    const now = this.now();
    const result = await mutateCollections(this.store, ["users", "blocks", "friendships", "friendRequests", "challenges"], database => {
      const target = database.users.find(candidate => candidate.id === blockedId);
      if (!target || blockedId === userId) throw new AccountError(404, "User not found.", "USER_NOT_FOUND");
      if (!database.blocks.some(block => block.blockerId === userId && block.blockedId === blockedId)) {
        database.blocks.push({ id: randomUUID(), blockerId: userId, blockedId, createdAt: now });
      }
      database.friendships = database.friendships.filter(friendship => !hasPair(friendship, userId, blockedId));
      database.friendRequests = database.friendRequests.map(request =>
        [request.fromUserId, request.toUserId].includes(userId) && [request.fromUserId, request.toUserId].includes(blockedId) && request.status === "pending"
          ? { ...request, status: "cancelled", updatedAt: now } : request
      );
      database.challenges = database.challenges.map(challenge =>
        [challenge.fromUserId, challenge.toUserId].includes(userId) && [challenge.fromUserId, challenge.toUserId].includes(blockedId) && challenge.status === "pending"
          ? { ...challenge, status: "cancelled", updatedAt: now } : challenge
      );
      return { otherId: blockedId };
    });
    await this.publish([userId, result.otherId], { type: "user-blocked" });
    return this.overview(userId);
  }

  async blockByUsername(userId, inputUsername) {
    const lookup = validateUsernameLookup(inputUsername);
    if (!lookup.valid) throw new AccountError(404, "Player not found.", "PLAYER_NOT_FOUND");
    const username = lookup.canonical;
    const blockedId = await readCollections(this.store, ["users"], database => database.users.find(candidate => candidate.username?.toLowerCase() === username)?.id || null);
    if (!blockedId) throw new AccountError(404, "Player not found.", "PLAYER_NOT_FOUND");
    return this.blockUser(userId, blockedId);
  }

  async unblockUser(userId, blockedId) {
    await mutateCollections(this.store, ["blocks"], database => {
      const before = database.blocks.length;
      database.blocks = database.blocks.filter(block => !(block.blockerId === userId && block.blockedId === blockedId));
      if (before === database.blocks.length) throw new AccountError(404, "Blocked user not found.", "BLOCK_NOT_FOUND");
    });
    await this.publish([userId], { type: "user-unblocked" });
    return this.overview(userId);
  }

  async markNotificationsRead(userId, notificationId = null) {
    await mutateCollections(this.store, ["notifications"], database => {
      for (const entry of database.notifications) {
        if (entry.userId === userId && (!notificationId || entry.id === notificationId)) entry.read = true;
      }
    });
    await this.publish([userId], { type: "notifications-read" });
    return this.overview(userId);
  }

  async createChallenge(userId, friendId, inputSettings) {
    const settings = normalizeChallengeSettings(inputSettings);
    const now = this.now();
    const result = await mutateCollections(this.store, ["users", "friendships", "blocks", "challenges", "notifications"], database => {
      const challenger = database.users.find(candidate => candidate.id === userId);
      const target = database.users.find(candidate => candidate.id === friendId);
      if (!target || !database.friendships.some(friendship => hasPair(friendship, userId, friendId))) {
        throw new AccountError(403, "You can only challenge a friend.", "CHALLENGE_FRIEND_REQUIRED");
      }
      if ((challenger?.accountStatus && challenger.accountStatus !== "active") || (target.accountStatus && target.accountStatus !== "active")) {
        throw new AccountError(403, "You cannot interact with this user.", "INTERACTION_BLOCKED");
      }
      if (isBlocked(database, userId, friendId)) throw new AccountError(403, "You cannot interact with this user.", "INTERACTION_BLOCKED");
      if (!this.isOnline(friendId)) throw new AccountError(409, "This friend is offline.", "FRIEND_OFFLINE");
      if (this.activeMatchFor(userId)?.game?.status === "active") throw new AccountError(409, "You are already in a game.", "CHALLENGER_IN_GAME");
      if (this.activeMatchFor(friendId)?.game?.status === "active") throw new AccountError(409, "This friend is already in a game.", "FRIEND_IN_GAME");
      if (database.challenges.some(challenge => challenge.fromUserId === userId && challenge.toUserId === friendId && challenge.status === "pending" && challenge.expiresAt > now)) {
        throw new AccountError(409, "A challenge is already pending.", "CHALLENGE_PENDING");
      }
      const challenge = { id: randomUUID(), fromUserId: userId, toUserId: friendId, settings, status: "pending", createdAt: now, updatedAt: now, expiresAt: now + CHALLENGE_TTL_MS, matchId: null };
      database.challenges.push(challenge);
      notification(database, friendId, "challenge", `${challenger.username} challenged you to a game.`, challenger, challenge.id, settings);
      return { challenge, otherId: friendId };
    });
    await this.publish([userId, result.otherId], { type: "challenge-created", challengeId: result.challenge.id });
    return this.overview(userId);
  }

  async respondChallenge(userId, challengeId, action) {
    if (!['accept', 'decline'].includes(action)) throw new AccountError(400, "Choose a valid challenge response.", "INVALID_CHALLENGE_ACTION");
    const now = this.now();
    const result = await mutateCollections(this.store, ["users", "friendships", "blocks", "challenges", "notifications"], database => {
      const challenge = database.challenges.find(candidate => candidate.id === challengeId && candidate.toUserId === userId);
      if (!challenge) throw new AccountError(404, "Challenge not found.", "CHALLENGE_NOT_FOUND");
      const challenger = database.users.find(candidate => candidate.id === challenge.fromUserId);
      const receiver = database.users.find(candidate => candidate.id === userId);
      if (action === "accept" && challenge.status === "accepted" && challenge.matchId) {
        if (typeof this.createPrivateMatch !== "function") throw new AccountError(503, "Private games are temporarily unavailable.", "PRIVATE_MATCH_UNAVAILABLE");
        const match = this.createPrivateMatch(challenger, receiver, { ...challenge.settings, matchId: challenge.matchId });
        return { otherId: challenger.id, match, alreadyAccepted: true };
      }
      if (challenge.status !== "pending") throw new AccountError(409, "This challenge is no longer pending.", "CHALLENGE_NOT_PENDING");
      if (challenge.expiresAt <= now) {
        challenge.status = "expired";
        throw new AccountError(410, "This challenge expired.", "CHALLENGE_EXPIRED");
      }
      if (isBlocked(database, userId, challenger.id) || !database.friendships.some(friendship => hasPair(friendship, userId, challenger.id))) {
        challenge.status = "cancelled";
        throw new AccountError(403, "You cannot interact with this user.", "INTERACTION_BLOCKED");
      }
      if (action === "decline") {
        challenge.status = "declined";
        challenge.updatedAt = now;
        notification(database, challenger.id, "challenge-declined", `${receiver.username} declined your challenge.`, receiver, challenge.id);
        return { otherId: challenger.id, match: null };
      }
      if (this.activeMatchFor(userId)?.game?.status === "active" || this.activeMatchFor(challenger.id)?.game?.status === "active") {
        throw new AccountError(409, "One of the players is already in a game.", "PLAYER_IN_GAME");
      }
      if (typeof this.createPrivateMatch !== "function") throw new AccountError(503, "Private games are temporarily unavailable.", "PRIVATE_MATCH_UNAVAILABLE");
      challenge.matchId = challenge.matchId || challenge.id;
      const match = this.createPrivateMatch(challenger, receiver, { ...challenge.settings, matchId: challenge.matchId });
      challenge.status = "accepted";
      challenge.updatedAt = now;
      notification(database, challenger.id, "challenge-accepted", `${receiver.username} accepted your challenge.`, receiver, challenge.id, { matchId: match.id });
      return { otherId: challenger.id, match, alreadyAccepted: false };
    });
    if (!result.alreadyAccepted) await this.publish([userId, result.otherId], { type: action === "accept" ? "challenge-accepted" : "challenge-declined", challengeId, matchId: result.match?.id || null });
    return { social: await this.overview(userId), match: result.match ? result.match.id : null };
  }

  async cancelChallenge(userId, challengeId) {
    const now = this.now();
    const result = await mutateCollections(this.store, ["challenges"], database => {
      const challenge = database.challenges.find(candidate => candidate.id === challengeId && candidate.fromUserId === userId && candidate.status === "pending");
      if (!challenge) throw new AccountError(404, "Challenge not found.", "CHALLENGE_NOT_FOUND");
      challenge.status = "cancelled";
      challenge.updatedAt = now;
      return { otherId: challenge.toUserId };
    });
    await this.publish([userId, result.otherId], { type: "challenge-cancelled", challengeId });
    return this.overview(userId);
  }

  async expireChallenges() {
    const now = this.now();
    if (typeof this.store.expireChallenges === "function") {
      const expired = await this.store.expireChallenges(now);
      const affected = [...new Set(expired.flatMap(challenge => [challenge.fromUserId, challenge.toUserId]))];
      if (affected.length) await this.publish(affected, { type: "challenge-expired" });
      return expired.length;
    }
    const affected = await mutateCollections(this.store, ["challenges", "notifications"], database => {
      const userIds = new Set();
      for (const challenge of database.challenges) {
        if (challenge.status !== "pending" || challenge.expiresAt > now) continue;
        challenge.status = "expired";
        challenge.updatedAt = now;
        userIds.add(challenge.fromUserId);
        userIds.add(challenge.toUserId);
        notification(database, challenge.fromUserId, "challenge-expired", "Your challenge expired.", null, challenge.id);
      }
      return [...userIds];
    });
    if (affected.length) await this.publish(affected, { type: "challenge-expired" });
    return affected.length;
  }
}
