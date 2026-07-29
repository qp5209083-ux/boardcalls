package com.boardcalls.feature.matchmaking

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.boardcalls.core.models.MatchSnapshot
import com.boardcalls.core.models.FeatureReadiness
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

data class MatchmakingUiState(
    val selectedMinutes: Int = 5,
    val selectedMode: String = "chat",
    val queueState: MatchmakingState = MatchmakingState.Idle,
    val matchedGameId: String? = null,
    val error: String? = null,
)

class MatchmakingViewModel(private val repository: MatchmakingRepository) : ViewModel() {
    val readiness: StateFlow<FeatureReadiness> = repository.readiness.stateIn(
        scope = viewModelScope,
        started = SharingStarted.WhileSubscribed(5_000),
        initialValue = FeatureReadiness(isReady = true, message = "Matchmaking active."),
    )
    private val _uiState = MutableStateFlow(MatchmakingUiState())
    val uiState: StateFlow<MatchmakingUiState> = _uiState.asStateFlow()

    private var pollJob: Job? = null

    init {
        viewModelScope.launch {
            repository.queueState.collect { state ->
                _uiState.value = _uiState.value.copy(
                    queueState = state,
                    matchedGameId = (state as? MatchmakingState.Matched)?.snapshot?.id,
                    error = (state as? MatchmakingState.Error)?.message,
                )
                if (state !is MatchmakingState.Waiting) stopPolling()
            }
        }
        checkExistingMatch()
    }

    fun selectTime(minutes: Int) {
        _uiState.value = _uiState.value.copy(selectedMinutes = minutes)
    }

    fun selectMode(mode: String) {
        _uiState.value = _uiState.value.copy(selectedMode = mode)
    }

    fun joinQueue() {
        val state = _uiState.value
        if (state.queueState is MatchmakingState.Waiting) return
        viewModelScope.launch {
            val result = repository.joinQueue(state.selectedMinutes, state.selectedMode)
            if (result is MatchmakingState.Waiting) startPolling()
        }
    }

    fun leaveQueue() {
        stopPolling()
        viewModelScope.launch { repository.leaveQueue() }
    }

    fun clearError() {
        _uiState.value = _uiState.value.copy(error = null)
    }

    private fun startPolling() {
        pollJob?.cancel()
        pollJob = viewModelScope.launch {
            while (true) {
                delay(15_000)
                repository.checkStatus()
            }
        }
    }

    private fun stopPolling() {
        pollJob?.cancel()
        pollJob = null
    }

    private fun checkExistingMatch() {
        viewModelScope.launch {
            val result = repository.checkStatus()
            if (result is MatchmakingState.Matched) {
                _uiState.value = _uiState.value.copy(matchedGameId = result.snapshot.id)
            }
        }
    }

    override fun onCleared() {
        stopPolling()
        super.onCleared()
    }
}
