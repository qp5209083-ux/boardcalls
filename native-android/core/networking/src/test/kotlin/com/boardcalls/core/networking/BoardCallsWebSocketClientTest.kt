package com.boardcalls.core.networking

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BoardCallsWebSocketClientTest {
    private val scope = CoroutineScope(Job() + Dispatchers.Unconfined)

    @Test
    fun `send rejects oversized payload`() {
        val config = ApiConfiguration("test", "http://localhost", "ws://localhost", "https://app.boardcalls.com")
        val client = BoardCallsWebSocketClient(config, AuthTokenProvider { null }, scope)
        assertFalse("Oversized payload should be rejected", client.send("x".repeat(300_000)))
    }

    @Test
    fun `send accepts normal payload`() {
        val config = ApiConfiguration("test", "http://localhost", "ws://localhost", "https://app.boardcalls.com")
        val client = BoardCallsWebSocketClient(config, AuthTokenProvider { null }, scope)
        assertTrue("Normal payload should be accepted", client.send("""{"type":"ping"}"""))
    }
}
