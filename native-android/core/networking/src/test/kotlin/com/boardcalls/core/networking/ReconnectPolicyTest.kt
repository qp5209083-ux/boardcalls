package com.boardcalls.core.networking

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ReconnectPolicyTest {
    @Test
    fun `delay grows exponentially and remains capped`() {
        val policy = ReconnectPolicy(initialDelayMillis = 500, maximumDelayMillis = 4_000, maxAttempts = 100)
        val r0 = policy.delayMillis(0)
        assertTrue("Expected delay near 500, got ${r0.delayMs}", r0.delayMs in 400..600)
        assertTrue(r0.shouldRetry)
        val r1 = policy.delayMillis(1)
        assertTrue("Expected delay near 1000, got ${r1.delayMs}", r1.delayMs in 500..1500)
        assertTrue(r1.shouldRetry)
        val r3 = policy.delayMillis(3)
        assertTrue("Expected delay near 4000, got ${r3.delayMs}", r3.delayMs in 3200..4800)
        assertTrue(r3.shouldRetry)
        val r20 = policy.delayMillis(20)
        assertTrue("Expected capped delay near 4000, got ${r20.delayMs}", r20.delayMs in 3200..4800)
        assertTrue(r20.shouldRetry)
    }

    @Test
    fun `stops retrying after max attempts`() {
        val policy = ReconnectPolicy(maxAttempts = 3)
        assertTrue(policy.delayMillis(0).shouldRetry)
        assertTrue(policy.delayMillis(1).shouldRetry)
        assertTrue(policy.delayMillis(2).shouldRetry)
        assertFalse(policy.delayMillis(3).shouldRetry)
    }

    @Test
    fun `zero max attempts prevents any retry`() {
        val policy = ReconnectPolicy(maxAttempts = 0)
        assertFalse(policy.delayMillis(0).shouldRetry)
    }

    @Test
    fun `jitter produces varied delays`() {
        val policy = ReconnectPolicy(initialDelayMillis = 1000, maximumDelayMillis = 2000, jitterFraction = 0.5)
        val delays = (1..20).map { policy.delayMillis(0).delayMs }
        val uniqueDelays = delays.distinct()
        assertTrue("Expected jitter to produce variation", uniqueDelays.size > 1)
        delays.forEach { assertTrue("Delay $it out of jitter range", it in 500..1500) }
    }
}
