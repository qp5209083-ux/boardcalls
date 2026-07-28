package com.boardcalls.feature.matchmaking

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.boardcalls.core.models.FeatureReadiness
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn

class MatchmakingViewModel(repository: MatchmakingRepository) : ViewModel() {
    val readiness: StateFlow<FeatureReadiness> = repository.readiness.stateIn(
        scope = viewModelScope,
        started = SharingStarted.WhileSubscribed(5_000),
        initialValue = FeatureReadiness(message = "Preparing native matchmaking foundation."),
    )
}
