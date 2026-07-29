package com.boardcalls.feature.game

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.boardcalls.core.models.ChatMessage
import com.boardcalls.core.models.GameStatus
import com.boardcalls.core.models.MatchSnapshot
import com.boardcalls.core.models.RematchRequestView
import com.boardcalls.core.models.FeatureReadiness
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

data class ClockDisplay(
    val white: String,
    val black: String,
    val activeColor: String?,
)

data class QueuedPremove(
    val id: String,
    val order: Int,
    val from: Pair<Int, Int>,
    val to: Pair<Int, Int>,
    val promotion: String? = null,
    val queuedAtPositionRevision: Int,
)

data class GameUiState(
    val snapshot: MatchSnapshot? = null,
    val connection: GameConnection = GameConnection.Disconnected,
    val clock: ClockDisplay = ClockDisplay("--:--", "--:--", null),
    val selectedSquare: Pair<Int, Int>? = null,
    val legalSquares: Set<Pair<Int, Int>> = emptySet(),
    val premoveQueue: List<QueuedPremove> = emptyList(),
    val lastMoveFrom: Pair<Int, Int>? = null,
    val lastMoveTo: Pair<Int, Int>? = null,
    val pendingMove: PendingMove? = null,
    val actionState: GameActionState = GameActionState.None,
    val showResultDialog: Boolean = false,
    val resultTitle: String? = null,
    val resultSubtitle: String? = null,
    val showPromotionDialog: Boolean = false,
    val promotionFrom: Pair<Int, Int>? = null,
    val promotionTo: Pair<Int, Int>? = null,
    val showResignConfirm: Boolean = false,
    val incomingRematch: RematchRequestView? = null,
    val events: List<GameEvent> = emptyList(),
)

@Suppress("TooManyFunctions")
class GameViewModel(
    private val repository: GameRepository,
) : ViewModel() {
    val readiness: StateFlow<FeatureReadiness> = repository.readience.stateIn(
        scope = viewModelScope,
        started = SharingStarted.WhileSubscribed(5_000),
        initialValue = FeatureReadiness(isReady = true, message = "Game active."),
    )

    private val _uiState = MutableStateFlow(GameUiState())
    val uiState: StateFlow<GameUiState> = _uiState.asStateFlow()

    private var clockJob: Job? = null
    private var appliedPremoveRevision: Int? = null
    private var premoveCounter = 0

    fun connect(matchId: String) {
        repository.connect(matchId)
        viewModelScope.launch {
            repository.connectionState.collect { conn ->
                _uiState.value = _uiState.value.copy(connection = conn)
                when (conn) {
                    is GameConnection.Connected -> {
                        applySnapshot(conn.snapshot)
                        startClock()
                    }
                    is GameConnection.Reconnecting -> stopClock()
                    is GameConnection.Disconnected -> {
                        stopClock()
                        _uiState.value = _uiState.value.copy(premoveQueue = emptyList(), selectedSquare = null, legalSquares = emptySet())
                    }
                    else -> {}
                }
            }
        }
        viewModelScope.launch {
            repository.gameEvents.collect { event ->
                handleEvent(event)
            }
        }
        viewModelScope.launch {
            repository.lastSnapshot.collect { snap ->
                if (snap != null) applySnapshot(snap)
            }
        }
        viewModelScope.launch {
            repository.pendingMove.collect { pm ->
                _uiState.value = _uiState.value.copy(pendingMove = pm)
            }
        }
        viewModelScope.launch {
            repository.actionState.collect { act ->
                _uiState.value = _uiState.value.copy(actionState = act)
            }
        }
    }

    fun selectSquare(row: Int, col: Int) {
        val state = _uiState.value
        val snapshot = state.snapshot ?: return
        if (snapshot.game.status != GameStatus.ACTIVE) return
        if (state.pendingMove != null) return
        if (snapshot.game.turn != snapshot.playerColor) {
            selectPremoveSquare(state, snapshot, row, col)
            return
        }

        if (state.selectedSquare != null) {
            val (fromRow, fromCol) = state.selectedSquare
            if (fromRow == row && fromCol == col) {
                _uiState.value = state.copy(selectedSquare = null, legalSquares = emptySet())
                return
            }
            val move = ChessRules.legalMovesFor(snapshot.game, fromRow, fromCol).firstOrNull { it.toRow == row && it.toCol == col }
            if (move != null) {
                val isPromotion = move.promotion != null
                if (isPromotion) {
                    _uiState.value = state.copy(
                        showPromotionDialog = true,
                        promotionFrom = fromRow to fromCol,
                        promotionTo = row to col,
                        selectedSquare = null,
                        legalSquares = emptySet(),
                    )
                } else {
                    repository.sendMove(fromRow, fromCol, row, col, null)
                    _uiState.value = state.copy(selectedSquare = null, legalSquares = emptySet(), premoveQueue = emptyList())
                }
                return
            }
        }

        val piece = snapshot.game.board[row][col]
        if (piece?.color == snapshot.playerColor) {
            val moves = legalSquaresFor(snapshot, row, col)
            _uiState.value = state.copy(selectedSquare = row to col, legalSquares = moves)
        } else {
            _uiState.value = state.copy(selectedSquare = null, legalSquares = emptySet())
        }
    }

    private fun selectPremoveSquare(state: GameUiState, snapshot: MatchSnapshot, row: Int, col: Int) {
        val projected = ChessRules.projectedGame(snapshot.game, state.premoveQueue, snapshot.playerColor)
        state.selectedSquare?.let { selected ->
            if (selected == (row to col)) {
                _uiState.value = state.copy(selectedSquare = null, legalSquares = emptySet())
                return
            }
            val move = ChessRules.premoveMovesFor(projected, selected.first, selected.second)
                .firstOrNull { it.toRow == row && it.toCol == col }
            if (move != null) {
                val promotion = move.promotion ?: if (projected.board[selected.first][selected.second]?.type == "p" && (row == 0 || row == 7)) "q" else null
                val order = ++premoveCounter
                val queued = QueuedPremove("premove-$order", order, selected, row to col, promotion, snapshot.positionRevision)
                _uiState.value = state.copy(
                    selectedSquare = null,
                    legalSquares = emptySet(),
                    premoveQueue = (state.premoveQueue + queued).takeLast(PREMOVE_QUEUE_CAP),
                )
                return
            }
        }
        val piece = projected.board.getOrNull(row)?.getOrNull(col)
        if (piece?.color == snapshot.playerColor) {
            _uiState.value = state.copy(selectedSquare = row to col, legalSquares = premoveSquaresFor(projected, snapshot.playerColor, row, col))
        } else {
            _uiState.value = state.copy(selectedSquare = null, legalSquares = emptySet())
        }
    }

    fun undoLastPremove() {
        _uiState.value = _uiState.value.copy(premoveQueue = _uiState.value.premoveQueue.dropLast(1), selectedSquare = null, legalSquares = emptySet())
    }

    fun clearPremoves() {
        _uiState.value = _uiState.value.copy(premoveQueue = emptyList(), selectedSquare = null, legalSquares = emptySet())
    }

    fun promote(piece: String) {
        val state = _uiState.value
        val from = state.promotionFrom ?: return
        val to = state.promotionTo ?: return
        repository.sendMove(from.first, from.second, to.first, to.second, piece)
        _uiState.value = state.copy(showPromotionDialog = false, promotionFrom = null, promotionTo = null, premoveQueue = emptyList())
    }

    fun cancelPromotion() {
        _uiState.value = _uiState.value.copy(
            showPromotionDialog = false, promotionFrom = null, promotionTo = null,
            selectedSquare = null, legalSquares = emptySet(),
        )
    }

    fun requestResign() {
        _uiState.value = _uiState.value.copy(showResignConfirm = true)
    }

    fun confirmResign() {
        _uiState.value = _uiState.value.copy(showResignConfirm = false, premoveQueue = emptyList())
        repository.resign()
    }

    fun cancelResign() {
        _uiState.value = _uiState.value.copy(showResignConfirm = false)
    }

    fun offerDraw() = repository.offerDraw()
    fun acceptDraw() = repository.acceptDraw()
    fun declineDraw() = repository.declineDraw()

    fun requestRematch() = repository.requestRematch()
    fun acceptRematch(requestId: String) = repository.respondRematch(requestId, "accept")
    fun declineRematch(requestId: String) = repository.respondRematch(requestId, "decline")
    fun cancelRematch(requestId: String) = repository.cancelRematch(requestId)

    fun dismissResult() {
        _uiState.value = _uiState.value.copy(showResultDialog = false, resultTitle = null, resultSubtitle = null)
    }

    fun dismissRematch() {
        _uiState.value = _uiState.value.copy(incomingRematch = null)
    }

    override fun onCleared() {
        stopClock()
        repository.disconnect()
        super.onCleared()
    }

    private fun applySnapshot(snapshot: MatchSnapshot) {
        val previous = _uiState.value.snapshot
        if (previous != null && previous.id == snapshot.id) {
            if (snapshot.revision < previous.revision) return
            if (snapshot.revision == previous.revision && snapshot.positionRevision < previous.positionRevision) return
        }
        var nextState = _uiState.value
        val resetPremove = previous != null && (
            previous.id != snapshot.id || previous.playerColor != snapshot.playerColor ||
                snapshot.game.status != GameStatus.ACTIVE || snapshot.revision < previous.revision
            )
        if (resetPremove) {
            nextState = nextState.copy(premoveQueue = emptyList(), selectedSquare = null, legalSquares = emptySet())
            appliedPremoveRevision = null
        }
        val game = snapshot.game
        val lm = game.lastMove
        val from = if (lm != null) lm.row to lm.col else null
        _uiState.value = nextState.copy(
            snapshot = snapshot,
            lastMoveFrom = from,
            lastMoveTo = null,
        )
        updateClock(snapshot)
        if (GameStatus.isTerminated(game.status)) {
            showResult(snapshot)
        } else {
            maybeExecuteQueuedPremove(snapshot, previous)
        }
    }

    private fun maybeExecuteQueuedPremove(snapshot: MatchSnapshot, previous: MatchSnapshot?) {
        val state = _uiState.value
        val queued = state.premoveQueue.firstOrNull() ?: return
        if (state.pendingMove != null) return
        if (snapshot.game.turn != snapshot.playerColor) return
        if (previous?.id == snapshot.id && previous.positionRevision == snapshot.positionRevision) return
        if (appliedPremoveRevision == snapshot.positionRevision) return
        appliedPremoveRevision = snapshot.positionRevision
        val legal = ChessRules.matchingLegalMove(snapshot.game, queued)
        val tail = if (legal == null) rebuildPremoveQueue(snapshot, state.premoveQueue.drop(1)) else state.premoveQueue.drop(1)
        _uiState.value = state.copy(premoveQueue = tail, selectedSquare = null, legalSquares = emptySet())
        if (legal != null) repository.sendMove(legal.fromRow, legal.fromCol, legal.toRow, legal.toCol, legal.promotion)
    }

    private fun rebuildPremoveQueue(snapshot: MatchSnapshot, queue: List<QueuedPremove>): List<QueuedPremove> {
        var projected = snapshot.game.copy(turn = snapshot.playerColor, status = GameStatus.ACTIVE, winner = null)
        val rebuilt = mutableListOf<QueuedPremove>()
        for (queued in queue) {
            val next = ChessRules.projectPremove(projected, queued, snapshot.playerColor) ?: continue
            rebuilt += queued
            projected = next
        }
        return rebuilt
    }

    private fun updateClock(snapshot: MatchSnapshot) {
        val game = snapshot.game
        val whiteSecs = (game.clocks["w"] ?: 0.0).toInt()
        val blackSecs = (game.clocks["b"] ?: 0.0).toInt()
        _uiState.value = _uiState.value.copy(
            clock = ClockDisplay(
                white = formatTime(whiteSecs),
                black = formatTime(blackSecs),
                activeColor = if (game.status == GameStatus.ACTIVE) game.turn else null,
            )
        )
    }

    private fun startClock() {
        clockJob?.cancel()
        clockJob = viewModelScope.launch {
            while (true) {
                delay(250)
                val snap = _uiState.value.snapshot ?: continue
                if (snap.game.status != GameStatus.ACTIVE) continue
                val elapsed = System.currentTimeMillis() - snap.timing.serverNow
                val game = snap.game
                val activeColor = game.turn
                val clocks = game.clocks.toMutableMap()
                val activeRemaining = (clocks[activeColor] ?: 0.0) - elapsed / 1000.0
                clocks[activeColor] = maxOf(0.0, activeRemaining)
                val whiteSecs = (clocks["w"] ?: 0.0).toInt()
                val blackSecs = (clocks["b"] ?: 0.0).toInt()
                _uiState.value = _uiState.value.copy(
                    clock = ClockDisplay(
                        white = formatTime(whiteSecs),
                        black = formatTime(blackSecs),
                        activeColor = activeColor,
                    )
                )
            }
        }
    }

    private fun stopClock() {
        clockJob?.cancel()
        clockJob = null
    }

    private fun showResult(snapshot: MatchSnapshot) {
        val game = snapshot.game
        val resultTitle = when (game.status) {
            GameStatus.CHECKMATE -> {
                val winner = game.winner
                if (winner == snapshot.playerColor) "You won!" else "You lost"
            }
            GameStatus.RESIGNED -> {
                val winner = game.winner
                if (winner == snapshot.playerColor) "Opponent resigned" else "You resigned"
            }
            GameStatus.TIMEOUT -> {
                val winner = game.winner
                if (winner == snapshot.playerColor) "Opponent ran out of time" else "You ran out of time"
            }
            GameStatus.DRAW -> "Draw"
            GameStatus.STALEMATE -> "Stalemate"
            else -> "Game over"
        }
        val ratingStr = snapshot.ratingResult?.let { "Rating: ${it.before} → ${it.after}" }
        _uiState.value = _uiState.value.copy(
            showResultDialog = true,
            resultTitle = resultTitle,
            resultSubtitle = ratingStr ?: game.status.replaceFirstChar { it.uppercase() },
        )
    }

    private fun handleEvent(event: GameEvent) {
        when (event) {
            is GameEvent.MoveAccepted -> {}
            is GameEvent.MoveRejected -> {
                val authoritative = event.error.match ?: _uiState.value.snapshot
                if (authoritative != null) {
                    _uiState.value = _uiState.value.copy(premoveQueue = rebuildPremoveQueue(authoritative, _uiState.value.premoveQueue))
                    applySnapshot(authoritative)
                }
            }
            is GameEvent.SnapshotUpdate -> event.snapshot.let { applySnapshot(it) }
            is GameEvent.Error -> {}
            is GameEvent.PeerPresence -> {}
            is GameEvent.RematchReceived -> {
                _uiState.value = _uiState.value.copy(incomingRematch = event.request)
            }
            is GameEvent.RematchAccepted -> {
                event.newMatch.let {
                    applySnapshot(it)
                    repository.connect(it.id)
                }
            }
            is GameEvent.RematchDeclined -> {}
            is GameEvent.RematchCancelled -> {}
            is GameEvent.RematchExpired -> {}
            is GameEvent.RematchError -> {}
        }
    }

    companion object {
        fun formatTime(seconds: Int): String {
            if (seconds < 0) return "0:00"
            val m = seconds / 60
            val s = seconds % 60
            return "$m:${s.toString().padStart(2, '0')}"
        }

        fun legalSquaresFor(snapshot: MatchSnapshot, row: Int, col: Int): Set<Pair<Int, Int>> {
            val game = snapshot.game
            val piece = game.board.getOrNull(row)?.getOrNull(col) ?: return emptySet()
            if (piece.color != snapshot.playerColor) return emptySet()
            if (game.status != GameStatus.ACTIVE) return emptySet()
            if (game.turn != snapshot.playerColor) return emptySet()
            return ChessRules.legalMovesFor(game, row, col).map { it.toRow to it.toCol }.toSet()
        }

        fun premoveSquaresFor(game: com.boardcalls.core.models.GameState, playerColor: String, row: Int, col: Int): Set<Pair<Int, Int>> {
            val piece = game.board.getOrNull(row)?.getOrNull(col) ?: return emptySet()
            if (piece.color != playerColor) return emptySet()
            if (game.status != GameStatus.ACTIVE) return emptySet()
            return ChessRules.premoveMovesFor(game, row, col).map { it.toRow to it.toCol }.toSet()
        }

        private const val PREMOVE_QUEUE_CAP = 100
    }
}

private val GameRepository.readience: kotlinx.coroutines.flow.Flow<FeatureReadiness>
    get() = readiness
