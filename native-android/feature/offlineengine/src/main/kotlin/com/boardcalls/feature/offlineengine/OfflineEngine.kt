package com.boardcalls.feature.offlineengine

import kotlinx.coroutines.flow.Flow

interface OfflineEngine {
    val availability: Flow<EngineAvailability>

    suspend fun shutdown()
}

sealed interface EngineAvailability {
    data object NotBundled : EngineAvailability
    data object Ready : EngineAvailability
    data class Unavailable(val reason: String) : EngineAvailability
}
