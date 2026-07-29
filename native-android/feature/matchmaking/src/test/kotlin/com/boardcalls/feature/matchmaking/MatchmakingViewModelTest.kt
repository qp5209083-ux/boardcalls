package com.boardcalls.feature.matchmaking

import com.boardcalls.core.models.FeatureReadiness
import com.boardcalls.core.models.MatchSnapshot
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class MatchmakingViewModelTest {

    private lateinit var fakeRepo: FakeMatchmakingRepository

    @Before
    fun setup() {
        Dispatchers.setMain(UnconfinedTestDispatcher())
        fakeRepo = FakeMatchmakingRepository()
    }

    @After
    fun teardown() {
        Dispatchers.resetMain()
    }

    @Test
    fun `initial ui state has defaults`() {
        val viewModel = MatchmakingViewModel(fakeRepo)
        val state = viewModel.uiState.value
        assertEquals(5, state.selectedMinutes)
        assertEquals("chat", state.selectedMode)
        assertTrue(state.queueState is MatchmakingState.Idle)
        assertNull(state.matchedGameId)
        assertNull(state.error)
    }

    @Test
    fun `selectTime updates minutes`() {
        val viewModel = MatchmakingViewModel(fakeRepo)
        viewModel.selectTime(10)
        assertEquals(10, viewModel.uiState.value.selectedMinutes)
    }

    @Test
    fun `selectMode updates mode`() {
        val viewModel = MatchmakingViewModel(fakeRepo)
        viewModel.selectMode("chess")
        assertEquals("chess", viewModel.uiState.value.selectedMode)
    }

    @Test
    fun `joinQueue transitions to Waiting`() {
        fakeRepo.joinQueueResult = MatchmakingState.Waiting(5, "chat", 1000L)
        val viewModel = MatchmakingViewModel(fakeRepo)
        viewModel.joinQueue()
        val state = viewModel.uiState.value
        assertTrue(state.queueState is MatchmakingState.Waiting)
        assertNull(state.matchedGameId)
    }

    @Test
    fun `joinQueue with direct match sets matchedGameId`() {
        fakeRepo.joinQueueResult = MatchmakingState.Matched(FakeMatchmakingRepository.testSnapshot)
        val viewModel = MatchmakingViewModel(fakeRepo)
        viewModel.joinQueue()
        val state = viewModel.uiState.value
        assertTrue(state.queueState is MatchmakingState.Matched)
        assertEquals("match-1", state.matchedGameId)
    }

    @Test
    fun `joinQueue with error sets error field`() {
        fakeRepo.joinQueueResult = MatchmakingState.Error("Server error")
        val viewModel = MatchmakingViewModel(fakeRepo)
        viewModel.joinQueue()
        val state = viewModel.uiState.value
        assertTrue(state.queueState is MatchmakingState.Error)
        assertEquals("Server error", state.error)
    }

    @Test
    fun `duplicate joinQueue does not make extra call`() {
        fakeRepo.joinQueueResult = MatchmakingState.Waiting(5, "chat", 1000L)
        val viewModel = MatchmakingViewModel(fakeRepo)
        viewModel.joinQueue()
        viewModel.joinQueue()
        assertEquals(1, fakeRepo.joinQueueCallCount)
    }

    @Test
    fun `leaveQueue resets to Idle`() {
        fakeRepo.leaveQueueResult = MatchmakingState.Idle
        fakeRepo.queueStateFlow.value = MatchmakingState.Waiting(5, "chat", 1000L)
        val viewModel = MatchmakingViewModel(fakeRepo)
        viewModel.leaveQueue()
        assertTrue(viewModel.uiState.value.queueState is MatchmakingState.Idle)
    }

    @Test
    fun `clearError resets error field`() {
        val viewModel = MatchmakingViewModel(fakeRepo)
        viewModel.clearError()
        assertNull(viewModel.uiState.value.error)
    }

    @Test
    fun `queue state changes update ui state`() {
        val viewModel = MatchmakingViewModel(fakeRepo)
        fakeRepo.queueStateFlow.value = MatchmakingState.Waiting(10, "chess", 2000L)
        val state = viewModel.uiState.value
        assertTrue(state.queueState is MatchmakingState.Waiting)
        val waiting = state.queueState as MatchmakingState.Waiting
        assertEquals(10, waiting.minutes)
        assertEquals("chess", waiting.mode)
    }
}

class FakeMatchmakingRepository : MatchmakingRepository {
    override val readiness: Flow<FeatureReadiness> = MutableStateFlow(
        FeatureReadiness(isReady = true, message = "Test"),
    )
    val queueStateFlow = MutableStateFlow<MatchmakingState>(MatchmakingState.Idle)
    override val queueState: Flow<MatchmakingState> = queueStateFlow.asStateFlow()

    var joinQueueResult: MatchmakingState = MatchmakingState.Idle
    var joinQueueCallCount = 0
    var leaveQueueResult: MatchmakingState = MatchmakingState.Idle

    override suspend fun joinQueue(minutes: Int, mode: String): MatchmakingState {
        joinQueueCallCount++
        queueStateFlow.value = joinQueueResult
        return joinQueueResult
    }

    override suspend fun leaveQueue(): MatchmakingState {
        if (leaveQueueResult is MatchmakingState.Idle) {
            queueStateFlow.value = MatchmakingState.Idle
        }
        return leaveQueueResult
    }

    override suspend fun checkStatus(): MatchmakingState = queueStateFlow.value

    companion object {
        val testSnapshot = MatchSnapshot(
            id = "match-1",
            playerColor = "w",
            opponent = com.boardcalls.core.models.OpponentInfo(username = "opponent", rating = 1200),
            minutes = 5,
            timing = com.boardcalls.core.models.TimingInfo(serverNow = 1000L, turnStartedAt = 1000L),
            game = com.boardcalls.core.models.GameState(
                board = List(8) { MutableList<com.boardcalls.core.models.Piece?>(8) { null } },
                turn = "w",
                status = "active",
                clocks = mapOf("w" to 300.0, "b" to 300.0),
            ),
            revision = 1,
            positionRevision = 1,
        )
    }
}
