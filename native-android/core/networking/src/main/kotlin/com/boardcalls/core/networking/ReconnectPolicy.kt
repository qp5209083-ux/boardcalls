package com.boardcalls.core.networking

import kotlin.math.min
import kotlin.random.Random

data class ReconnectPolicy(
    val initialDelayMillis: Long = 500,
    val maximumDelayMillis: Long = 8_000,
    val multiplier: Int = 2,
    val maxAttempts: Int = 10,
    val jitterFraction: Double = 0.2,
) {
    init {
        require(initialDelayMillis > 0)
        require(maximumDelayMillis >= initialDelayMillis)
        require(multiplier >= 1)
        require(maxAttempts >= 0)
        require(jitterFraction in 0.0..1.0)
    }

    data class Result(val delayMs: Long, val shouldRetry: Boolean)

    fun delayMillis(attempt: Int): Result = when {
        attempt >= maxAttempts -> Result(0, false)
        attempt < 0 -> Result(initialDelayMillis, true)
        else -> {
            var delay = initialDelayMillis.toDouble()
            repeat(attempt) { delay = min(maximumDelayMillis.toDouble(), delay * multiplier) }
            val jitter = delay * jitterFraction
            val finalDelay = (delay - jitter + Random.nextDouble() * jitter * 2).toLong()
            Result(finalDelay.coerceAtLeast(1L), shouldRetry = true)
        }
    }
}
