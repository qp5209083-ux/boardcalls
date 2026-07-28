package com.boardcalls.core.networking

import org.junit.Assert.assertEquals
import org.junit.Test

class ApiConfigurationTest {
    @Test
    fun `endpoint resolution preserves match query parameters`() {
        val url = resolveEndpoint(
            "wss://boardcalls.com/",
            "/api/realtime?matchId=8c9a6a64-84ef-491f-a690-10362a45dd70",
        )

        assertEquals("https", url.scheme)
        assertEquals("/api/realtime", url.encodedPath)
        assertEquals("8c9a6a64-84ef-491f-a690-10362a45dd70", url.queryParameter("matchId"))
    }

    @Test
    fun `endpoint resolution joins base and relative path once`() {
        val url = resolveEndpoint("https://boardcalls.com/", "/api/auth/session")

        assertEquals("https://boardcalls.com/api/auth/session", url.toString())
    }
}
