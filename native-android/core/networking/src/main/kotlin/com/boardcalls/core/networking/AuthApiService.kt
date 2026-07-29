package com.boardcalls.core.networking

import com.boardcalls.core.models.AppError
import com.boardcalls.core.models.GoogleOAuthRequest
import com.boardcalls.core.models.GoogleOAuthResponse
import com.boardcalls.core.models.LogoutResponse
import com.boardcalls.core.models.SessionResponse
import com.boardcalls.core.models.UpdateCountryRequest
import com.boardcalls.core.models.UpdateGenderRequest
import com.boardcalls.core.models.UpdateUsernameRequest
import com.boardcalls.core.models.UserResponse
import kotlinx.serialization.json.Json

interface AuthenticationApi {
    suspend fun getSession(): NetworkResult<SessionResponse>
    suspend fun googleOAuth(credential: String, remember: Boolean = true): NetworkResult<GoogleOAuthResponse>
    suspend fun logout(): NetworkResult<LogoutResponse>
    suspend fun updateUsername(username: String): NetworkResult<UserResponse>
    suspend fun updateGender(gender: String): NetworkResult<UserResponse>
    suspend fun updateCountry(countryCode: String?): NetworkResult<UserResponse>
}

class AuthApiService(
    private val httpClient: BoardCallsHttpClient,
    private val json: Json = BoardCallsHttpClient.defaultJson,
) : AuthenticationApi {
    override suspend fun getSession(): NetworkResult<SessionResponse> {
        val result = httpClient.get("/api/auth/session")
        return result.flatMap { body ->
            runCatching { NetworkResult.Success(json.decodeFromString<SessionResponse>(body)) }
                .getOrElse { NetworkResult.Failure(AppError.Serialization(it.message ?: "Parse error")) }
        }
    }

    override suspend fun googleOAuth(credential: String, remember: Boolean): NetworkResult<GoogleOAuthResponse> {
        val body = json.encodeToString(GoogleOAuthRequest.serializer(), GoogleOAuthRequest(credential, remember))
        val result = httpClient.post("/api/auth/oauth/google", body)
        return result.flatMap { responseBody ->
            runCatching { NetworkResult.Success(json.decodeFromString<GoogleOAuthResponse>(responseBody)) }
                .getOrElse { NetworkResult.Failure(AppError.Serialization(it.message ?: "Parse error")) }
        }
    }

    override suspend fun logout(): NetworkResult<LogoutResponse> {
        val result = httpClient.post("/api/auth/logout")
        return result.flatMap { body ->
            runCatching { NetworkResult.Success(json.decodeFromString<LogoutResponse>(body)) }
                .getOrElse { NetworkResult.Failure(AppError.Serialization(it.message ?: "Parse error")) }
        }
    }

    override suspend fun updateUsername(username: String): NetworkResult<UserResponse> {
        val body = json.encodeToString(UpdateUsernameRequest.serializer(), UpdateUsernameRequest(username))
        val result = httpClient.put("/api/profile/username", body)
        return result.flatMap { responseBody ->
            runCatching { NetworkResult.Success(json.decodeFromString<UserResponse>(responseBody)) }
                .getOrElse { NetworkResult.Failure(AppError.Serialization(it.message ?: "Parse error")) }
        }
    }

    override suspend fun updateGender(gender: String): NetworkResult<UserResponse> {
        val body = json.encodeToString(UpdateGenderRequest.serializer(), UpdateGenderRequest(gender))
        val result = httpClient.patch("/api/account/gender", body)
        return result.flatMap { responseBody ->
            runCatching { NetworkResult.Success(json.decodeFromString<UserResponse>(responseBody)) }
                .getOrElse { NetworkResult.Failure(AppError.Serialization(it.message ?: "Parse error")) }
        }
    }

    override suspend fun updateCountry(countryCode: String?): NetworkResult<UserResponse> {
        val body = json.encodeToString(UpdateCountryRequest.serializer(), UpdateCountryRequest(countryCode))
        val result = httpClient.patch("/api/account/country", body)
        return result.flatMap { responseBody ->
            runCatching { NetworkResult.Success(json.decodeFromString<UserResponse>(responseBody)) }
                .getOrElse { NetworkResult.Failure(AppError.Serialization(it.message ?: "Parse error")) }
        }
    }
}
