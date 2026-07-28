package com.boardcalls.feature.offlineengine

import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flowOf

class FoundationOfflineEngine : OfflineEngine {
    override val availability: Flow<EngineAvailability> = flowOf(EngineAvailability.NotBundled)

    override suspend fun shutdown() = Unit
}
