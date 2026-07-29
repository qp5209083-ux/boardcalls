package com.boardcalls.feature.game

import com.boardcalls.core.models.FeatureReadiness
import com.boardcalls.core.models.GameState
import com.boardcalls.core.models.MatchSnapshot
import com.boardcalls.core.models.OpponentInfo
import com.boardcalls.core.models.Piece
import com.boardcalls.core.models.RematchRequestView
import com.boardcalls.core.models.RematchSettings
import com.boardcalls.core.models.TimingInfo
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class GameViewModelTest {

    private lateinit var fakeRepo: FakeGameRepository

    @Before
    fun setup() {
        Dispatchers.setMain(UnconfinedTestDispatcher())
        fakeRepo = FakeGameRepository()
    }

    @After
    fun teardown() {
        Dispatchers.resetMain()
    }

    @Test
    fun `initial state is disconnected`() {
        val viewModel = GameViewModel(fakeRepo)
        val state = viewModel.uiState.value
        assertTrue(state.connection is GameConnection.Disconnected)
        assertNull(state.snapshot)
    }

    @Test
    fun `connect transitions to connected and applies snapshot`() {
        fakeRepo.setNextConnection(GameConnection.Connected(sampleSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        val state = viewModel.uiState.value
        assertTrue(state.connection is GameConnection.Connected)
        assertNotNull(state.snapshot)
        assertEquals("match-1", state.snapshot?.id)
    }

    @Test
    fun `clock display updates after connection`() {
        fakeRepo.setNextConnection(GameConnection.Connected(sampleSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        val state = viewModel.uiState.value
        assertEquals("5:00", state.clock.white)
        assertEquals("5:00", state.clock.black)
        assertEquals("w", state.clock.activeColor)
    }

    @Test
    fun `selectSquare selects own piece`() {
        fakeRepo.setNextConnection(GameConnection.Connected(sampleSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.selectSquare(6, 0)
        val state = viewModel.uiState.value
        assertEquals(6 to 0, state.selectedSquare)
        assertTrue(state.legalSquares.isNotEmpty())
    }

    @Test
    fun `selectSquare deselects on same square`() {
        fakeRepo.setNextConnection(GameConnection.Connected(sampleSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.selectSquare(6, 0)
        viewModel.selectSquare(6, 0)
        val state = viewModel.uiState.value
        assertNull(state.selectedSquare)
    }

    @Test
    fun `selectSquare on empty square during no selection does nothing`() {
        fakeRepo.setNextConnection(GameConnection.Connected(sampleSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.selectSquare(3, 3)
        assertNull(viewModel.uiState.value.selectedSquare)
    }

    @Test
    fun `promotion triggers dialog`() {
        val snap = sampleSnapshot.copy(game = gameWithPawnAt(1, 3, "w"))
        fakeRepo.setNextConnection(GameConnection.Connected(snap))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.selectSquare(1, 3)
        viewModel.selectSquare(0, 3)
        val state = viewModel.uiState.value
        assertTrue(state.showPromotionDialog)
        assertEquals(1 to 3, state.promotionFrom)
        assertEquals(0 to 3, state.promotionTo)
    }

    @Test
    fun `promote sends move with promotion piece`() {
        val snap = sampleSnapshot.copy(game = gameWithPawnAt(1, 3, "w"))
        fakeRepo.setNextConnection(GameConnection.Connected(snap))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.selectSquare(1, 3)
        viewModel.selectSquare(0, 3)
        viewModel.promote("q")
        assertFalse(viewModel.uiState.value.showPromotionDialog)
        assertEquals("q", fakeRepo.lastPromotion)
    }

    @Test
    fun `cancelPromotion resets promotion state`() {
        val snap = sampleSnapshot.copy(game = gameWithPawnAt(1, 3, "w"))
        fakeRepo.setNextConnection(GameConnection.Connected(snap))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.selectSquare(1, 3)
        viewModel.selectSquare(0, 3)
        viewModel.cancelPromotion()
        val state = viewModel.uiState.value
        assertFalse(state.showPromotionDialog)
        assertNull(state.selectedSquare)
    }

    @Test
    fun `requestResign sets confirm dialog`() {
        fakeRepo.setNextConnection(GameConnection.Connected(sampleSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.requestResign()
        assertTrue(viewModel.uiState.value.showResignConfirm)
    }

    @Test
    fun `confirmResign sends resign and hides dialog`() {
        fakeRepo.setNextConnection(GameConnection.Connected(sampleSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.requestResign()
        viewModel.confirmResign()
        val state = viewModel.uiState.value
        assertFalse(state.showResignConfirm)
        assertTrue(fakeRepo.resigned)
    }

    @Test
    fun `cancelResign hides dialog without resigning`() {
        fakeRepo.setNextConnection(GameConnection.Connected(sampleSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.requestResign()
        viewModel.cancelResign()
        assertFalse(viewModel.uiState.value.showResignConfirm)
        assertFalse(fakeRepo.resigned)
    }

    @Test
    fun `offerDraw delegates to repository`() {
        fakeRepo.setNextConnection(GameConnection.Connected(sampleSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.offerDraw()
        assertTrue(fakeRepo.drawOffered)
    }

    @Test
    fun `acceptDraw delegates to repository`() {
        fakeRepo.setNextConnection(GameConnection.Connected(sampleSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.acceptDraw()
        assertTrue(fakeRepo.drawAccepted)
    }

    @Test
    fun `declineDraw delegates to repository`() {
        fakeRepo.setNextConnection(GameConnection.Connected(sampleSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.declineDraw()
        assertTrue(fakeRepo.drawDeclined)
    }

    @Test
    fun `requestRematch delegates to repository`() {
        fakeRepo.setNextConnection(GameConnection.Connected(sampleSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.requestRematch()
        assertTrue(fakeRepo.rematchRequested)
    }

    @Test
    fun `acceptRematch delegates to repository`() {
        fakeRepo.setNextConnection(GameConnection.Connected(sampleSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.acceptRematch("req-1")
        assertEquals("accept", fakeRepo.lastRematchAction)
        assertEquals("req-1", fakeRepo.lastRematchRequestId)
    }

    @Test
    fun `declineRematch delegates to repository`() {
        fakeRepo.setNextConnection(GameConnection.Connected(sampleSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.declineRematch("req-1")
        assertEquals("decline", fakeRepo.lastRematchAction)
    }

    @Test
    fun `rematch received updates incomingRematch`() = runBlocking {
        fakeRepo.setNextConnection(GameConnection.Connected(sampleSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        val rematchRequest = RematchRequestView(
            id = "req-1", direction = "incoming", previousMatchId = "match-1",
            player = sampleOpponent, settings = RematchSettings(minutes = 5),
            createdAt = 1000L, expiresAt = 60000L,
        )
        fakeRepo.emitEvent(GameEvent.RematchReceived(rematchRequest))
        assertEquals("req-1", viewModel.uiState.value.incomingRematch?.id)
    }

    @Test
    fun `dismissResult hides dialog`() = runBlocking {
        fakeRepo.setNextConnection(GameConnection.Connected(sampleSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        val overSnapshot = sampleSnapshot.copy(
            game = sampleSnapshot.game.copy(status = "checkmate", winner = "w"),
        )
        fakeRepo.pushLastSnapshot(overSnapshot)
        fakeRepo.emitEvent(GameEvent.SnapshotUpdate(overSnapshot, "sync"))
        assertTrue(viewModel.uiState.value.showResultDialog)
        viewModel.dismissResult()
        assertFalse(viewModel.uiState.value.showResultDialog)
    }

    @Test
    fun `dismissRematch clears incoming rematch`() = runBlocking {
        fakeRepo.setNextConnection(GameConnection.Connected(sampleSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        val rematchRequest = RematchRequestView(
            id = "req-1", direction = "incoming", previousMatchId = "match-1",
            player = sampleOpponent, settings = RematchSettings(minutes = 5),
            createdAt = 1000L, expiresAt = 60000L,
        )
        fakeRepo.emitEvent(GameEvent.RematchReceived(rematchRequest))
        viewModel.dismissRematch()
        assertNull(viewModel.uiState.value.incomingRematch)
    }

    @Test
    fun `formatTime handles zero`() {
        assertEquals("0:00", GameViewModel.formatTime(0))
    }

    @Test
    fun `formatTime handles positive`() {
        assertEquals("5:30", GameViewModel.formatTime(330))
    }

    @Test
    fun `formatTime handles negative as 0_00`() {
        assertEquals("0:00", GameViewModel.formatTime(-5))
    }

    @Test
    fun `legalSquaresFor returns moves for player piece`() {
        val squares = GameViewModel.legalSquaresFor(sampleSnapshot, 6, 0)
        assertTrue(squares.isNotEmpty())
    }

    @Test
    fun `legalSquaresFor returns empty for opponent piece`() {
        val squares = GameViewModel.legalSquaresFor(sampleSnapshot, 1, 0)
        assertTrue(squares.isEmpty())
    }

    @Test
    fun `legalSquaresFor returns empty for empty square`() {
        val squares = GameViewModel.legalSquaresFor(sampleSnapshot, 3, 3)
        assertTrue(squares.isEmpty())
    }

    @Test
    fun `legalSquaresFor returns empty when game not active`() {
        val overGame = sampleSnapshot.game.copy(status = "checkmate")
        val overSnap = sampleSnapshot.copy(game = overGame)
        val squares = GameViewModel.legalSquaresFor(overSnap, 6, 0)
        assertTrue(squares.isEmpty())
    }

    @Test
    fun `completed game shows result dialog`() = runBlocking {
        fakeRepo.setNextConnection(GameConnection.Connected(sampleSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        val overSnapshot = sampleSnapshot.copy(
            game = sampleSnapshot.game.copy(status = "checkmate", winner = "w"),
        )
        fakeRepo.pushLastSnapshot(overSnapshot)
        fakeRepo.emitEvent(GameEvent.SnapshotUpdate(overSnapshot, "sync"))
        val state = viewModel.uiState.value
        assertTrue(state.showResultDialog)
        assertEquals("You won!", state.resultTitle)
    }

    @Test
    fun `resigned game shows you resigned when you lost`() = runBlocking {
        fakeRepo.setNextConnection(GameConnection.Connected(sampleSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        val overSnapshot = sampleSnapshot.copy(
            game = sampleSnapshot.game.copy(status = "resigned", winner = "b"),
        )
        fakeRepo.pushLastSnapshot(overSnapshot)
        fakeRepo.emitEvent(GameEvent.SnapshotUpdate(overSnapshot, "sync"))
        assertEquals("You resigned", viewModel.uiState.value.resultTitle)
    }

    @Test
    fun `timeout game shows you ran out when you lost`() = runBlocking {
        fakeRepo.setNextConnection(GameConnection.Connected(sampleSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        val overSnapshot = sampleSnapshot.copy(
            game = sampleSnapshot.game.copy(status = "timeout", winner = "b"),
        )
        fakeRepo.pushLastSnapshot(overSnapshot)
        fakeRepo.emitEvent(GameEvent.SnapshotUpdate(overSnapshot, "sync"))
        val state = viewModel.uiState.value
        assertTrue(state.showResultDialog)
        assertEquals("You ran out of time", state.resultTitle)
    }

    @Test
    fun `draw result shows Draw`() = runBlocking {
        fakeRepo.setNextConnection(GameConnection.Connected(sampleSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        val overSnapshot = sampleSnapshot.copy(
            game = sampleSnapshot.game.copy(status = "draw"),
        )
        fakeRepo.pushLastSnapshot(overSnapshot)
        fakeRepo.emitEvent(GameEvent.SnapshotUpdate(overSnapshot, "sync"))
        assertEquals("Draw", viewModel.uiState.value.resultTitle)
    }

    @Test
    fun `stalemate result shows Stalemate`() = runBlocking {
        fakeRepo.setNextConnection(GameConnection.Connected(sampleSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        val overSnapshot = sampleSnapshot.copy(
            game = sampleSnapshot.game.copy(status = "stalemate"),
        )
        fakeRepo.pushLastSnapshot(overSnapshot)
        fakeRepo.emitEvent(GameEvent.SnapshotUpdate(overSnapshot, "sync"))
        assertEquals("Stalemate", viewModel.uiState.value.resultTitle)
    }

    @Test
    fun `pending move blocks selection`() {
        fakeRepo.setNextConnection(GameConnection.Connected(sampleSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        fakeRepo.setPendingMove(PendingMove("move-1", 6, 0, 4, 0))
        viewModel.selectSquare(6, 0)
        assertNull(viewModel.uiState.value.selectedSquare)
    }

    @Test
    fun `player can select own piece when it is not their turn`() {
        fakeRepo.setNextConnection(GameConnection.Connected(opponentTurnSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.selectSquare(6, 0)
        assertEquals(6 to 0, viewModel.uiState.value.selectedSquare)
        assertTrue(viewModel.uiState.value.legalSquares.contains(5 to 0))
    }

    @Test
    fun `premove is queued without sending and exposed in UI state`() {
        fakeRepo.setNextConnection(GameConnection.Connected(opponentTurnSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.selectSquare(6, 0)
        viewModel.selectSquare(5, 0)
        val queued = viewModel.uiState.value.premoveQueue.singleOrNull()
        assertEquals(6 to 0, queued?.from)
        assertEquals(5 to 0, queued?.to)
        assertEquals(0, fakeRepo.sendMoveCount)
        assertNull(viewModel.uiState.value.pendingMove)
    }

    @Test
    fun `second premove appends after first`() {
        fakeRepo.setNextConnection(GameConnection.Connected(opponentTurnSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.selectSquare(6, 0)
        viewModel.selectSquare(5, 0)
        viewModel.selectSquare(6, 1)
        viewModel.selectSquare(5, 1)
        val queue = viewModel.uiState.value.premoveQueue
        assertEquals(2, queue.size)
        assertEquals(6 to 0, queue[0].from)
        assertEquals(6 to 1, queue[1].from)
        assertEquals(0, fakeRepo.sendMoveCount)
    }

    @Test
    fun `undo last premove removes only queue tail`() {
        fakeRepo.setNextConnection(GameConnection.Connected(opponentTurnSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.selectSquare(6, 0)
        viewModel.selectSquare(5, 0)
        viewModel.selectSquare(6, 1)
        viewModel.selectSquare(5, 1)
        viewModel.undoLastPremove()
        val queue = viewModel.uiState.value.premoveQueue
        assertEquals(1, queue.size)
        assertEquals(6 to 0, queue.first().from)
    }

    @Test
    fun `projected board supports moved piece follow-up and executes one per turn`() = runBlocking {
        fakeRepo.setNextConnection(GameConnection.Connected(opponentTurnSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.selectSquare(7, 6)
        viewModel.selectSquare(5, 5)
        viewModel.selectSquare(5, 5)
        viewModel.selectSquare(3, 4)
        assertEquals(listOf(7 to 6, 5 to 5), viewModel.uiState.value.premoveQueue.map { it.from })

        fakeRepo.emitEvent(GameEvent.SnapshotUpdate(sampleSnapshot.copy(revision = 2, positionRevision = 2), "move"))
        assertEquals(1, fakeRepo.sendMoveCount)
        assertEquals(1, viewModel.uiState.value.premoveQueue.size)
        assertEquals(5 to 5, viewModel.uiState.value.premoveQueue.first().from)

        val boardAfterFirst = sampleGameState.board.map { it.toMutableList() }.toMutableList()
        boardAfterFirst[7][6] = null
        boardAfterFirst[5][5] = Piece("n", "w")
        val waitingAfterAck = sampleSnapshot.copy(
            game = sampleGameState.copy(board = boardAfterFirst, turn = "b"),
            revision = 3,
            positionRevision = 3,
        )
        fakeRepo.emitEvent(GameEvent.SnapshotUpdate(waitingAfterAck, "ack"))
        fakeRepo.emitEvent(GameEvent.SnapshotUpdate(waitingAfterAck.copy(game = waitingAfterAck.game.copy(turn = "w"), revision = 4, positionRevision = 4), "move"))
        assertEquals(2, fakeRepo.sendMoveCount)
        assertTrue(viewModel.uiState.value.premoveQueue.isEmpty())
    }

    @Test
    fun `tapping queued premove cancels it`() {
        fakeRepo.setNextConnection(GameConnection.Connected(opponentTurnSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.selectSquare(6, 0)
        viewModel.selectSquare(5, 0)
        viewModel.clearPremoves()
        assertTrue(viewModel.uiState.value.premoveQueue.isEmpty())
    }

    @Test
    fun `valid premove executes once after authoritative turn transition`() = runBlocking {
        fakeRepo.setNextConnection(GameConnection.Connected(opponentTurnSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.selectSquare(6, 0)
        viewModel.selectSquare(5, 0)
        val playerTurn = sampleSnapshot.copy(revision = 2, positionRevision = 2)
        fakeRepo.emitEvent(GameEvent.SnapshotUpdate(playerTurn, "move"))
        fakeRepo.emitEvent(GameEvent.SnapshotUpdate(playerTurn, "duplicate"))
        assertTrue(viewModel.uiState.value.premoveQueue.isEmpty())
        assertEquals(1, fakeRepo.sendMoveCount)
        assertEquals(listOf(6, 0, 5, 0, null), fakeRepo.lastMove)
    }

    @Test
    fun `invalid premove is discarded without sending`() = runBlocking {
        fakeRepo.setNextConnection(GameConnection.Connected(opponentTurnSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.selectSquare(6, 0)
        viewModel.selectSquare(5, 0)
        val board = sampleGameState.board.map { it.toMutableList() }.toMutableList()
        board[6][0] = null
        val invalid = sampleSnapshot.copy(game = sampleGameState.copy(board = board), revision = 2, positionRevision = 2)
        fakeRepo.emitEvent(GameEvent.SnapshotUpdate(invalid, "move"))
        assertTrue(viewModel.uiState.value.premoveQueue.isEmpty())
        assertEquals(0, fakeRepo.sendMoveCount)
    }

    @Test
    fun `stale snapshot does not execute queued premove`() = runBlocking {
        fakeRepo.setNextConnection(GameConnection.Connected(opponentTurnSnapshot.copy(revision = 3, positionRevision = 3)))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.selectSquare(6, 0)
        viewModel.selectSquare(5, 0)
        fakeRepo.emitEvent(GameEvent.SnapshotUpdate(sampleSnapshot.copy(revision = 2, positionRevision = 2), "stale"))
        assertTrue(viewModel.uiState.value.premoveQueue.isNotEmpty())
        assertEquals(0, fakeRepo.sendMoveCount)
    }

    @Test
    fun `game termination clears queued premove`() = runBlocking {
        fakeRepo.setNextConnection(GameConnection.Connected(opponentTurnSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.selectSquare(6, 0)
        viewModel.selectSquare(5, 0)
        fakeRepo.emitEvent(GameEvent.SnapshotUpdate(sampleSnapshot.copy(game = sampleGameState.copy(status = "timeout"), revision = 2, positionRevision = 2), "timeout"))
        assertTrue(viewModel.uiState.value.premoveQueue.isEmpty())
    }

    @Test
    fun `reconnect reset clears queued premove`() {
        fakeRepo.setNextConnection(GameConnection.Connected(opponentTurnSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.selectSquare(6, 0)
        viewModel.selectSquare(5, 0)
        fakeRepo.setConnection(GameConnection.Disconnected)
        assertTrue(viewModel.uiState.value.premoveQueue.isEmpty())
    }

    @Test
    fun `pending sent move remains distinct from queued premove`() {
        fakeRepo.setNextConnection(GameConnection.Connected(opponentTurnSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.selectSquare(6, 0)
        viewModel.selectSquare(5, 0)
        fakeRepo.setPendingMove(PendingMove("move-1", 6, 1, 5, 1))
        assertTrue(viewModel.uiState.value.premoveQueue.isNotEmpty())
        assertNotNull(viewModel.uiState.value.pendingMove)
        viewModel.selectSquare(6, 1)
        assertEquals(6 to 0, viewModel.uiState.value.premoveQueue.firstOrNull()?.from)
    }

    @Test
    fun `promotion premove defaults to queen and executes with promotion`() = runBlocking {
        val snap = sampleSnapshot.copy(game = gameWithPawnAt(1, 0, "w").copy(turn = "b"))
        fakeRepo.setNextConnection(GameConnection.Connected(snap))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.selectSquare(1, 0)
        viewModel.selectSquare(0, 0)
        assertEquals("q", viewModel.uiState.value.premoveQueue.firstOrNull()?.promotion)
        fakeRepo.emitEvent(GameEvent.SnapshotUpdate(snap.copy(game = snap.game.copy(turn = "w"), revision = 2, positionRevision = 2), "move"))
        assertEquals("q", fakeRepo.lastPromotion)
    }

    @Test
    fun `action state reflects repository state`() {
        fakeRepo.setNextConnection(GameConnection.Connected(sampleSnapshot))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        fakeRepo.setActionState(GameActionState.Resigning)
        assertTrue(viewModel.uiState.value.actionState is GameActionState.Resigning)
    }

    @Test
    fun `conditional king premove onto friendly knight square is accepted off-turn`() {
        fakeRepo.setNextConnection(GameConnection.Connected(conditionalPremovesOpponentTurn))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.selectSquare(7, 4)
        viewModel.selectSquare(7, 5)
        val queued = viewModel.uiState.value.premoveQueue.singleOrNull()
        assertEquals(7 to 4, queued?.from)
        assertEquals(7 to 5, queued?.to)
        assertEquals(0, fakeRepo.sendMoveCount)
    }

    @Test
    fun `normal on-turn king move onto friendly square remains illegal`() {
        fakeRepo.setNextConnection(GameConnection.Connected(conditionalPremovesOwnTurn))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.selectSquare(7, 4)
        assertFalse(viewModel.uiState.value.legalSquares.contains(7 to 5))
        assertNull(viewModel.uiState.value.premoveQueue.firstOrNull())
    }

    @Test
    fun `conditional king premove executes when friendly knight is captured and king move is legal`() = runBlocking {
        fakeRepo.setNextConnection(GameConnection.Connected(conditionalPremovesOpponentTurn))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.selectSquare(7, 4)
        viewModel.selectSquare(7, 5)
        val boardAfterCapture = conditionalBoard.map { it.toMutableList() }.toMutableList()
        boardAfterCapture[7][5] = null
        val afterCapture = conditionalPremovesOwnTurn.copy(
            game = conditionalGameState.copy(board = boardAfterCapture, turn = "w"),
            revision = 2,
            positionRevision = 2,
        )
        fakeRepo.emitEvent(GameEvent.SnapshotUpdate(afterCapture, "move"))
        assertEquals(1, fakeRepo.sendMoveCount)
        assertEquals(listOf(7, 4, 7, 5, null), fakeRepo.lastMove)
    }

    @Test
    fun `conditional king premove is discarded when friendly knight remains`() = runBlocking {
        fakeRepo.setNextConnection(GameConnection.Connected(conditionalPremovesOpponentTurn))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.selectSquare(7, 4)
        viewModel.selectSquare(7, 5)
        fakeRepo.emitEvent(GameEvent.SnapshotUpdate(conditionalPremovesOwnTurn.copy(revision = 2, positionRevision = 2), "move"))
        assertTrue(viewModel.uiState.value.premoveQueue.isEmpty())
        assertEquals(0, fakeRepo.sendMoveCount)
    }

    @Test
    fun `conditional premove discarded when another friendly piece occupies destination after opponent move`() = runBlocking {
        fakeRepo.setNextConnection(GameConnection.Connected(conditionalPremovesOpponentTurn))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.selectSquare(7, 4)
        viewModel.selectSquare(7, 5)
        val boardWithOtherPiece = conditionalBoard.map { it.toMutableList() }.toMutableList()
        boardWithOtherPiece[7][5] = Piece("q", "w")
        val afterOpponent = conditionalPremovesOwnTurn.copy(
            game = conditionalGameState.copy(board = boardWithOtherPiece, turn = "w"),
            revision = 2,
            positionRevision = 2,
        )
        fakeRepo.emitEvent(GameEvent.SnapshotUpdate(afterOpponent, "move"))
        assertTrue(viewModel.uiState.value.premoveQueue.isEmpty())
        assertEquals(0, fakeRepo.sendMoveCount)
    }

    @Test
    fun `knight premove onto friendly occupied destination accepted at queue time`() {
        val whiteNf5 = conditionalBoard.map { it.toMutableList() }.toMutableList()
        whiteNf5[5][6] = Piece("n", "w")
        val snap = conditionalPremovesOpponentTurn.copy(
            game = conditionalGameState.copy(board = whiteNf5),
        )
        fakeRepo.setNextConnection(GameConnection.Connected(snap))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.selectSquare(5, 6)
        viewModel.selectSquare(7, 5)
        assertEquals(1, viewModel.uiState.value.premoveQueue.size)
        assertEquals(5 to 6, viewModel.uiState.value.premoveQueue.first().from)
        assertEquals(7 to 5, viewModel.uiState.value.premoveQueue.first().to)
    }

    @Test
    fun `speculative sliding premove through currently occupied path discarded if path stays blocked`() = runBlocking {
        val rank8Empty = conditionalBoard.map { it.toMutableList() }.toMutableList()
        for (c in 1..3) rank8Empty[7][c] = null
        rank8Empty[7][0] = Piece("r", "w")
        rank8Empty[7][1] = Piece("n", "w")
        val snap = conditionalPremovesOpponentTurn.copy(game = conditionalGameState.copy(board = rank8Empty))
        fakeRepo.setNextConnection(GameConnection.Connected(snap))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.selectSquare(7, 0)
        viewModel.selectSquare(7, 2)
        assertEquals(1, viewModel.uiState.value.premoveQueue.size)
        fakeRepo.emitEvent(GameEvent.SnapshotUpdate(
            snap.copy(game = snap.game.copy(turn = "w"), revision = 2, positionRevision = 2), "move"
        ))
        assertTrue(viewModel.uiState.value.premoveQueue.isEmpty())
        assertEquals(0, fakeRepo.sendMoveCount)
    }

    @Test
    fun `speculative sliding premove executes when path becomes clear`() = runBlocking {
        val rank8Empty = conditionalBoard.map { it.toMutableList() }.toMutableList()
        for (c in 1..3) rank8Empty[7][c] = null
        rank8Empty[7][0] = Piece("r", "w")
        rank8Empty[7][1] = Piece("n", "w")
        val snap = conditionalPremovesOpponentTurn.copy(game = conditionalGameState.copy(board = rank8Empty))
        fakeRepo.setNextConnection(GameConnection.Connected(snap))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.selectSquare(7, 0)
        viewModel.selectSquare(7, 2)
        val boardAfterClear = rank8Empty.map { it.toMutableList() }.toMutableList()
        boardAfterClear[7][1] = null
        val afterOpponent = snap.copy(
            game = snap.game.copy(board = boardAfterClear, turn = "w"),
            revision = 2,
            positionRevision = 2,
        )
        fakeRepo.emitEvent(GameEvent.SnapshotUpdate(afterOpponent, "move"))
        assertEquals(1, fakeRepo.sendMoveCount)
        assertEquals(listOf(7, 0, 7, 2, null), fakeRepo.lastMove)
    }

    @Test
    fun `failed speculative head removes dependent tail`() = runBlocking {
        fakeRepo.setNextConnection(GameConnection.Connected(conditionalPremovesOpponentTurn))
        val viewModel = GameViewModel(fakeRepo)
        viewModel.connect("match-1")
        viewModel.selectSquare(7, 4)
        viewModel.selectSquare(7, 5)
        viewModel.selectSquare(7, 5)
        viewModel.selectSquare(7, 3)
        assertEquals(2, viewModel.uiState.value.premoveQueue.size)
        val head = viewModel.uiState.value.premoveQueue.first()
        assertEquals(7 to 4, head.from)
        assertEquals(7 to 5, head.to)
        fakeRepo.emitEvent(GameEvent.SnapshotUpdate(conditionalPremovesOwnTurn.copy(revision = 2, positionRevision = 2), "move"))
        assertTrue(viewModel.uiState.value.premoveQueue.isEmpty())
        assertEquals(0, fakeRepo.sendMoveCount)
    }

    companion object {
        private val sampleOpponent = OpponentInfo(username = "opponent", rating = 1200)
        private val sampleTiming = TimingInfo(serverNow = 1000L, turnStartedAt = 1000L)
        private val sampleGameState = GameState(
            board = listOf(
                listOf(Piece("r", "b"), Piece("n", "b"), Piece("b", "b"), Piece("q", "b"), Piece("k", "b"), Piece("b", "b"), Piece("n", "b"), Piece("r", "b")),
                listOf(Piece("p", "b"), Piece("p", "b"), Piece("p", "b"), Piece("p", "b"), Piece("p", "b"), Piece("p", "b"), Piece("p", "b"), Piece("p", "b")),
                List(8) { null },
                List(8) { null },
                List(8) { null },
                List(8) { null },
                listOf(Piece("p", "w"), Piece("p", "w"), Piece("p", "w"), Piece("p", "w"), Piece("p", "w"), Piece("p", "w"), Piece("p", "w"), Piece("p", "w")),
                listOf(Piece("r", "w"), Piece("n", "w"), Piece("b", "w"), Piece("q", "w"), Piece("k", "w"), Piece("b", "w"), Piece("n", "w"), Piece("r", "w")),
            ),
            turn = "w",
            status = "active",
            clocks = mapOf("w" to 300.0, "b" to 300.0),
        )
        private val sampleSnapshot = MatchSnapshot(
            id = "match-1",
            playerColor = "w",
            opponent = sampleOpponent,
            minutes = 5,
            timing = sampleTiming,
            game = sampleGameState,
            revision = 1,
            positionRevision = 1,
        )
        private val opponentTurnSnapshot = sampleSnapshot.copy(game = sampleGameState.copy(turn = "b"))

        private val conditionalBoard: List<List<Piece?>> = List(8) { row ->
            List(8) { col ->
                when (row to col) {
                    7 to 4 -> Piece("k", "w")
                    7 to 5 -> Piece("n", "w")
                    0 to 0 -> Piece("k", "b")
                    else -> null
                }
            }
        }
        private val conditionalGameState = sampleGameState.copy(board = conditionalBoard, turn = "b")
        private val conditionalPremovesOpponentTurn = sampleSnapshot.copy(game = conditionalGameState)
        private val conditionalPremovesOwnTurn = sampleSnapshot.copy(game = conditionalGameState.copy(turn = "w"))

        private fun gameWithPawnAt(row: Int, col: Int, color: String): GameState {
            val board = List(8) { MutableList<Piece?>(8) { null } }
            board[row][col] = Piece("p", color)
            return GameState(
                board = board, turn = "w", status = "active",
                clocks = mapOf("w" to 300.0, "b" to 300.0),
            )
        }
    }
}

class FakeGameRepository : GameRepository {
    override val readiness: Flow<FeatureReadiness> = MutableStateFlow(FeatureReadiness(isReady = true, message = "Test"))
    override val connectionState = MutableStateFlow<GameConnection>(GameConnection.Disconnected)
    override val gameEvents = MutableSharedFlow<GameEvent>(extraBufferCapacity = 32)
    override val lastSnapshot = MutableStateFlow<MatchSnapshot?>(null)
    override val pendingMove = MutableStateFlow<PendingMove?>(null)
    override val actionState = MutableStateFlow<GameActionState>(GameActionState.None)

    var resigned = false
    var drawOffered = false
    var drawAccepted = false
    var drawDeclined = false
    var rematchRequested = false
    var lastRematchAction: String? = null
    var lastRematchRequestId: String? = null
    var lastPromotion: String? = null
    var lastMove: List<Any?>? = null
    var sendMoveCount = 0

    private val nextConnection = MutableStateFlow<GameConnection?>(null)

    fun setNextConnection(conn: GameConnection) {
        nextConnection.value = conn
    }

    fun pushLastSnapshot(snap: MatchSnapshot) {
        lastSnapshot.value = snap
    }

    fun setPendingMove(pm: PendingMove) {
        pendingMove.value = pm
    }

    fun setActionState(state: GameActionState) {
        actionState.value = state
    }

    fun setConnection(conn: GameConnection) {
        connectionState.value = conn
    }

    suspend fun emitEvent(event: GameEvent) {
        gameEvents.emit(event)
    }

    override fun connect(matchId: String) {
        val conn = nextConnection.value
        if (conn != null) {
            connectionState.value = conn
            if (conn is GameConnection.Connected) {
                lastSnapshot.value = conn.snapshot
            }
        } else {
            connectionState.value = GameConnection.Disconnected
        }
    }

    override fun disconnect() {
        connectionState.value = GameConnection.Disconnected
    }

    override fun sendMove(fromRow: Int, fromCol: Int, toRow: Int, toCol: Int, promotion: String?) {
        sendMoveCount++
        lastMove = listOf(fromRow, fromCol, toRow, toCol, promotion)
        lastPromotion = promotion
    }

    override fun resign() { resigned = true }
    override fun offerDraw() { drawOffered = true }
    override fun acceptDraw() { drawAccepted = true }
    override fun declineDraw() { drawDeclined = true }
    override fun requestRematch() { rematchRequested = true }
    override fun respondRematch(requestId: String, action: String) {
        lastRematchAction = action
        lastRematchRequestId = requestId
    }
    override fun cancelRematch(requestId: String) = Unit
}
