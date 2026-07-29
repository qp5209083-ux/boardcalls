package com.boardcalls.feature.game

import com.boardcalls.core.networking.ApiConfiguration
import com.boardcalls.core.models.GameState
import com.boardcalls.core.models.MatchSnapshot
import com.boardcalls.core.models.OpponentInfo
import com.boardcalls.core.models.Piece
import com.boardcalls.core.models.SocketStatus
import com.boardcalls.core.models.TimingInfo
import com.boardcalls.core.models.gameProtocolJson
import com.boardcalls.core.networking.AuthTokenProvider
import com.boardcalls.core.networking.BoardCallsHttpClient
import com.boardcalls.core.networking.BoardCallsWebSocketClient
import com.boardcalls.core.networking.SocketEvent
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import kotlinx.serialization.encodeToString
import okhttp3.OkHttpClient
import okhttp3.WebSocket
import okhttp3.WebSocketListener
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
    private lateinit var webSocketClient: BoardCallsWebSocketClient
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
        webSocketClient = BoardCallsWebSocketClient(config, tokenProvider, testScope, client = OkHttpClient())
        repository = DefaultGameRepository(webSocketClient, httpClient, testScope, gameProtocolJson)
        wsServer.enqueue(MockResponse().withWebSocketUpgrade(object : WebSocketListener() {}))
    }

    @After
    fun teardown() {
        try { repository.disconnect() } catch (_: Exception) {}
        try { httpServer.shutdown() } catch (_: Exception) {}
        try { wsServer.shutdown() } catch (_: Exception) {}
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
    fun `disconnect resets state and clears last snapshot`() {
        reflectConnected(sampleSnapshot)
        repository.disconnect()
        assertTrue(repository.connectionState.value is GameConnection.Disconnected)
        assertNull(repository.lastSnapshot.value)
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

    @Test
    fun `reconnecting status sets reconnecting state`() {
        repository.connect("match-1")
        setWebSocketStatus(SocketStatus.Reconnecting)
        assertTrue(repository.connectionState.value is GameConnection.Reconnecting)
    }

    @Test
    fun `ready event after reconnect clears pending move`() {
        repository.connect("match-1")
        startConnected(sampleSnapshot)
        setRepositoryPendingMove(PendingMove("move-1", 6, 0, 4, 0))
        assertNotNull(repository.pendingMove.value)
        setWebSocketStatus(SocketStatus.Reconnecting)
        emitReadJson(mkReady(sampleSnapshot.copy(revision = 2, positionRevision = 2)))
        assertNull(repository.pendingMove.value)
    }

    @Test
    fun `ready event after reconnect clears action state`() {
        repository.connect("match-1")
        startConnected(sampleSnapshot)
        setRepositoryActionState(GameActionState.Resigning)
        assertEquals(GameActionState.Resigning, repository.actionState.value)
        setWebSocketStatus(SocketStatus.Reconnecting)
        emitReadJson(mkReady(sampleSnapshot.copy(revision = 2, positionRevision = 2)))
        assertEquals(GameActionState.None, repository.actionState.value)
    }

    @Test
    fun `ready event after reconnect applies snapshot`() {
        repository.connect("match-1")
        startConnected(sampleSnapshot)
        setWebSocketStatus(SocketStatus.Reconnecting)
        val updated = sampleSnapshot.copy(revision = 2, positionRevision = 2)
        emitReadJson(mkReady(updated))
        assertEquals(2, repository.lastSnapshot.value?.revision)
        val conn = repository.connectionState.value
        assertTrue(conn is GameConnection.Connected)
        assertEquals(2, (conn as GameConnection.Connected).snapshot.revision)
    }

    @Test
    fun `ready event with stale revision is rejected`() {
        repository.connect("match-1")
        startConnected(sampleSnapshot.copy(revision = 5, positionRevision = 5))
        setWebSocketStatus(SocketStatus.Reconnecting)
        emitReadJson(mkReady(sampleSnapshot.copy(revision = 3, positionRevision = 3)))
        assertEquals(5, repository.lastSnapshot.value?.revision)
    }

    @Test
    fun `ready event with equal revision and lower positionRevision is rejected`() {
        repository.connect("match-1")
        startConnected(sampleSnapshot.copy(revision = 5, positionRevision = 5))
        setWebSocketStatus(SocketStatus.Reconnecting)
        emitReadJson(mkReady(sampleSnapshot.copy(revision = 5, positionRevision = 3)))
        assertEquals(5, repository.lastSnapshot.value?.revision)
        assertEquals(5, repository.lastSnapshot.value?.positionRevision)
    }

    @Test
    fun `ready event with equal revision and higher positionRevision is accepted`() {
        repository.connect("match-1")
        startConnected(sampleSnapshot.copy(revision = 5, positionRevision = 5))
        setWebSocketStatus(SocketStatus.Reconnecting)
        emitReadJson(mkReady(sampleSnapshot.copy(revision = 5, positionRevision = 6)))
        assertEquals(6, repository.lastSnapshot.value?.positionRevision)
    }

    @Test
    fun `ready event from different match overwrites snapshot`() {
        repository.connect("match-1")
        startConnected(sampleSnapshot.copy(revision = 10))
        setWebSocketStatus(SocketStatus.Reconnecting)
        val newMatch = sampleSnapshot.copy(id = "match-2", revision = 1, positionRevision = 1)
        emitReadJson(mkReady(newMatch))
        assertEquals("match-2", repository.lastSnapshot.value?.id)
    }

    @Test
    fun `multiple reconnecting events do not cause duplicate processing`() {
        repository.connect("match-1")
        startConnected(sampleSnapshot)
        setWebSocketStatus(SocketStatus.Reconnecting)
        setWebSocketStatus(SocketStatus.Reconnecting)
        emitReadJson(mkReady(sampleSnapshot.copy(revision = 2, positionRevision = 2)))
        val conn = repository.connectionState.value
        assertTrue(conn is GameConnection.Connected)
    }

    @Test
    fun `ready event without reconnect does not clear pending move`() {
        repository.connect("match-1")
        startConnected(sampleSnapshot)
        repository.sendMove(6, 0, 4, 0, null)
        assertNotNull(repository.pendingMove.value)
        emitReadJson(mkReady(sampleSnapshot.copy(revision = 1, positionRevision = 1)))
        assertNotNull(repository.pendingMove.value)
    }

    @Test
    fun `error during reconnect triggers HTTP fallback`() = runTest {
        httpServer.enqueue(MockResponse().setResponseCode(200).setBody(
            gameProtocolJson.encodeToString(sampleSnapshot.copy(revision = 2, positionRevision = 2))
        ))
        repository.connect("match-1")
        startConnected(sampleSnapshot)
        setWebSocketStatus(SocketStatus.Reconnecting)
        emitReadJson("""{"type":"error","message":"rejected","code":"AUTH_REQUIRED"}""")
        val latest = repository.lastSnapshot.first { it?.revision == 2 }
        assertEquals(2, latest?.revision)
    }

    @Test
    fun `error during reconnect with valid match fallback uses it`() {
        val fallbackMatch = sampleSnapshot.copy(revision = 2, positionRevision = 2)
        repository.connect("match-1")
        startConnected(sampleSnapshot)
        setWebSocketStatus(SocketStatus.Reconnecting)
        val errorJson = """{"type":"error","message":"match error","code":"MATCH_ERROR","match":${gameProtocolJson.encodeToString(fallbackMatch)}}"""
        emitReadJson(errorJson)
        assertEquals(2, repository.lastSnapshot.value?.revision)
    }

    @Test
    fun `pending move cleared before ready event during reconnect`() {
        repository.connect("match-1")
        startConnected(sampleSnapshot)
        setRepositoryPendingMove(PendingMove("m1", 6, 0, 4, 0))
        setWebSocketStatus(SocketStatus.Reconnecting)
        emitReadJson(mkReady(sampleSnapshot.copy(revision = 2, positionRevision = 2)))
        assertNull(repository.pendingMove.value)
    }

    @Test
    fun `action state cleared before ready event during reconnect`() {
        repository.connect("match-1")
        startConnected(sampleSnapshot)
        setRepositoryActionState(GameActionState.OfferingDraw)
        setWebSocketStatus(SocketStatus.Reconnecting)
        emitReadJson(mkReady(sampleSnapshot.copy(revision = 2, positionRevision = 2)))
        assertEquals(GameActionState.None, repository.actionState.value)
    }

    @Test
    fun `disconnect during reconnect cancels everything`() {
        repository.connect("match-1")
        startConnected(sampleSnapshot)
        setWebSocketStatus(SocketStatus.Reconnecting)
        repository.disconnect()
        assertTrue(repository.connectionState.value is GameConnection.Disconnected)
        assertNull(repository.lastSnapshot.value)
    }

    @Test
    fun `ready event after reconnect with completed game applies snapshot`() {
        repository.connect("match-1")
        startConnected(sampleSnapshot)
        setWebSocketStatus(SocketStatus.Reconnecting)
        val completed = sampleSnapshot.copy(
            revision = 2, positionRevision = 2,
            game = sampleSnapshot.game.copy(status = "checkmate", winner = "w"),
        )
        emitReadJson(mkReady(completed))
        assertEquals("checkmate", repository.lastSnapshot.value?.game?.status)
    }

    private fun setWebSocketStatus(status: SocketStatus) {
        val statusField = BoardCallsWebSocketClient::class.java.getDeclaredField("mutableStatus")
        statusField.isAccessible = true
        val mutableStatus = statusField.get(webSocketClient) as MutableStateFlow<SocketStatus>
        mutableStatus.value = status
    }

    private fun startConnected(snapshot: MatchSnapshot) {
        val field = DefaultGameRepository::class.java.getDeclaredField("isReconnecting")
        field.isAccessible = true
        field.set(repository, false)
        reflectConnected(snapshot)
    }

    private fun setRepositoryPendingMove(pm: PendingMove) {
        val field = DefaultGameRepository::class.java.getDeclaredField("_pendingMove")
        field.isAccessible = true
        val flow = field.get(repository) as MutableStateFlow<PendingMove?>
        flow.value = pm
    }

    private fun setRepositoryActionState(state: GameActionState) {
        val field = DefaultGameRepository::class.java.getDeclaredField("_actionState")
        field.isAccessible = true
        val flow = field.get(repository) as MutableStateFlow<GameActionState>
        flow.value = state
    }

    private fun emitReadJson(text: String) {
        val eventsField = BoardCallsWebSocketClient::class.java.getDeclaredField("mutableEvents")
        eventsField.isAccessible = true
        val mutableEvents = eventsField.get(webSocketClient) as MutableSharedFlow<SocketEvent>
        mutableEvents.tryEmit(SocketEvent.Text(text))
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

        private fun mkReady(snapshot: MatchSnapshot): String {
            val matchJson = gameProtocolJson.encodeToString(snapshot)
            return """{"type":"ready","match":$matchJson,"serverNow":1000}"""
        }
    }
}
