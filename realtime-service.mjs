import { WebSocket, WebSocketServer } from "ws";

const MAX_MESSAGE_BYTES = 64 * 1024;
const HEARTBEAT_MS = 30_000;
const CLOCK_TICK_MS = 250;
const MAX_BUFFERED_BYTES = 512 * 1024;
const MAX_PENDING_MESSAGES = 32;
const SOCKET_RATE_WINDOW_MS = 10_000;
const MATCH_MESSAGE_TYPES = new Set(["ping", "move", "rematch-request", "rematch-response", "rematch-cancel", "call-ready", "call-state", "call-leave", "signal"]);

function closeUpgrade(socket, status, message) {
  const body = String(message || "WebSocket connection rejected.");
  socket.write(
    `HTTP/1.1 ${status} ${status === 401 ? "Unauthorized" : "Forbidden"}\r\n`
    + "Connection: close\r\n"
    + "Content-Type: text/plain; charset=utf-8\r\n"
    + `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`
  );
  socket.destroy();
}

function send(socket, payload) {
  if (socket.readyState !== WebSocket.OPEN) return false;
  if (socket.bufferedAmount > MAX_BUFFERED_BYTES) {
    socket.close(4008, "Real-time client is too slow.");
    return false;
  }
  socket.send(JSON.stringify(payload));
  return true;
}

function consumeSocketBudget(socket, scope, maximum, now = Date.now()) {
  socket.rateBuckets ||= new Map();
  if (socket.rateBuckets.size > 16) {
    for (const [key, bucket] of socket.rateBuckets) if (bucket.expiresAt <= now) socket.rateBuckets.delete(key);
  }
  const current = socket.rateBuckets.get(scope);
  const bucket = current && current.expiresAt > now ? current : { count: 0, expiresAt: now + SOCKET_RATE_WINDOW_MS };
  bucket.count += 1;
  socket.rateBuckets.set(scope, bucket);
  return bucket.count <= maximum;
}

function rejectSocketFlood(socket) {
  send(socket, { type: "error", code: "REALTIME_RATE_LIMITED", message: "Too many real-time requests." });
  socket.close(4008, "Real-time rate limit exceeded.");
}

function shortText(value, maximum) {
  const text = String(value || "");
  return text.length <= maximum ? text : "";
}

function sanitizeSignal(payload) {
  if (!payload || typeof payload !== "object") return null;
  if (payload.kind === "description") {
    const type = payload.description?.type;
    const sdp = shortText(payload.description?.sdp, 48_000);
    if (!["offer", "answer", "rollback"].includes(type) || (type !== "rollback" && !sdp)) return null;
    return { kind: "description", description: { type, ...(sdp ? { sdp } : {}) } };
  }
  if (payload.kind === "candidate") {
    if (payload.candidate === null || payload.candidate?.candidate === "") return { kind: "candidate", candidate: null };
    const candidate = shortText(payload.candidate?.candidate, 8_000);
    if (!candidate) return null;
    return {
      kind: "candidate",
      candidate: {
        candidate,
        sdpMid: payload.candidate.sdpMid == null ? null : shortText(payload.candidate.sdpMid, 100),
        sdpMLineIndex: Number.isInteger(payload.candidate.sdpMLineIndex) ? payload.candidate.sdpMLineIndex : null,
        usernameFragment: payload.candidate.usernameFragment == null ? null : shortText(payload.candidate.usernameFragment, 256)
      }
    };
  }
  return null;
}

function publicError(error) {
  return {
    message: error?.message || "The real-time request failed.",
    code: error?.code || "REALTIME_REQUEST_FAILED",
    status: Number(error?.status) || 500
  };
}

export function createRealtimeService({
  server,
  accounts,
  matches,
  authenticateRequest,
  authorizeUser = async user => user,
  originAllowed,
  persistCompletedMatch,
  rtcConfigForUser,
  social = null
}) {
  const socketsByMatch = new Map();
  const socialSocketsByUser = new Map();
  const rematchTimers = new Map();
  const userRateBudgets = new Map();
  const websocketServer = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES, perMessageDeflate: false });

  const userBudgetFor = userId => {
    const now = Date.now();
    if (userRateBudgets.size && userRateBudgets.size % 128 === 0) {
      for (const [id, entry] of userRateBudgets) if (entry.expiresAt <= now) userRateBudgets.delete(id);
    }
    let budget = userRateBudgets.get(userId);
    if (!budget) {
      budget = { expiresAt: now + SOCKET_RATE_WINDOW_MS * 2 };
      userRateBudgets.set(userId, budget);
    }
    budget.expiresAt = now + SOCKET_RATE_WINDOW_MS * 2;
    return budget;
  };

  const roomFor = matchId => {
    let room = socketsByMatch.get(matchId);
    if (!room) {
      room = new Set();
      socketsByMatch.set(matchId, room);
    }
    return room;
  };

  const opponentsFor = socket => [...(socketsByMatch.get(socket.matchId) || [])]
    .filter(candidate => candidate !== socket && candidate.user.id !== socket.user.id && candidate.readyState === WebSocket.OPEN);

  const broadcastPresence = matchId => {
    const room = socketsByMatch.get(matchId) || [];
    for (const socket of room) {
      send(socket, {
        type: "peer-presence",
        connected: [...room].some(candidate => candidate !== socket && candidate.user.id !== socket.user.id && candidate.readyState === WebSocket.OPEN)
      });
    }
  };

  const broadcastMatch = (match, cause = "sync", requestId = null, actorId = null) => {
    if (!match) return;
    for (const socket of socketsByMatch.get(match.id) || []) {
      try {
        send(socket, {
          type: "match-snapshot",
          cause,
          requestId: actorId === socket.user.id ? requestId : null,
          match: matches.snapshot(match, socket.user.id).match
        });
      } catch (error) {
        send(socket, { type: "error", ...publicError(error), requestId: actorId === socket.user.id ? requestId : null });
      }
    }
    if (match.game.status !== "active") {
      for (const socket of socketsByMatch.get(match.id) || []) {
        send(socket, { type: "call-ended", reason: "match-complete" });
      }
    }
  };

  const broadcastRematch = (request, type) => {
    if (!request) return;
    for (const socket of socketsByMatch.get(request.previousMatchId) || []) {
      const view = matches.rematchRequestView(request, socket.user.id);
      if (view) send(socket, { type, request: view });
    }
  };

  const clearRematchTimer = requestId => {
    const timer = rematchTimers.get(requestId);
    if (timer) clearTimeout(timer);
    rematchTimers.delete(requestId);
  };

  const scheduleRematchExpiry = request => {
    clearRematchTimer(request.id);
    const delay = Math.max(0, request.expiresAt - matches.now()) + 10;
    const timer = setTimeout(() => {
      rematchTimers.delete(request.id);
      const expired = matches.expireRematch(request.id);
      if (expired) broadcastRematch(expired, "rematch-expired");
    }, delay);
    timer.unref?.();
    rematchTimers.set(request.id, timer);
  };

  const isOnline = userId => [...websocketServer.clients]
    .some(socket => socket.user?.id === userId && socket.readyState === WebSocket.OPEN);

  const onlineUserIds = () => new Set([...websocketServer.clients]
    .filter(socket => socket.readyState === WebSocket.OPEN && socket.user?.id)
    .map(socket => socket.user.id));

  const onlineCount = () => onlineUserIds().size;

  const broadcastOnlineCount = () => {
    const count = onlineCount();
    for (const sockets of socialSocketsByUser.values()) {
      for (const socket of sockets) send(socket, { type: "online-count", count });
    }
  };

  const broadcastSocialPresence = userId => {
    for (const sockets of socialSocketsByUser.values()) {
      for (const socket of sockets) send(socket, { type: "presence", userId, online: isOnline(userId) });
    }
  };

  const publishSocial = async (userIds, event = { type: "social-updated" }) => {
    for (const userId of new Set((userIds || []).filter(Boolean))) {
      let overview = null;
      try { overview = social ? await social.overview(userId) : null; } catch {}
      for (const socket of socialSocketsByUser.get(userId) || []) {
        send(socket, { type: "social-update", event, overview });
      }
    }
  };

  const handleMessage = async (socket, raw) => {
    let message;
    try {
      message = JSON.parse(raw.toString());
    } catch {
      return send(socket, { type: "error", code: "INVALID_REALTIME_MESSAGE", message: "Real-time messages must be valid JSON." });
    }
    if (!message || typeof message.type !== "string") return;

    socket.isAlive = true;
    const knownType = MATCH_MESSAGE_TYPES.has(message.type);
    const operation = knownType ? message.type : "unknown";
    const operationLimit = { ping: 30, move: 20, signal: 80, unknown: 10 }[operation] || 40;
    if (!consumeSocketBudget(socket, `operation:${operation}`, operationLimit)) return rejectSocketFlood(socket);
    if (!knownType) return send(socket, { type: "error", code: "INVALID_REALTIME_MESSAGE", message: "Unknown real-time message type." });
    if (message.type === "ping") {
      return send(socket, { type: "pong", sentAt: Number(message.sentAt) || 0, serverNow: Date.now() });
    }

    try {
      await authorizeUser(socket.user.id);
    } catch (error) {
      send(socket, { type: "error", ...publicError(error) });
      socket.close(4003, "Account access restricted.");
      return;
    }
    if (socket.cancelled || socket.replaced || socket.readyState !== WebSocket.OPEN) return;

    let match;
    try {
      match = matches.getForUser(socket.matchId, socket.user.id);
    } catch (error) {
      send(socket, { type: "error", ...publicError(error), requestId: shortText(message.requestId, 100) || null });
      return;
    }

    if (message.type === "move") {
      const requestId = shortText(message.requestId, 100);
      if (!requestId) return send(socket, { type: "error", code: "MOVE_ID_REQUIRED", message: "A move sequence ID is required." });
      try {
        matches.move(socket.user, match.id, {
          ...(message.move || {}),
          expectedPositionRevision: message.expectedPositionRevision,
          expectedRevision: message.expectedRevision,
          clientMoveId: requestId
        });
        await persistCompletedMatch(match);
        broadcastMatch(match, "move", requestId, socket.user.id);
      } catch (error) {
        let authoritativeMatch = null;
        try { authoritativeMatch = matches.snapshot(match, socket.user.id).match; } catch {}
        send(socket, { type: "error", ...publicError(error), requestId, match: authoritativeMatch });
      }
      return;
    }

    if (message.type === "rematch-request") {
      try {
        await persistCompletedMatch(match);
        const request = matches.requestRematch(socket.user, match.id);
        scheduleRematchExpiry(request);
        broadcastRematch(request, "rematch-request");
      } catch (error) {
        send(socket, { type: "rematch-error", ...publicError(error) });
      }
      return;
    }

    if (message.type === "rematch-response") {
      try {
        const result = matches.respondRematch(
          socket.user,
          match.id,
          shortText(message.requestId, 100),
          shortText(message.action, 20)
        );
        clearRematchTimer(result.request.id);
        if (!result.match) {
          broadcastRematch(result.request, "rematch-declined");
          return;
        }
        for (const participant of socketsByMatch.get(match.id) || []) {
          send(participant, {
            type: "rematch-accepted",
            request: matches.rematchRequestView(result.request, participant.user.id),
            match: matches.snapshot(result.match, participant.user.id).match
          });
        }
      } catch (error) {
        send(socket, { type: "rematch-error", ...publicError(error) });
      }
      return;
    }

    if (message.type === "rematch-cancel") {
      try {
        const request = matches.cancelRematch(socket.user, match.id, shortText(message.requestId, 100));
        clearRematchTimer(request.id);
        broadcastRematch(request, "rematch-cancelled");
      } catch (error) {
        send(socket, { type: "rematch-error", ...publicError(error) });
      }
      return;
    }

    if (message.type === "call-ready") {
      if (match.mode !== "call" || match.game.status !== "active") {
        return send(socket, { type: "error", code: "CALL_UNAVAILABLE", message: "Call Mode is not available for this match." });
      }
      socket.callReady = true;
      socket.cameraEnabled = Boolean(message.camera);
      for (const opponent of opponentsFor(socket)) {
        send(opponent, { type: "call-peer-ready", ready: true, camera: socket.cameraEnabled });
        if (opponent.callReady) send(socket, { type: "call-peer-ready", ready: true, camera: opponent.cameraEnabled });
      }
      return;
    }

    if (message.type === "call-state") {
      if (match.mode !== "call" || !socket.callReady) return;
      socket.cameraEnabled = Boolean(message.camera);
      for (const opponent of opponentsFor(socket)) {
        send(opponent, { type: "call-peer-state", camera: socket.cameraEnabled, mic: Boolean(message.mic) });
      }
      return;
    }

    if (message.type === "call-leave") {
      socket.callReady = false;
      socket.cameraEnabled = false;
      for (const opponent of opponentsFor(socket)) send(opponent, { type: "call-peer-left" });
      return;
    }

    if (message.type === "signal") {
      if (match.mode !== "call" || !socket.callReady) return;
      const signal = sanitizeSignal(message.signal);
      if (!signal) return send(socket, { type: "error", code: "INVALID_CALL_SIGNAL", message: "The call signal was rejected." });
      for (const opponent of opponentsFor(socket)) {
        if (opponent.callReady) send(opponent, { type: "signal", signal });
      }
    }
  };

  const enqueueMessage = (socket, raw, handler) => {
    if (!consumeSocketBudget(socket, "all", 120)
      || !consumeSocketBudget(userBudgetFor(socket.user.id), "all", 160)
      || (socket.pendingMessages || 0) >= MAX_PENDING_MESSAGES) {
      rejectSocketFlood(socket);
      return;
    }
    socket.pendingMessages = (socket.pendingMessages || 0) + 1;
    socket.messageChain = (socket.messageChain || Promise.resolve())
      .then(() => {
        if (socket.cancelled || socket.replaced || socket.readyState !== WebSocket.OPEN) return;
        return handler(socket, raw);
      })
      .catch(() => send(socket, { type: "error", code: "REALTIME_REQUEST_FAILED", message: "The real-time request failed." }))
      .finally(() => { socket.pendingMessages = Math.max(0, (socket.pendingMessages || 1) - 1); });
  };

  const handleSocialMessage = async (socket, raw) => {
    let message;
    try { message = JSON.parse(raw.toString()); } catch { return; }
    socket.isAlive = true;
    if (!message || message.type !== "ping") return;
    if (!consumeSocketBudget(socket, "operation:ping", 30)) return rejectSocketFlood(socket);
    send(socket, { type: "pong", sentAt: Number(message.sentAt) || 0, serverNow: Date.now() });
  };

  websocketServer.on("connection", async (socket, request, context) => {
    if (context.kind === "social") {
      socket.user = context.user;
      socket.channel = "social";
      socket.isAlive = true;
      let sockets = socialSocketsByUser.get(socket.user.id);
      if (!sockets) {
        sockets = new Set();
        socialSocketsByUser.set(socket.user.id, sockets);
      }
      if (sockets.size >= 3) {
        socket.close(4008, "Too many social connections.");
        return;
      }
      sockets.add(socket);
      let overview = null;
      try { overview = social ? await social.overview(socket.user.id) : null; } catch {}
      send(socket, { type: "social-ready", overview, onlineCount: onlineCount(), serverNow: Date.now() });
      broadcastSocialPresence(socket.user.id);
      broadcastOnlineCount();
      socket.on("pong", () => { socket.isAlive = true; });
      socket.on("message", raw => enqueueMessage(socket, raw, handleSocialMessage));
      socket.on("close", () => {
        socket.cancelled = true;
        const current = socialSocketsByUser.get(socket.user.id);
        current?.delete(socket);
        if (!current?.size) socialSocketsByUser.delete(socket.user.id);
        broadcastSocialPresence(socket.user.id);
        broadcastOnlineCount();
      });
      return;
    }
    socket.user = context.user;
    socket.matchId = context.match.id;
    socket.isAlive = true;
    socket.callReady = false;
    socket.cameraEnabled = false;

    const room = roomFor(socket.matchId);
    for (const existing of room) {
      if (existing.user.id === socket.user.id) {
        existing.replaced = true;
        existing.cancelled = true;
        existing.close(4001, "Replaced by a newer match connection.");
      }
    }
    room.add(socket);
    broadcastOnlineCount();

    send(socket, {
      type: "ready",
      match: matches.snapshot(context.match, socket.user.id).match,
      rtcConfig: context.match.mode === "call" ? rtcConfigForUser(socket.user.id) : null,
      serverNow: Date.now()
    });
    const pendingRematch = matches.pendingRematchFor(context.match.id, socket.user.id);
    if (pendingRematch) send(socket, { type: "rematch-request", request: pendingRematch });
    broadcastPresence(socket.matchId);

    socket.on("pong", () => { socket.isAlive = true; });
    socket.on("message", raw => enqueueMessage(socket, raw, handleMessage));
    socket.on("close", () => {
      socket.cancelled = true;
      const currentRoom = socketsByMatch.get(socket.matchId);
      currentRoom?.delete(socket);
      if (!currentRoom?.size) socketsByMatch.delete(socket.matchId);
      else {
        if (socket.callReady && !socket.replaced) {
          for (const opponent of opponentsFor(socket)) send(opponent, { type: "call-peer-left" });
        }
        broadcastPresence(socket.matchId);
      }
      broadcastOnlineCount();
    });
  });

  const upgradeHandler = async (request, socket, head) => {
    let url;
    try { url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`); } catch { return closeUpgrade(socket, 403, "Invalid WebSocket URL."); }
    if (!["/api/realtime", "/api/social-realtime"].includes(url.pathname)) return closeUpgrade(socket, 403, "Unknown WebSocket endpoint.");
    if (!originAllowed(request)) return closeUpgrade(socket, 403, "Cross-origin WebSocket blocked.");

    try {
      const user = await authenticateRequest(request);
      if (!user) return closeUpgrade(socket, 401, "Please log in to continue.");
      if (url.pathname === "/api/social-realtime") {
        websocketServer.handleUpgrade(request, socket, head, upgraded => {
          websocketServer.emit("connection", upgraded, request, { kind: "social", user });
        });
        return;
      }
      const match = matches.getForUser(url.searchParams.get("matchId"), user.id);
      websocketServer.handleUpgrade(request, socket, head, upgraded => {
        websocketServer.emit("connection", upgraded, request, { kind: "match", user, match });
      });
    } catch (error) {
      closeUpgrade(socket, error?.status === 401 ? 401 : 403, error?.message || "Match access denied.");
    }
  };

  server.on("upgrade", upgradeHandler);

  const heartbeat = setInterval(() => {
    for (const socket of websocketServer.clients) {
      if (!socket.isAlive) {
        socket.terminate();
        continue;
      }
      socket.isAlive = false;
      socket.ping();
    }
  }, HEARTBEAT_MS);
  heartbeat.unref?.();

  const clockTicker = setInterval(() => {
    for (const [matchId, room] of socketsByMatch) {
      const socket = [...room].find(candidate => candidate.readyState === WebSocket.OPEN);
      if (!socket) continue;
      let match;
      try { match = matches.getForUser(matchId, socket.user.id); } catch { continue; }
      const previousStatus = match.game.status;
      matches.syncClock(match);
      if (previousStatus === "active" && match.game.status !== "active") {
        void persistCompletedMatch(match).then(() => broadcastMatch(match, "timeout")).catch(error => {
          console.error("Could not persist timed-out match", error);
        });
      }
    }
  }, CLOCK_TICK_MS);
  clockTicker.unref?.();

  const close = () => {
    clearInterval(heartbeat);
    clearInterval(clockTicker);
    for (const timer of rematchTimers.values()) clearTimeout(timer);
    rematchTimers.clear();
    for (const socket of websocketServer.clients) socket.close(1001, "Server shutting down.");
    websocketServer.close();
  };
  server.once("close", close);

  const disconnectUser = (userId, reason = "Account connection closed") => {
    for (const socket of websocketServer.clients) {
      if (socket.user?.id === userId) socket.close(4003, String(reason).slice(0, 120));
    }
  };

  return { broadcastMatch, publishSocial, isOnline, onlineCount, disconnectUser, close, websocketServer };
}
