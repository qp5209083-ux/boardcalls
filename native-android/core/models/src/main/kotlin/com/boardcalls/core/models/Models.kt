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

@Serializable
data class ServerConfig(
    @SerialName("googleClientId") val googleClientId: String? = null,
)

@Serializable
data class ServerUser(
    val id: String = "",
    val email: String? = null,
    val username: String? = null,
    val avatar: String? = null,
    val countryCode: String? = null,
    val gender: String? = null,
    val rating: Int = 1200,
    val wins: Int = 0,
    val losses: Int = 0,
    val role: String = "user",
    val accountStatus: String = "active",
)

@Serializable
data class SessionResponse(
    val authenticated: Boolean = false,
    val user: ServerUser? = null,
    val config: ServerConfig? = null,
)

@Serializable
data class GoogleOAuthResponse(
    val user: ServerUser,
    @SerialName("sessionToken") val sessionToken: String? = null,
)

@Serializable
data class LogoutResponse(
    val success: Boolean = false,
)

@Serializable
data class UpdateUsernameRequest(val username: String)

@Serializable
data class UpdateGenderRequest(val gender: String)

@Serializable
data class UpdateCountryRequest(val countryCode: String? = null)

@Serializable
data class UserResponse(val user: ServerUser)

@Serializable
data class GoogleOAuthRequest(
    val credential: String,
    val remember: Boolean = true,
)

sealed interface AuthenticationState {
    data object Initializing : AuthenticationState
    data object Unauthenticated : AuthenticationState
    data class Authenticating(val provider: String = "google") : AuthenticationState
    data class Authenticated(val user: ServerUser) : AuthenticationState
    data class NeedsOnboarding(val user: ServerUser) : AuthenticationState
    data class Error(val message: String) : AuthenticationState
}
