package com.boardcalls.core.models

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class ApiErrorPayload(
    val error: String = "Request failed",
    val code: String = "UNKNOWN_ERROR",
)

sealed interface AppError {
    data class Http(val statusCode: Int, val payload: ApiErrorPayload) : AppError
    data class Connectivity(val message: String) : AppError
    data class Serialization(val message: String) : AppError
    data class Unexpected(val message: String) : AppError
}

enum class ConnectivityState {
    Available,
    Unavailable,
}

enum class SocketStatus {
    Disconnected,
    Connecting,
    Connected,
    Reconnecting,
}

@Serializable
data class SessionState(
    val authenticated: Boolean,
    val username: String? = null,
)

@Serializable
data class FeatureReadiness(
    @SerialName("ready") val isReady: Boolean = false,
    val message: String,
)
