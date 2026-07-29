package com.boardcalls.feature.game

import com.boardcalls.core.models.AppError
import com.boardcalls.core.models.ErrorPayload
import com.boardcalls.core.models.FeatureReadiness
import com.boardcalls.core.models.GameErrorCodes
import com.boardcalls.core.models.GameStatus
import com.boardcalls.core.models.MatchSnapshot
import com.boardcalls.core.models.RematchRequestView
import com.boardcalls.core.models.SocketStatus
import com.boardcalls.core.models.gameProtocolJson
import com.boardcalls.core.networking.BoardCallsHttpClient
import com.boardcalls.core.networking.BoardCallsWebSocketClient
import com.boardcalls.core.networking.NetworkResult
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.decodeFromJsonElement

sealed interface GameConnection {
    data object Disconnected : GameConnection
    data object Connecting : GameConnection
    data class Connected(val snapshot: MatchSnapshot) : GameConnection
    data object Reconnecting : GameConnection
    data class Error(val message: String) : GameConnection
}

sealed interface GameActionState {
    data object None : GameActionState
    data object Resigning : GameActionState
    data object OfferingDraw : GameActionState
    data object AcceptingDraw : GameActionState
    data object DecliningDraw : GameActionState
    data object RequestingRematch : GameActionState
    data class RespondingRematch(val action: String) : GameActionState
}

data class PendingMove(
    val requestId: String,
    val fromRow: Int, val fromCol: Int,
    val toRow: Int, val toCol: Int,
    val promotion: String? = null,
)

sealed interface GameEvent {
    data class SnapshotUpdate(val snapshot: MatchSnapshot, val cause: String) : GameEvent
    data class MoveAccepted(val snapshot: MatchSnapshot) : GameEvent
    data class MoveRejected(val error: ErrorPayload) : GameEvent
    data class Error(val error: ErrorPayload) : GameEvent
    data class PeerPresence(val connected: Boolean) : GameEvent
    data class RematchReceived(val request: RematchRequestView) : GameEvent
    data class RematchAccepted(val request: RematchRequestView, val newMatch: MatchSnapshot) : GameEvent
    data class RematchDeclined(val request: RematchRequestView) : GameEvent
    data class RematchCancelled(val request: RematchRequestView) : GameEvent
    data class RematchExpired(val request: RematchRequestView) : GameEvent
    data class RematchError(val message: String) : GameEvent
}

interface GameRepository {
    val readiness: Flow<FeatureReadiness>
    val connectionState: StateFlow<GameConnection>
    val gameEvents: SharedFlow<GameEvent>
    val lastSnapshot: StateFlow<MatchSnapshot?>
    val pendingMove: StateFlow<PendingMove?>
    val actionState: StateFlow<GameActionState>

    fun connect(matchId: String)
    fun disconnect()
    fun sendMove(fromRow: Int, fromCol: Int, toRow: Int, toCol: Int, promotion: String?)
    fun resign()
    fun offerDraw()
    fun acceptDraw()
    fun declineDraw()
    fun requestRematch()
    fun respondRematch(requestId: String, action: String)
    fun cancelRematch(requestId: String)
}

class DefaultGameRepository(
    private val webSocketClient: BoardCallsWebSocketClient,
    private val httpClient: BoardCallsHttpClient,
    private val scope: CoroutineScope,
    private val json: Json = gameProtocolJson,
) : GameRepository {
    override val readiness: Flow<FeatureReadiness> = MutableStateFlow(
        FeatureReadiness(isReady = true, message = "Game transport is active."),
    )

    private val _connectionState = MutableStateFlow<GameConnection>(GameConnection.Disconnected)
    override val connectionState: StateFlow<GameConnection> = _connectionState.asStateFlow()

    private val _gameEvents = MutableSharedFlow<GameEvent>(extraBufferCapacity = 32)
    override val gameEvents: SharedFlow<GameEvent> = _gameEvents.asSharedFlow()

    private val _lastSnapshot = MutableStateFlow<MatchSnapshot?>(null)
    override val lastSnapshot: StateFlow<MatchSnapshot?> = _lastSnapshot.asStateFlow()

    private val _pendingMove = MutableStateFlow<PendingMove?>(null)
    override val pendingMove: StateFlow<PendingMove?> = _pendingMove.asStateFlow()

    private val _actionState = MutableStateFlow<GameActionState>(GameActionState.None)
    override val actionState: StateFlow<GameActionState> = _actionState.asStateFlow()

    private var currentMatchId: String? = null
    private var job: Job? = null
    private var statusJob: Job? = null
    private var moveRequestCounter = 0L
    private var isReconnecting = false
    private var previousSocketStatus: SocketStatus? = null

    override fun connect(matchId: String) {
        if (currentMatchId == matchId && _connectionState.value is GameConnection.Connected) return
        disconnect()
        currentMatchId = matchId
        isReconnecting = false
        previousSocketStatus = null
        _connectionState.value = GameConnection.Connecting
        webSocketClient.connect("/api/realtime?matchId=$matchId")
        job = scope.launch { processWebSocketEvents() }
        statusJob = scope.launch { observeSocketStatus() }
    }

    override fun disconnect() {
        job?.cancel()
        job = null
        statusJob?.cancel()
        statusJob = null
        currentMatchId = null
        _connectionState.value = GameConnection.Disconnected
        _lastSnapshot.value = null
        _pendingMove.value = null
        _actionState.value = GameActionState.None
        isReconnecting = false
        previousSocketStatus = null
        webSocketClient.disconnect()
    }

    override fun sendMove(fromRow: Int, fromCol: Int, toRow: Int, toCol: Int, promotion: String?) {
        val state = _connectionState.value
        if (state !is GameConnection.Connected) return
        if (_pendingMove.value != null) return
        val snapshot = state.snapshot
        if (snapshot.game.status != GameStatus.ACTIVE) return
        if (snapshot.game.turn != snapshot.playerColor) return
        val requestId = "move-${++moveRequestCounter}-${System.currentTimeMillis()}"
        _pendingMove.value = PendingMove(requestId, fromRow, fromCol, toRow, toCol, promotion)
        val payload = buildJsonObject {
            put("type", "move")
            put("requestId", requestId)
            putJsonObject("move") {
                putJsonObject("from") { put("row", fromRow); put("col", fromCol) }
                putJsonObject("to") { put("row", toRow); put("col", toCol) }
                promotion?.let { put("promotion", it) }
            }
            put("expectedPositionRevision", snapshot.positionRevision)
        }.toString()
        webSocketClient.send(payload)
    }

    override fun resign() {
        val state = _connectionState.value
        if (state !is GameConnection.Connected) return
        if (_actionState.value != GameActionState.None) return
        _actionState.value = GameActionState.Resigning
        scope.launch {
            val path = "/api/matches/${state.snapshot.id}/resign"
            val result = httpClient.post(path, "{}")
            _actionState.value = GameActionState.None
            if (result is NetworkResult.Success) {
                parseSnapshotEvent(result.value, "resign")
            }
        }
    }

    override fun offerDraw() {
        val state = _connectionState.value
        if (state !is GameConnection.Connected) return
        if (_actionState.value != GameActionState.None) return
        _actionState.value = GameActionState.OfferingDraw
        scope.launch {
            val path = "/api/matches/${state.snapshot.id}/draw"
            val result = httpClient.post(path, """{"action":"offer"}""")
            _actionState.value = GameActionState.None
            if (result is NetworkResult.Success) parseSnapshotEvent(result.value, "draw-offer")
        }
    }

    override fun acceptDraw() {
        val state = _connectionState.value
        if (state !is GameConnection.Connected) return
        _actionState.value = GameActionState.AcceptingDraw
        scope.launch {
            val path = "/api/matches/${state.snapshot.id}/draw"
            val result = httpClient.post(path, """{"action":"accept"}""")
            _actionState.value = GameActionState.None
            if (result is NetworkResult.Success) parseSnapshotEvent(result.value, "draw-accept")
        }
    }

    override fun declineDraw() {
        val state = _connectionState.value
        if (state !is GameConnection.Connected) return
        _actionState.value = GameActionState.DecliningDraw
        scope.launch {
            val path = "/api/matches/${state.snapshot.id}/draw"
            val result = httpClient.post(path, """{"action":"decline"}""")
            _actionState.value = GameActionState.None
            if (result is NetworkResult.Success) parseSnapshotEvent(result.value, "draw-decline")
        }
    }

    override fun requestRematch() {
        if (currentMatchId == null) return
        if (_actionState.value != GameActionState.None) return
        _actionState.value = GameActionState.RequestingRematch
        webSocketClient.send(buildJsonObject { put("type", "rematch-request") }.toString())
        _actionState.value = GameActionState.None
    }

    override fun respondRematch(requestId: String, action: String) {
        if (currentMatchId == null) return
        _actionState.value = GameActionState.RespondingRematch(action)
        webSocketClient.send(buildJsonObject {
            put("type", "rematch-response")
            put("requestId", requestId)
            put("action", action)
        }.toString())
        _actionState.value = GameActionState.None
    }

    override fun cancelRematch(requestId: String) {
        if (currentMatchId == null) return
        webSocketClient.send(buildJsonObject {
            put("type", "rematch-cancel")
            put("requestId", requestId)
        }.toString())
    }

    private suspend fun observeSocketStatus() {
        webSocketClient.status.collect { status ->
            val prev = previousSocketStatus
            previousSocketStatus = status
            when {
                status == SocketStatus.Reconnecting -> {
                    isReconnecting = true
                    _connectionState.value = GameConnection.Reconnecting
                }
                status == SocketStatus.Disconnected && prev != null && currentMatchId != null && !isReconnecting -> {
                    _connectionState.value = GameConnection.Disconnected
                }
                status == SocketStatus.Disconnected && currentMatchId == null -> {
                    _connectionState.value = GameConnection.Disconnected
                }
            }
        }
    }

    private suspend fun processWebSocketEvents() {
        webSocketClient.events.collect { event ->
            when (event) {
                is com.boardcalls.core.networking.SocketEvent.Text -> handleTextEvent(event.payload)
                is com.boardcalls.core.networking.SocketEvent.Failure -> {
                    val msg = when (val e = event.error) {
                        is AppError.Connectivity -> e.message
                        is AppError.Http -> e.payload.error
                        is AppError.Serialization -> e.message
                        is AppError.Unexpected -> e.message
                    }
                    _connectionState.value = GameConnection.Error(msg)
                }
            }
        }
    }

    private suspend fun handleTextEvent(text: String) {
        try {
            val root = json.parseToJsonElement(text).jsonObject
            val type = root["type"]?.jsonPrimitive?.content ?: return
            when (type) {
                "ready" -> {
                    val ready = json.decodeFromJsonElement<com.boardcalls.core.models.ReadyPayload>(root)
                    if (isReconnecting) {
                        clearPendingActions()
                        isReconnecting = false
                    }
                    applySnapshot(ready.match)
                    _connectionState.value = GameConnection.Connected(ready.match)
                }
                "pong" -> { /* heartbeat, no action needed */ }
                "match-snapshot" -> {
                    val payload = json.decodeFromJsonElement<com.boardcalls.core.models.MatchSnapshotPayload>(root)
                    applySnapshot(payload.match)
                    val requestId = payload.requestId
                    if (requestId != null && _pendingMove.value?.requestId == requestId) {
                        _pendingMove.value = null
                        _gameEvents.emit(GameEvent.MoveAccepted(payload.match))
                    } else {
                        _gameEvents.emit(GameEvent.SnapshotUpdate(payload.match, payload.cause))
                    }
                }
                "error" -> {
                    val error = json.decodeFromJsonElement<ErrorPayload>(root)
                    if (isReconnecting) {
                        isReconnecting = false
                        clearPendingActions()
                        fetchSnapshotViaHttp(error.match)
                    } else if (error.requestId != null && _pendingMove.value?.requestId == error.requestId) {
                        _pendingMove.value = null
                        val errorMatch = error.match
                        if (error.code == GameErrorCodes.STALE_MATCH_REVISION && errorMatch != null) {
                            applySnapshot(errorMatch)
                        }
                        _gameEvents.emit(GameEvent.MoveRejected(error))
                    } else {
                        _gameEvents.emit(GameEvent.Error(error))
                    }
                }
                "peer-presence" -> {
                    val pp = json.decodeFromJsonElement<com.boardcalls.core.models.PeerPresencePayload>(root)
                    _gameEvents.emit(GameEvent.PeerPresence(pp.connected))
                }
                "rematch-request" -> {
                    val rp = json.decodeFromJsonElement<com.boardcalls.core.models.RematchEventPayload>(root)
                    _gameEvents.emit(GameEvent.RematchReceived(rp.request))
                }
                "rematch-accepted" -> {
                    val rp = json.decodeFromJsonElement<com.boardcalls.core.models.RematchEventPayload>(root)
                    val match = root["match"]?.let { json.decodeFromJsonElement<MatchSnapshot>(it) }
                    if (match != null) {
                        applySnapshot(match)
                        _gameEvents.emit(GameEvent.RematchAccepted(rp.request, match))
                    }
                }
                "rematch-declined" -> {
                    val rp = json.decodeFromJsonElement<com.boardcalls.core.models.RematchEventPayload>(root)
                    _gameEvents.emit(GameEvent.RematchDeclined(rp.request))
                }
                "rematch-cancelled" -> {
                    val rp = json.decodeFromJsonElement<com.boardcalls.core.models.RematchEventPayload>(root)
                    _gameEvents.emit(GameEvent.RematchCancelled(rp.request))
                }
                "rematch-expired" -> {
                    val rp = json.decodeFromJsonElement<com.boardcalls.core.models.RematchEventPayload>(root)
                    _gameEvents.emit(GameEvent.RematchExpired(rp.request))
                }
                "rematch-error" -> {
                    val msg = root["message"]?.jsonPrimitive?.content ?: "Rematch failed"
                    _gameEvents.emit(GameEvent.RematchError(msg))
                }
            }
        } catch (_: Exception) { /* ignore malformed events */ }
    }

    private fun applySnapshot(snapshot: MatchSnapshot) {
        val current = _lastSnapshot.value
        if (current != null && current.id == snapshot.id) {
            if (snapshot.revision < current.revision) return
            if (snapshot.revision == current.revision && snapshot.positionRevision <= current.positionRevision) return
        }
        _lastSnapshot.value = snapshot
        _connectionState.value = GameConnection.Connected(snapshot)
    }

    private fun clearPendingActions() {
        _pendingMove.value = null
        _actionState.value = GameActionState.None
    }

    private suspend fun fetchSnapshotViaHttp(fallbackMatch: MatchSnapshot?) {
        if (fallbackMatch != null && fallbackMatch.revision >= (_lastSnapshot.value?.revision ?: -1)) {
            applySnapshot(fallbackMatch)
            _gameEvents.emit(GameEvent.SnapshotUpdate(fallbackMatch, "reconnect-fallback"))
            return
        }
        val matchId = currentMatchId ?: return
        val result = httpClient.get("/api/matches/$matchId")
        if (result is NetworkResult.Success) {
            val snapshot = tryParseSnapshot(result.value)
            if (snapshot != null) {
                applySnapshot(snapshot)
                _gameEvents.emit(GameEvent.SnapshotUpdate(snapshot, "reconnect-http"))
            }
        }
        val current = _lastSnapshot.value
        if (current != null) {
            _connectionState.value = GameConnection.Connected(current)
        }
    }

    private suspend fun parseSnapshotEvent(responseBody: String, cause: String) {
        val snapshot = tryParseSnapshot(responseBody)
        if (snapshot != null) {
            applySnapshot(snapshot)
            _gameEvents.emit(GameEvent.SnapshotUpdate(snapshot, cause))
        }
    }

    private fun tryParseSnapshot(body: String): MatchSnapshot? = try {
        json.decodeFromString<MatchSnapshot>(body)
    } catch (_: Exception) { null }
}
