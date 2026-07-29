package com.boardcalls.feature.matchmaking

import com.boardcalls.core.networking.ApiConfiguration
import com.boardcalls.core.models.FeatureReadiness
import com.boardcalls.core.models.GameState
import com.boardcalls.core.models.MatchSnapshot
import com.boardcalls.core.models.OpponentInfo
import com.boardcalls.core.models.Piece
import com.boardcalls.core.models.TimingInfo
import com.boardcalls.core.models.gameProtocolJson
import com.boardcalls.core.networking.AuthTokenProvider
import com.boardcalls.core.networking.BoardCallsHttpClient
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.flow.first
import kotlinx.serialization.encodeToString
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class MatchmakingRepositoryTest {

    private lateinit var server: MockWebServer
    private lateinit var repository: DefaultMatchmakingRepository

    @Before
    fun setup() {
        server = MockWebServer()
        server.start()
        val config = ApiConfiguration("test", server.url("/").toString(), server.url("/").toString().replace("http", "ws"), "https://app.boardcalls.com")
        val httpClient = BoardCallsHttpClient(config, AuthTokenProvider { null }, client = OkHttpClient())
        repository = DefaultMatchmakingRepository(httpClient)
    }

    @After
    fun teardown() {
        server.shutdown()
    }

    @Test
    fun `initial state is idle`() = runTest {
        assertEquals(MatchmakingState.Idle, repository.queueState.first())
    }

    @Test
    fun `readiness is active`() = runTest {
        val readiness = repository.readiness.first()
        assertTrue(readiness.isReady)
        assertNotNull(readiness.message)
    }

    @Test
    fun `joinQueue success with match transitions to Matched`() = runTest {
        server.enqueue(MockResponse().setResponseCode(200).setBody(gameProtocolJson.encodeToString(sampleSnapshot)))
        val result = repository.joinQueue(5, "chat")
        assertTrue(result is MatchmakingState.Matched)
        assertEquals("match-1", (result as MatchmakingState.Matched).snapshot.id)
        assertEquals(1, server.requestCount)
    }

    @Test
    fun `joinQueue success without match transitions to Waiting`() = runTest {
        server.enqueue(MockResponse().setResponseCode(200).setBody("""{"status":"waiting"}"""))
        val result = repository.joinQueue(10, "chess")
        assertTrue(result is MatchmakingState.Waiting)
        val waiting = result as MatchmakingState.Waiting
        assertEquals(10, waiting.minutes)
        assertEquals("chess", waiting.mode)
        assertEquals(1, server.requestCount)
    }

    @Test
    fun `joinQueue failure transitions to Error`() = runTest {
        server.enqueue(MockResponse().setResponseCode(500).setBody("""{"error":"Internal server error"}"""))
        val result = repository.joinQueue(5, "chat")
        assertTrue(result is MatchmakingState.Error)
        assertEquals(1, server.requestCount)
    }

    @Test
    fun `duplicate joinQueue prevention when already waiting`() = runTest {
        server.enqueue(MockResponse().setResponseCode(200).setBody("""{"status":"waiting"}"""))
        repository.joinQueue(5, "chat")
        val result = repository.joinQueue(10, "chess")
        assertTrue(result is MatchmakingState.Waiting)
        assertEquals(5, (result as MatchmakingState.Waiting).minutes)
        assertEquals(1, server.requestCount)
    }

    @Test
    fun `joinQueue with network failure transitions to Error`() = runTest {
        server.shutdown()
        val altServer = MockWebServer()
        altServer.start()
        val config = ApiConfiguration("test", altServer.url("/").toString(), altServer.url("/").toString().replace("http", "ws"), "https://app.boardcalls.com")
        val httpClient = BoardCallsHttpClient(config, AuthTokenProvider { null }, client = OkHttpClient())
        val repo = DefaultMatchmakingRepository(httpClient)
        altServer.shutdown()
        val result = repo.joinQueue(5, "chat")
        assertTrue(result is MatchmakingState.Error)
    }

    @Test
    fun `leaveQueue success transitions to Idle`() = runTest {
        server.enqueue(MockResponse().setResponseCode(200).setBody("""{"status":"waiting"}"""))
        server.enqueue(MockResponse().setResponseCode(200).setBody("""{"left":true}"""))
        repository.joinQueue(5, "chat")
        val result = repository.leaveQueue()
        assertTrue(result is MatchmakingState.Idle)
        assertEquals(2, server.requestCount)
    }

    @Test
    fun `leaveQueue failure transitions to Error`() = runTest {
        server.enqueue(MockResponse().setResponseCode(500).setBody("""{"error":"Failed to leave"}"""))
        val result = repository.leaveQueue()
        assertTrue(result is MatchmakingState.Error)
    }

    @Test
    fun `checkStatus returns Matched when snapshot received`() = runTest {
        server.enqueue(MockResponse().setResponseCode(200).setBody("""{"status":"waiting"}"""))
        server.enqueue(MockResponse().setResponseCode(200).setBody(gameProtocolJson.encodeToString(sampleSnapshot)))
        repository.joinQueue(5, "chat")
        val result = repository.checkStatus()
        assertTrue(result is MatchmakingState.Matched)
        assertEquals("match-1", (result as MatchmakingState.Matched).snapshot.id)
    }

    @Test
    fun `checkStatus stays Waiting when no match yet`() = runTest {
        server.enqueue(MockResponse().setResponseCode(200).setBody("""{"status":"waiting"}"""))
        server.enqueue(MockResponse().setResponseCode(200).setBody("""{"status":"waiting"}"""))
        repository.joinQueue(5, "chat")
        val result = repository.checkStatus()
        assertTrue(result is MatchmakingState.Waiting)
    }

    @Test
    fun `checkStatus skipped when not Waiting`() = runTest {
        val result = repository.checkStatus()
        assertTrue(result is MatchmakingState.Idle)
        assertEquals(0, server.requestCount)
    }

    @Test
    fun `checkStatus failure transitions to Error`() = runTest {
        server.enqueue(MockResponse().setResponseCode(200).setBody("""{"status":"waiting"}"""))
        server.enqueue(MockResponse().setResponseCode(500).setBody("""{"error":"Server error"}"""))
        repository.joinQueue(5, "chat")
        val result = repository.checkStatus()
        assertTrue(result is MatchmakingState.Error)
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
