package com.boardcalls.core.models

import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Test

class ModelsTest {
    @Test
    fun `api errors deserialize while ignoring future fields`() {
        val payload = json.decodeFromString<ApiErrorPayload>(
            """{"error":"Not allowed","code":"ACCOUNT_SUSPENDED","future":true}""",
        )

        assertEquals("Not allowed", payload.error)
        assertEquals("ACCOUNT_SUSPENDED", payload.code)
    }

    private companion object {
        val json = Json { ignoreUnknownKeys = true }
    }
}
