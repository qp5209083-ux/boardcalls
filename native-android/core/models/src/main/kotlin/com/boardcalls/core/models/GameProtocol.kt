package com.boardcalls.core.models

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

// ── Pieces and Board ──────────────────────────────────────────────────────

@Serializable
data class Piece(val type: String, val color: String)

typealias Board = List<List<Piece?>>

// ── Game State (mirrors chess-engine.js createGame) ───────────────────────

@Serializable
data class CastlingRights(val k: Boolean = true, val q: Boolean = true)

@Serializable
data class MoveCoord(val row: Int, val col: Int)

@Serializable
data class MoveRecord(
    val from: MoveCoord,
    val to: MoveCoord,
    val promotion: String? = null,
    val color: String? = null,
    val piece: String? = null,
    val notation: String? = null,
)

@Serializable
data class GameState(
    val board: Board,
    val turn: String,
    val castling: Map<String, CastlingRights> = emptyMap(),
    val enPassant: MoveCoord? = null,
    val halfmove: Int = 0,
    val fullmove: Int = 1,
    val status: String = "active",
    val winner: String? = null,
    val lastMove: MoveCoord? = null,
    val clocks: Map<String, Double> = emptyMap(),
    @SerialName("positionKeys") val positionKeys: List<String> = emptyList(),
)

// ── Match Snapshot (from match-service.mjs snapshot()) ────────────────────

@Serializable
data class OpponentInfo(
    val username: String,
    val avatar: String? = null,
    val countryCode: String? = null,
    val rating: Int = 1200,
    val role: String = "user",
)

@Serializable
data class TimingInfo(
    val serverNow: Long,
    val turnStartedAt: Long,
    val turnDeadlineAt: Long? = null,
)

@Serializable
data class ChatMessage(
    val id: String,
    val text: String,
    val username: String,
    val createdAt: Long,
    val mine: Boolean = false,
)

@Serializable
data class RatingResult(
    val before: Int = 0,
    val after: Int = 0,
)

@Serializable
data class MatchSnapshot(
    val id: String,
    val playerColor: String,
    val opponent: OpponentInfo,
    val minutes: Int,
    val mode: String = "chat",
    val rated: Boolean = true,
    val source: String = "matchmaking",
    val revision: Int = 0,
    val positionRevision: Int = 0,
    val timing: TimingInfo,
    val game: GameState,
    val messages: List<ChatMessage> = emptyList(),
    val ratingResult: RatingResult? = null,
    val drawOffer: Boolean = false,
    val drawOfferPending: Boolean = false,
)

// ── Rematch ───────────────────────────────────────────────────────────────

@Serializable
data class RematchSettings(
    val minutes: Int,
    val mode: String = "chat",
    val rated: Boolean = true,
    val color: String = "swap",
)

@Serializable
data class RematchRequestView(
    val id: String,
    val direction: String,
    val previousMatchId: String,
    val player: OpponentInfo,
    val settings: RematchSettings,
    val status: String = "pending",
    val createdAt: Long,
    val expiresAt: Long,
)

// ── Matchmaking API Models ────────────────────────────────────────────────

@Serializable
data class MatchmakingJoinRequest(
    val minutes: Int,
    val mode: String = "chat",
)

@Serializable
data class MatchmakingStatusResponse(
    val status: String,
    val minutes: Int? = null,
    val mode: String? = null,
)

@Serializable
data class MoveRequestBody(
    val from: String,
    val to: String,
    val promotion: String? = null,
    val clientMoveId: String? = null,
    @SerialName("expectedPositionRevision") val expectedPositionRevision: Int? = null,
)

@Serializable
data class DrawRequestBody(
    val action: String,
)

// ── WebSocket Client -> Server Events ─────────────────────────────────────

@Serializable
data class PingPayload(@SerialName("sentAt") val sentAt: Long = 0)

@Serializable
data class ClientMove(
    val from: MoveCoord,
    val to: MoveCoord,
    val promotion: String? = null,
)

@Serializable
data class MovePayload(
    @SerialName("requestId") val requestId: String,
    val move: ClientMove,
    @SerialName("expectedPositionRevision") val expectedPositionRevision: Int? = null,
    @SerialName("expectedRevision") val expectedRevision: Int? = null,
)

@Serializable
data class RematchResponsePayload(
    @SerialName("requestId") val requestId: String,
    val action: String,
)

@Serializable
data class RematchCancelPayload(
    @SerialName("requestId") val requestId: String,
)

// ── WebSocket Server -> Client Events ─────────────────────────────────────

@Serializable
data class ReadyPayload(
    val match: MatchSnapshot,
    val rtcConfig: String? = null,
    @SerialName("serverNow") val serverNow: Long,
)

@Serializable
data class PongPayload(
    @SerialName("sentAt") val sentAt: Long = 0,
    @SerialName("serverNow") val serverNow: Long,
)

@Serializable
data class MatchSnapshotPayload(
    val cause: String = "sync",
    @SerialName("requestId") val requestId: String? = null,
    val match: MatchSnapshot,
)

@Serializable
data class ErrorPayload(
    val message: String = "Request failed",
    val code: String = "UNKNOWN_ERROR",
    val status: Int = 500,
    @SerialName("requestId") val requestId: String? = null,
    val match: MatchSnapshot? = null,
)

@Serializable
data class PeerPresencePayload(
    val connected: Boolean = false,
)

@Serializable
data class RematchEventPayload(
    val request: RematchRequestView,
)

@Serializable
data class RematchErrorPayload(
    val message: String = "Rematch failed",
    val code: String = "REMATCH_FAILED",
    val status: Int = 500,
)

// ── Sealed Event Type Helpers ─────────────────────────────────────────────

object ServerEventTypes {
    const val READY = "ready"
    const val PONG = "pong"
    const val MATCH_SNAPSHOT = "match-snapshot"
    const val ERROR = "error"
    const val PEER_PRESENCE = "peer-presence"
    const val REMATCH_REQUEST = "rematch-request"
    const val REMATCH_ACCEPTED = "rematch-accepted"
    const val REMATCH_DECLINED = "rematch-declined"
    const val REMATCH_CANCELLED = "rematch-cancelled"
    const val REMATCH_EXPIRED = "rematch-expired"
    const val REMATCH_ERROR = "rematch-error"
}

object ClientEventTypes {
    const val PING = "ping"
    const val MOVE = "move"
    const val REMATCH_REQUEST = "rematch-request"
    const val REMATCH_RESPONSE = "rematch-response"
    const val REMATCH_CANCEL = "rematch-cancel"
}

// ── Error Codes ───────────────────────────────────────────────────────────

object GameErrorCodes {
    const val AUTH_REQUIRED = "AUTH_REQUIRED"
    const val ORIGIN_BLOCKED = "ORIGIN_BLOCKED"
    const val RATE_LIMITED = "RATE_LIMITED"
    const val MATCH_NOT_FOUND = "MATCH_NOT_FOUND"
    const val MATCH_COMPLETE = "MATCH_COMPLETE"
    const val STALE_MATCH_REVISION = "STALE_MATCH_REVISION"
    const val NOT_YOUR_TURN = "NOT_YOUR_TURN"
    const val ILLEGAL_MOVE = "ILLEGAL_MOVE"
    const val INVALID_MESSAGE = "INVALID_MESSAGE"
    const val MESSAGE_BLOCKED = "MESSAGE_BLOCKED"
    const val REALTIME_RATE_LIMITED = "REALTIME_RATE_LIMITED"
    const val INVALID_REALTIME_MESSAGE = "INVALID_REALTIME_MESSAGE"
    const val MOVE_ID_REQUIRED = "MOVE_ID_REQUIRED"
}

// ── Game Status Helpers ───────────────────────────────────────────────────

object GameStatus {
    const val ACTIVE = "active"
    const val CHECKMATE = "checkmate"
    const val DRAW = "draw"
    const val RESIGNED = "resigned"
    const val TIMEOUT = "timeout"
    const val STALEMATE = "stalemate"

    fun isTerminated(status: String): Boolean = status != ACTIVE
    fun winnerColor(status: String, statusWinner: String?): String? =
        if (status == CHECKMATE || status == RESIGNED || status == TIMEOUT) statusWinner else null
}

// ── Algebraic Coordinate Helpers ──────────────────────────────────────────

private val files = listOf("a", "b", "c", "d", "e", "f", "g", "h")

fun toAlgebraic(row: Int, col: Int): String = "${files[col]}${8 - row}"

data class AlgebraicCoord(val row: Int, val col: Int)

fun fromAlgebraic(square: String): AlgebraicCoord? {
    if (square.length < 2) return null
    val col = files.indexOfFirst { it[0] == square[0].lowercase()[0] }
    if (col < 0) return null
    val rank = square[1].digitToIntOrNull() ?: return null
    return AlgebraicCoord(row = 8 - rank, col = col)
}

// ── JSON instance ─────────────────────────────────────────────────────────

val gameProtocolJson: Json = Json {
    ignoreUnknownKeys = true
    explicitNulls = false
    coerceInputValues = true
}
