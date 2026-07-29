package com.boardcalls.feature.game

import com.boardcalls.core.networking.ApiConfiguration
import com.boardcalls.core.models.GameState
import com.boardcalls.core.models.MatchSnapshot
import com.boardcalls.core.models.OpponentInfo
import com.boardcalls.core.models.Piece
import com.boardcalls.core.models.TimingInfo
import com.boardcalls.core.models.gameProtocolJson
import com.boardcalls.core.networking.AuthTokenProvider
import com.boardcalls.core.networking.BoardCallsHttpClient
import com.boardcalls.core.networking.BoardCallsWebSocketClient
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import kotlinx.serialization.encodeToString
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class GameRepositoryTest {

    private lateinit var httpServer: MockWebServer
    private lateinit var wsServer: MockWebServer
    private lateinit var repository: DefaultGameRepository
    private val testScope = CoroutineScope(UnconfinedTestDispatcher())

    @Before
    fun setup() {
        Dispatchers.setMain(UnconfinedTestDispatcher())
        httpServer = MockWebServer()
        httpServer.start()
        wsServer = MockWebServer()
        wsServer.start()
        val config = ApiConfiguration(
            "test", httpServer.url("/").toString(),
            wsServer.url("/").toString().replace("http", "ws"),
            "https://app.boardcalls.com",
        )
        val tokenProvider = AuthTokenProvider { null }
        val httpClient = BoardCallsHttpClient(config, tokenProvider, client = OkHttpClient())
        val webSocketClient = BoardCallsWebSocketClient(config, tokenProvider, testScope, client = OkHttpClient())
        repository = DefaultGameRepository(webSocketClient, httpClient, testScope, gameProtocolJson)
    }

    @After
    fun teardown() {
        httpServer.shutdown()
        wsServer.shutdown()
        Dispatchers.resetMain()
    }

    @Test
    fun `initial state is disconnected`() {
        assertTrue(repository.connectionState.value is GameConnection.Disconnected)
        assertNull(repository.lastSnapshot.value)
    }

    @Test
    fun `readiness is active`() = runTest {
        val readiness = repository.readiness.first()
        assertTrue(readiness.isReady)
        assertNotNull(readiness.message)
    }

    @Test
    fun `disconnect resets state and clears pending move`() {
        reflectConnected(sampleSnapshot)
        repository.disconnect()
        assertTrue(repository.connectionState.value is GameConnection.Disconnected)
        assertNull(repository.pendingMove.value)
        assertEquals(GameActionState.None, repository.actionState.value)
    }

    @Test
    fun `sendMove with connected state creates pending move`() {
        reflectConnected(sampleSnapshot)
        repository.sendMove(6, 0, 4, 0, null)
        val pending = repository.pendingMove.value
        assertNotNull(pending)
        assertEquals(6, pending?.fromRow)
        assertEquals(4, pending?.toRow)
    }

    @Test
    fun `sendMove blocked when not connected`() {
        repository.sendMove(6, 0, 4, 0, null)
        assertNull(repository.pendingMove.value)
    }

    @Test
    fun `sendMove blocked when pending move exists`() {
        reflectConnected(sampleSnapshot)
        repository.sendMove(6, 0, 4, 0, null)
        repository.sendMove(6, 1, 4, 1, null)
        val pending = repository.pendingMove.value
        assertNotNull(pending)
        assertEquals(6, pending?.fromRow)
        assertEquals(0, pending?.fromCol)
    }

    @Test
    fun `sendMove blocked when not player turn`() {
        reflectConnected(sampleSnapshot.copy(playerColor = "b"))
        repository.sendMove(6, 0, 4, 0, null)
        assertNull(repository.pendingMove.value)
    }

    @Test
    fun `sendMove blocked when game not active`() {
        val overSnapshot = sampleSnapshot.copy(game = sampleSnapshot.game.copy(status = "checkmate"))
        reflectConnected(overSnapshot)
        repository.sendMove(6, 0, 4, 0, null)
        assertNull(repository.pendingMove.value)
    }

    @Test
    fun `resign sends HTTP request`() {
        reflectConnected(sampleSnapshot)
        httpServer.enqueue(MockResponse().setResponseCode(200).setBody("{}"))
        repository.resign()
        val request = httpServer.takeRequest()
        assertEquals("POST", request.method)
        assertTrue(request.path!!.contains("/resign"))
    }

    @Test
    fun `resign blocked when action in progress`() {
        reflectConnected(sampleSnapshot)
        val actionField = DefaultGameRepository::class.java.getDeclaredField("_actionState")
        actionField.isAccessible = true
        val actionFlow = actionField.get(repository) as MutableStateFlow<GameActionState>
        actionFlow.value = GameActionState.Resigning
        repository.resign()
        assertEquals(0, httpServer.requestCount)
    }

    @Test
    fun `offerDraw sends HTTP request`() {
        reflectConnected(sampleSnapshot)
        httpServer.enqueue(MockResponse().setResponseCode(200).setBody("{}"))
        repository.offerDraw()
        val request = httpServer.takeRequest()
        assertEquals("POST", request.method)
        assertTrue(request.path!!.contains("/draw"))
    }

    @Test
    fun `acceptDraw sends HTTP request`() {
        reflectConnected(sampleSnapshot)
        httpServer.enqueue(MockResponse().setResponseCode(200).setBody("{}"))
        repository.acceptDraw()
        val request = httpServer.takeRequest()
        assertEquals("POST", request.method)
    }

    @Test
    fun `declineDraw sends HTTP request`() {
        reflectConnected(sampleSnapshot)
        httpServer.enqueue(MockResponse().setResponseCode(200).setBody("{}"))
        repository.declineDraw()
        val request = httpServer.takeRequest()
        assertEquals("POST", request.method)
    }

    @Test
    fun `resign response with valid snapshot updates last snapshot`() = runTest {
        reflectConnected(sampleSnapshot)
        val updatedSnapshot = sampleSnapshot.copy(revision = 2, game = sampleSnapshot.game.copy(status = "resigned", winner = "b"))
        httpServer.enqueue(MockResponse().setResponseCode(200).setBody(gameProtocolJson.encodeToString(updatedSnapshot)))
        repository.resign()
        val latest = repository.lastSnapshot.first { it?.revision == 2 }
        assertEquals(2, latest?.revision)
    }

    @Test
    fun `disconnect clears pending move and actions`() {
        reflectConnected(sampleSnapshot)
        repository.sendMove(6, 0, 4, 0, null)
        assertNotNull(repository.pendingMove.value)
        repository.disconnect()
        assertNull(repository.pendingMove.value)
        assertEquals(GameActionState.None, repository.actionState.value)
    }

    private fun reflectConnected(snapshot: MatchSnapshot) {
        val connectionField = DefaultGameRepository::class.java.getDeclaredField("_connectionState")
        connectionField.isAccessible = true
        val connectionFlow = connectionField.get(repository) as MutableStateFlow<GameConnection>
        connectionFlow.value = GameConnection.Connected(snapshot)
        val snapshotField = DefaultGameRepository::class.java.getDeclaredField("_lastSnapshot")
        snapshotField.isAccessible = true
        val snapshotFlow = snapshotField.get(repository) as MutableStateFlow<MatchSnapshot?>
        snapshotFlow.value = snapshot
    }

    companion object {
        private val sampleOpponent = OpponentInfo(username = "opponent", rating = 1200)
        private val sampleTiming = TimingInfo(serverNow = 1000L, turnStartedAt = 1000L)
        private val sampleGameState = GameState(
            board = List(8) { MutableList<Piece?>(8) { null } },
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
    }
}
