package com.boardcalls.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.boardcalls.core.models.AppError
import com.boardcalls.core.models.AuthenticationState
import com.boardcalls.core.models.ConnectivityState
import com.boardcalls.core.models.FeatureReadiness
import com.boardcalls.core.models.GameState
import com.boardcalls.core.models.GoogleOAuthResponse
import com.boardcalls.core.models.LogoutResponse
import com.boardcalls.core.models.MatchSnapshot
import com.boardcalls.core.models.OpponentInfo
import com.boardcalls.core.models.Piece
import com.boardcalls.core.models.RematchRequestView
import com.boardcalls.core.models.RematchSettings
import com.boardcalls.core.models.ServerConfig
import com.boardcalls.core.models.ServerUser
import com.boardcalls.core.models.SessionResponse
import com.boardcalls.core.models.TimingInfo
import com.boardcalls.core.models.UserResponse
import com.boardcalls.core.networking.ApiConfiguration
import com.boardcalls.core.networking.AuthenticationApi
import com.boardcalls.core.networking.NetworkResult
import com.boardcalls.core.networking.SocialSocket
import com.boardcalls.feature.authentication.AuthenticationRepository
import com.boardcalls.feature.authentication.LoginScreen
import com.boardcalls.feature.game.GameActionState
import com.boardcalls.feature.game.GameConnection
import com.boardcalls.feature.game.GameEvent
import com.boardcalls.feature.game.GameRepository
import com.boardcalls.feature.game.GameScreen
import com.boardcalls.feature.game.GameViewModel
import com.boardcalls.feature.game.PendingMove
import com.boardcalls.feature.matchmaking.MatchmakingRepository
import com.boardcalls.feature.matchmaking.MatchmakingScreen
import com.boardcalls.feature.matchmaking.MatchmakingState
import com.boardcalls.feature.matchmaking.MatchmakingViewModel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

class NativeEmulatorUiTest {
    @get:Rule
    val composeRule = createComposeRule()

    @Test
    fun appLaunchRoutesToLoginAndDoesNotStayLoading() {
        val deps = FakeAppDependencies(authenticatedOnRestore = false)

        composeRule.setContent { BoardCallsTheme { BoardCallsApp(deps) } }

        composeRule.onNodeWithTag("login-screen").assertIsDisplayed()
        composeRule.onNodeWithText("Sign in with Google").assertIsDisplayed()
    }

    @Test
    fun authenticationSuccessRoutesToHomeAndConnectsSocialSocket() {
        val deps = FakeAppDependencies(authenticatedOnRestore = false)

        composeRule.setContent { BoardCallsTheme { BoardCallsApp(deps) } }
        composeRule.onNodeWithTag("login-screen").assertIsDisplayed()

        composeRule.runOnIdle { deps.authenticationRepository.authState.value = AuthenticationState.Authenticated(testUser) }

        composeRule.onNodeWithTag("home-screen").assertIsDisplayed()
        composeRule.onNodeWithText("Welcome, TestPlayer").assertIsDisplayed()
        composeRule.runOnIdle { assertEquals("/api/social-realtime", deps.socialSocket.lastConnectedPath) }
    }

    @Test
    fun tokenSessionRestorationRoutesToHome() {
        val deps = FakeAppDependencies(authenticatedOnRestore = true)

        composeRule.setContent { BoardCallsTheme { BoardCallsApp(deps) } }

        composeRule.onNodeWithTag("home-screen").assertIsDisplayed()
        composeRule.onNodeWithText("Ready to play").assertIsDisplayed()
    }

    @Test
    fun loginScreenRendersGoogleActionAndRecoverableFailure() {
        composeRule.setContent {
            BoardCallsTheme {
                LoginScreen(
                    authState = AuthenticationState.Unauthenticated,
                    googleClientId = null,
                    onGoogleIdToken = {},
                )
            }
        }

        composeRule.onNodeWithTag("login-screen").assertIsDisplayed()
        composeRule.onNodeWithTag("google-sign-in-button").assertIsDisplayed().performClick()
        composeRule.onNodeWithText("Google sign-in is not configured").assertIsDisplayed()
    }

    @Test
    fun matchmakingJoinLeaveAndMatchFoundNavigation() {
        val repo = FakeMatchmakingRepository()
        val viewModel = MatchmakingViewModel(repo)
        var matchedRoute: String? = null

        composeRule.setContent {
            BoardCallsTheme {
                MatchmakingScreen(viewModel = viewModel, onMatched = { matchedRoute = it })
            }
        }

        composeRule.onNodeWithTag("matchmaking-screen").assertIsDisplayed()
        composeRule.onNodeWithTag("join-queue-button").performClick()
        composeRule.onNodeWithText("Searching for opponent...").assertIsDisplayed()
        composeRule.runOnIdle { assertEquals(1, repo.joinCalls) }

        composeRule.onNodeWithTag("leave-queue-button").performClick()
        composeRule.onNodeWithTag("join-queue-button").assertIsDisplayed()
        composeRule.runOnIdle { assertEquals(1, repo.leaveCalls) }

        composeRule.runOnIdle { repo.queueState.value = MatchmakingState.Matched(activeSnapshot) }
        composeRule.waitForIdle()
        assertEquals("match-1", matchedRoute)
    }

    @Test
    fun gameScreenRendersBoardPlayersClocksAndMoveInteraction() {
        val repo = FakeGameRepository(activeSnapshot)
        val viewModel = GameViewModel(repo)

        composeRule.setContent { BoardCallsTheme { GameScreen(viewModel, onLeave = {}) } }
        composeRule.runOnIdle { viewModel.connect("match-1") }

        composeRule.onNodeWithTag("game-screen").assertIsDisplayed()
        composeRule.onNodeWithText("Opponent").assertIsDisplayed()
        composeRule.onNodeWithTag("opponent-clock").assertIsDisplayed()
        composeRule.onNodeWithTag("player-clock").assertIsDisplayed()
        composeRule.onNodeWithTag("square-6-0").performClick()
        composeRule.onNodeWithTag("square-5-0").performClick()

        composeRule.runOnIdle {
            assertEquals(listOf(6, 0, 5, 0), repo.lastMove?.take(4))
        }
    }

    @Test
    fun gamePromotionResignDrawAndRematchUiWork() {
        val repo = FakeGameRepository(activeSnapshot.copy(game = gameWithPawnAt(1, 0, "w")))
        val viewModel = GameViewModel(repo)

        composeRule.setContent { BoardCallsTheme { GameScreen(viewModel, onLeave = {}) } }
        composeRule.runOnIdle { viewModel.connect("match-1") }

        composeRule.onNodeWithTag("square-1-0").performClick()
        composeRule.onNodeWithTag("square-0-0").performClick()
        composeRule.onNodeWithText("Promotion").assertIsDisplayed()
        composeRule.onNodeWithText("♕").performClick()
        composeRule.runOnIdle { assertEquals("q", repo.lastPromotion) }

        composeRule.onNodeWithTag("resign-button").performClick()
        composeRule.onNodeWithText("Resign?").assertIsDisplayed()
        composeRule.onNodeWithText("Cancel").performClick()

        composeRule.onNodeWithTag("offer-draw-button").performClick()
        composeRule.runOnIdle { assertTrue(repo.drawOffered) }

        composeRule.runOnIdle { repo.applySnapshot(activeSnapshot.copy(revision = 2, drawOffer = true)) }
        composeRule.onNodeWithTag("accept-draw-button").performClick()
        composeRule.runOnIdle { assertTrue(repo.drawAccepted) }
        composeRule.onNodeWithTag("decline-draw-button").performClick()
        composeRule.runOnIdle { assertTrue(repo.drawDeclined) }

        val rematch = RematchRequestView(
            id = "rematch-1",
            direction = "incoming",
            previousMatchId = "match-1",
            player = testOpponent,
            settings = RematchSettings(minutes = 5),
            createdAt = 1_000L,
            expiresAt = 60_000L,
        )
        composeRule.runOnIdle { repo.gameEvents.tryEmit(GameEvent.RematchReceived(rematch)) }
        composeRule.onNodeWithText("Rematch?").assertIsDisplayed()
        composeRule.onNodeWithText("Accept").performClick()
        composeRule.runOnIdle { assertEquals("accept", repo.lastRematchAction) }
    }

    @Test
    fun gameTapPremoveQueuesMultipleUndoClearAndExecutesOnePerTurn() {
        val waiting = activeSnapshot.copy(game = activeSnapshot.game.copy(turn = "b"))
        val repo = FakeGameRepository(waiting)
        val viewModel = GameViewModel(repo)

        composeRule.setContent { BoardCallsTheme { GameScreen(viewModel, onLeave = {}) } }
        composeRule.runOnIdle { viewModel.connect("match-1") }

        composeRule.onNodeWithTag("square-6-0").performClick()
        composeRule.onNodeWithTag("square-5-0").performClick()
        composeRule.onNodeWithContentDescription("queued premove from").assertIsDisplayed()
        composeRule.onNodeWithContentDescription("queued premove to").assertIsDisplayed()
        composeRule.runOnIdle { assertEquals(0, repo.sendMoveCount) }

        composeRule.onNodeWithTag("square-6-1").performClick()
        composeRule.onNodeWithTag("square-5-1").performClick()
        composeRule.onNodeWithTag("square-6-2").performClick()
        composeRule.onNodeWithTag("square-5-2").performClick()
        composeRule.onNodeWithTag("premove-queue").assertIsDisplayed()
        composeRule.runOnIdle { assertEquals(3, viewModel.uiState.value.premoveQueue.size) }

        composeRule.onNodeWithTag("undo-premove-button").performClick()
        composeRule.runOnIdle { assertEquals(2, viewModel.uiState.value.premoveQueue.size) }
        composeRule.onNodeWithTag("clear-premoves-button").performClick()
        composeRule.runOnIdle { assertEquals(0, viewModel.uiState.value.premoveQueue.size) }

        composeRule.onNodeWithTag("square-6-2").performClick()
        composeRule.onNodeWithTag("square-5-2").performClick()
        composeRule.onNodeWithTag("square-6-3").performClick()
        composeRule.onNodeWithTag("square-5-3").performClick()
        composeRule.runOnIdle { repo.applySnapshot(activeSnapshot.copy(revision = 2, positionRevision = 2)) }
        composeRule.runOnIdle {
            assertEquals(1, repo.sendMoveCount)
            assertEquals(listOf(6, 2, 5, 2), repo.lastMove?.take(4))
            assertEquals(1, viewModel.uiState.value.premoveQueue.size)
        }
    }

    @Test
    fun completedGameStateRendersResultDialog() {
        val completed = activeSnapshot.copy(
            game = activeSnapshot.game.copy(status = "checkmate", winner = "w"),
        )
        val repo = FakeGameRepository(completed)
        val viewModel = GameViewModel(repo)

        composeRule.setContent { BoardCallsTheme { GameScreen(viewModel, onLeave = {}) } }
        composeRule.runOnIdle { viewModel.connect("match-1") }

        composeRule.onNodeWithText("You won!").assertIsDisplayed()
        composeRule.onNodeWithText("Checkmate").assertIsDisplayed()
        composeRule.onNodeWithText("Rematch").assertIsDisplayed()
    }

    @Test
    fun reconnectRecoveryReturnsGameScreenToStableState() {
        val repo = FakeGameRepository(activeSnapshot)
        val viewModel = GameViewModel(repo)

        composeRule.setContent { BoardCallsTheme { GameScreen(viewModel, onLeave = {}) } }
        composeRule.runOnIdle { viewModel.connect("match-1") }

        composeRule.runOnIdle {
            repo.pendingMove.value = PendingMove("move-1", 6, 0, 5, 0)
            repo.actionState.value = GameActionState.Resigning
            repo.connectionState.value = GameConnection.Reconnecting
        }
        composeRule.onNodeWithText("Reconnecting...").assertIsDisplayed()

        composeRule.runOnIdle {
            repo.pendingMove.value = null
            repo.actionState.value = GameActionState.None
            repo.applySnapshot(activeSnapshot.copy(revision = 3, positionRevision = 2))
        }

        composeRule.onNodeWithTag("game-screen").assertIsDisplayed()
        composeRule.onNodeWithTag("resign-button").assertIsEnabled()
        composeRule.runOnIdle {
            assertEquals(null, viewModel.uiState.value.pendingMove)
            assertEquals(GameActionState.None, viewModel.uiState.value.actionState)
        }
    }

    @Test
    fun staleReconnectSnapshotIsRejectedByAuthoritativeGate() {
        val repo = FakeGameRepository(activeSnapshot.copy(revision = 5, positionRevision = 5))
        val viewModel = GameViewModel(repo)

        composeRule.setContent { BoardCallsTheme { GameScreen(viewModel, onLeave = {}) } }
        composeRule.runOnIdle { viewModel.connect("match-1") }

        composeRule.runOnIdle {
            val accepted = repo.applySnapshot(activeSnapshot.copy(revision = 4, positionRevision = 4))
            assertFalse(accepted)
        }

        composeRule.onNodeWithTag("opponent-clock").assertIsDisplayed()
        composeRule.onNodeWithTag("player-clock").assertIsDisplayed()
        composeRule.runOnIdle { assertEquals(5, repo.lastSnapshot.value?.revision) }
    }
}

private class FakeAppDependencies(authenticatedOnRestore: Boolean) : AppDependencies {
    override val configuration = ApiConfiguration(
        environmentName = "local-test",
        httpBaseUrl = "http://127.0.0.1:9",
        webSocketBaseUrl = "ws://127.0.0.1:9",
        nativeOrigin = "https://app.boardcalls.com",
    )
    override val authApi = FakeAuthenticationApi()
    override val authenticationRepository = FakeAuthenticationRepository(authenticatedOnRestore)
    override val matchmakingRepository = FakeMatchmakingRepository()
    override val gameRepository = FakeGameRepository(activeSnapshot)
    override val connectivityState = MutableStateFlow(ConnectivityState.Available)
    override val socialSocket = FakeSocialSocket()
}

private class FakeAuthenticationApi : AuthenticationApi {
    override suspend fun getSession(): NetworkResult<SessionResponse> = NetworkResult.Success(
        SessionResponse(
            authenticated = false,
            user = null,
            config = ServerConfig(googleClientId = "fake-client-id"),
        ),
    )

    override suspend fun googleOAuth(credential: String, remember: Boolean): NetworkResult<GoogleOAuthResponse> =
        NetworkResult.Success(GoogleOAuthResponse(user = testUser, sessionToken = "test-session"))

    override suspend fun logout(): NetworkResult<LogoutResponse> = NetworkResult.Success(LogoutResponse(success = true))

    override suspend fun updateUsername(username: String): NetworkResult<UserResponse> =
        NetworkResult.Success(UserResponse(testUser.copy(username = username)))

    override suspend fun updateGender(gender: String): NetworkResult<UserResponse> =
        NetworkResult.Success(UserResponse(testUser.copy(gender = gender)))

    override suspend fun updateCountry(countryCode: String?): NetworkResult<UserResponse> =
        NetworkResult.Success(UserResponse(testUser.copy(countryCode = countryCode)))
}

private class FakeAuthenticationRepository(private val authenticatedOnRestore: Boolean) : AuthenticationRepository {
    override val authState = MutableStateFlow<AuthenticationState>(AuthenticationState.Initializing)

    override suspend fun initializeSession() {
        authState.value = if (authenticatedOnRestore) AuthenticationState.Authenticated(testUser) else AuthenticationState.Unauthenticated
    }

    override suspend fun signInWithGoogle(idToken: String) {
        authState.value = AuthenticationState.Authenticated(testUser)
    }

    override suspend fun updateUsername(username: String): AppError? {
        authState.value = AuthenticationState.Authenticated(testUser.copy(username = username))
        return null
    }

    override suspend fun updateGender(gender: String): AppError? {
        authState.value = AuthenticationState.Authenticated(testUser.copy(gender = gender))
        return null
    }

    override suspend fun signOut() {
        authState.value = AuthenticationState.Unauthenticated
    }
}

private class FakeMatchmakingRepository : MatchmakingRepository {
    override val readiness: Flow<FeatureReadiness> = MutableStateFlow(FeatureReadiness(isReady = true, message = "ready"))
    override val queueState = MutableStateFlow<MatchmakingState>(MatchmakingState.Idle)
    var joinCalls = 0
    var leaveCalls = 0

    override suspend fun joinQueue(minutes: Int, mode: String): MatchmakingState {
        joinCalls++
        queueState.value = MatchmakingState.Waiting(minutes, mode, joinedAt = 1_000L)
        return queueState.value
    }

    override suspend fun leaveQueue(): MatchmakingState {
        leaveCalls++
        queueState.value = MatchmakingState.Idle
        return queueState.value
    }

    override suspend fun checkStatus(): MatchmakingState = queueState.value
}

private class FakeGameRepository(private val initialSnapshot: MatchSnapshot) : GameRepository {
    override val readiness: Flow<FeatureReadiness> = MutableStateFlow(FeatureReadiness(isReady = true, message = "ready"))
    override val connectionState = MutableStateFlow<GameConnection>(GameConnection.Disconnected)
    override val gameEvents = MutableSharedFlow<GameEvent>(extraBufferCapacity = 32)
    override val lastSnapshot = MutableStateFlow<MatchSnapshot?>(null)
    override val pendingMove = MutableStateFlow<PendingMove?>(null)
    override val actionState = MutableStateFlow<GameActionState>(GameActionState.None)

    var lastMove: List<Any?>? = null
    var lastPromotion: String? = null
    var sendMoveCount = 0
    var drawOffered = false
    var drawAccepted = false
    var drawDeclined = false
    var resigned = false
    var lastRematchAction: String? = null

    override fun connect(matchId: String) {
        applySnapshot(initialSnapshot.copy(id = matchId))
    }

    override fun disconnect() {
        connectionState.value = GameConnection.Disconnected
    }

    override fun sendMove(fromRow: Int, fromCol: Int, toRow: Int, toCol: Int, promotion: String?) {
        sendMoveCount++
        lastMove = listOf(fromRow, fromCol, toRow, toCol, promotion)
        lastPromotion = promotion
        pendingMove.value = PendingMove("move-1", fromRow, fromCol, toRow, toCol, promotion)
    }

    override fun resign() {
        resigned = true
        actionState.value = GameActionState.Resigning
    }

    override fun offerDraw() { drawOffered = true }
    override fun acceptDraw() { drawAccepted = true }
    override fun declineDraw() { drawDeclined = true }
    override fun requestRematch() { lastRematchAction = "request" }
    override fun respondRematch(requestId: String, action: String) { lastRematchAction = action }
    override fun cancelRematch(requestId: String) = Unit

    fun applySnapshot(snapshot: MatchSnapshot): Boolean {
        val current = lastSnapshot.value
        if (current != null && current.id == snapshot.id) {
            if (snapshot.revision < current.revision) return false
            if (snapshot.revision == current.revision && snapshot.positionRevision <= current.positionRevision) return false
        }
        lastSnapshot.value = snapshot
        connectionState.value = GameConnection.Connected(snapshot)
        return true
    }
}

private class FakeSocialSocket : SocialSocket {
    var lastConnectedPath: String? = null
    override fun connect(path: String) { lastConnectedPath = path }
    override fun disconnect() { lastConnectedPath = null }
}

private val testUser = ServerUser(
    id = "user-1",
    email = "test@example.com",
    username = "TestPlayer",
    gender = "woman",
)

private val testOpponent = OpponentInfo(username = "Opponent", rating = 1200)
private val testTiming = TimingInfo(serverNow = System.currentTimeMillis(), turnStartedAt = System.currentTimeMillis())

private val activeSnapshot = MatchSnapshot(
    id = "match-1",
    playerColor = "w",
    opponent = testOpponent,
    minutes = 5,
    timing = testTiming,
    game = GameState(
        board = startingBoard(),
        turn = "w",
        status = "active",
        clocks = mapOf("w" to 300.0, "b" to 300.0),
    ),
    revision = 1,
    positionRevision = 1,
)

private fun startingBoard(): List<List<Piece?>> = listOf(
    listOf(Piece("r", "b"), Piece("n", "b"), Piece("b", "b"), Piece("q", "b"), Piece("k", "b"), Piece("b", "b"), Piece("n", "b"), Piece("r", "b")),
    List(8) { Piece("p", "b") },
    List(8) { null },
    List(8) { null },
    List(8) { null },
    List(8) { null },
    List(8) { Piece("p", "w") },
    listOf(Piece("r", "w"), Piece("n", "w"), Piece("b", "w"), Piece("q", "w"), Piece("k", "w"), Piece("b", "w"), Piece("n", "w"), Piece("r", "w")),
)

private fun gameWithPawnAt(row: Int, col: Int, color: String): GameState {
    val board = List(8) { MutableList<Piece?>(8) { null } }
    board[row][col] = Piece("p", color)
    return GameState(
        board = board,
        turn = "w",
        status = "active",
        clocks = mapOf("w" to 300.0, "b" to 300.0),
    )
}
