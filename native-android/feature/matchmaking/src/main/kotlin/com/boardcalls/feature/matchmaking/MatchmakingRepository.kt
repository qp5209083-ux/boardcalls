package com.boardcalls.feature.matchmaking

import com.boardcalls.core.models.AppError
import com.boardcalls.core.models.FeatureReadiness
import com.boardcalls.core.models.MatchSnapshot
import com.boardcalls.core.models.MatchmakingJoinRequest
import com.boardcalls.core.networking.BoardCallsHttpClient
import com.boardcalls.core.networking.NetworkResult
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

sealed interface MatchmakingState {
    data object Idle : MatchmakingState
    data class Waiting(val minutes: Int, val mode: String, val joinedAt: Long) : MatchmakingState
    data class Matched(val snapshot: MatchSnapshot) : MatchmakingState
    data class Error(val message: String) : MatchmakingState
}

interface MatchmakingRepository {
    val readiness: Flow<FeatureReadiness>
    val queueState: Flow<MatchmakingState>
    suspend fun joinQueue(minutes: Int, mode: String): MatchmakingState
    suspend fun leaveQueue(): MatchmakingState
    suspend fun checkStatus(): MatchmakingState
}

class DefaultMatchmakingRepository(
    private val httpClient: BoardCallsHttpClient,
) : MatchmakingRepository {
    override val readiness: Flow<FeatureReadiness> = MutableStateFlow(
        FeatureReadiness(isReady = true, message = "Matchmaking is active."),
    )

    private val json = Json { ignoreUnknownKeys = true; explicitNulls = false }
    private val _queueState = MutableStateFlow<MatchmakingState>(MatchmakingState.Idle)
    override val queueState: Flow<MatchmakingState> = _queueState.asStateFlow()

    override suspend fun joinQueue(minutes: Int, mode: String): MatchmakingState {
        if (_queueState.value is MatchmakingState.Waiting) return _queueState.value
        val body = json.encodeToString(MatchmakingJoinRequest(minutes, mode))
        return when (val result = httpClient.post("/api/matchmaking/join", body)) {
            is NetworkResult.Success -> {
                val snapshot = tryParseSnapshot(result.value)
                if (snapshot != null) {
                    MatchmakingState.Matched(snapshot).also { _queueState.value = it }
                } else {
                    MatchmakingState.Waiting(minutes, mode, System.currentTimeMillis()).also { _queueState.value = it }
                }
            }
            is NetworkResult.Failure -> {
                MatchmakingState.Error(errorMessage(result.error)).also { _queueState.value = it }
            }
        }
    }

    override suspend fun leaveQueue(): MatchmakingState {
        return when (val result = httpClient.delete("/api/matchmaking")) {
            is NetworkResult.Success -> MatchmakingState.Idle.also { _queueState.value = it }
            is NetworkResult.Failure -> {
                MatchmakingState.Error(errorMessage(result.error)).also { _queueState.value = it }
            }
        }
    }

    override suspend fun checkStatus(): MatchmakingState {
        if (_queueState.value !is MatchmakingState.Waiting) return _queueState.value
        return when (val result = httpClient.get("/api/matchmaking/status")) {
            is NetworkResult.Success -> {
                val snapshot = tryParseSnapshot(result.value)
                if (snapshot != null) {
                    MatchmakingState.Matched(snapshot).also { _queueState.value = it }
                } else {
                    _queueState.value
                }
            }
            is NetworkResult.Failure -> {
                MatchmakingState.Error(errorMessage(result.error)).also { _queueState.value = it }
            }
        }
    }

    private fun errorMessage(error: AppError): String = when (error) {
        is AppError.Connectivity -> error.message
        is AppError.Http -> error.payload.error
        is AppError.Serialization -> error.message
        is AppError.Unexpected -> error.message
    }

    private fun tryParseSnapshot(jsonBody: String): MatchSnapshot? = try {
        json.decodeFromString<MatchSnapshot>(jsonBody)
    } catch (_: Exception) {
        null
    }
}
