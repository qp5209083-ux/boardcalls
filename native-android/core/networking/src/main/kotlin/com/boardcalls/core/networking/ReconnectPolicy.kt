package com.boardcalls.core.networking

import kotlin.math.min

data class ReconnectPolicy(
    val initialDelayMillis: Long = 500,
    val maximumDelayMillis: Long = 8_000,
    val multiplier: Int = 2,
) {
    init {
        require(initialDelayMillis > 0)
        require(maximumDelayMillis >= initialDelayMillis)
        require(multiplier >= 1)
    }

    fun delayMillis(attempt: Int): Long {
        if (attempt <= 0) return initialDelayMillis
        var delay = initialDelayMillis
        repeat(attempt) { delay = min(maximumDelayMillis, delay * multiplier) }
        return delay
    }
}
