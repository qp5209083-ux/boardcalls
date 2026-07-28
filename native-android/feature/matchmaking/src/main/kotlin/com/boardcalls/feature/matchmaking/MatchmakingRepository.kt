package com.boardcalls.feature.matchmaking

import com.boardcalls.core.models.FeatureReadiness
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flowOf

interface MatchmakingRepository {
    val readiness: Flow<FeatureReadiness>
}

class FoundationMatchmakingRepository : MatchmakingRepository {
    override val readiness: Flow<FeatureReadiness> = flowOf(
        FeatureReadiness(message = "Server protocol reviewed; queue integration is intentionally pending."),
    )
}
