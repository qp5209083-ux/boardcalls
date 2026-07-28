package com.boardcalls.feature.game

import com.boardcalls.core.models.FeatureReadiness
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flowOf

interface GameRepository {
    val readiness: Flow<FeatureReadiness>
}

class FoundationGameRepository : GameRepository {
    override val readiness: Flow<FeatureReadiness> = flowOf(
        FeatureReadiness(message = "Authoritative move transport is intentionally not connected yet."),
    )
}
