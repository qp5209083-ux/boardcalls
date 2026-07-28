package com.boardcalls.core.networking

import org.junit.Assert.assertEquals
import org.junit.Test

class ReconnectPolicyTest {
    @Test
    fun `delay grows exponentially and remains capped`() {
        val policy = ReconnectPolicy(initialDelayMillis = 500, maximumDelayMillis = 4_000)

        assertEquals(500, policy.delayMillis(0))
        assertEquals(1_000, policy.delayMillis(1))
        assertEquals(4_000, policy.delayMillis(3))
        assertEquals(4_000, policy.delayMillis(20))
    }
}
