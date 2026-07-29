package com.boardcalls.feature.authentication

import com.boardcalls.core.models.AppError
import com.boardcalls.core.models.AuthenticationState
import com.boardcalls.core.models.ServerUser
import com.boardcalls.core.networking.AuthenticationApi
import com.boardcalls.core.networking.BoardCallsHttpClient
import com.boardcalls.core.networking.NetworkResult
import com.boardcalls.core.security.SecureTokenStore
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

interface AuthenticationRepository {
    val authState: StateFlow<AuthenticationState>

    suspend fun initializeSession()

    suspend fun signInWithGoogle(idToken: String)

    suspend fun updateUsername(username: String): AppError?

    suspend fun updateGender(gender: String): AppError?

    suspend fun signOut()
}

class DefaultAuthenticationRepository(
    private val tokenStore: SecureTokenStore,
    private val authApi: AuthenticationApi,
    httpClient: BoardCallsHttpClient,
) : AuthenticationRepository {
    private val mutableAuthState = MutableStateFlow<AuthenticationState>(AuthenticationState.Initializing)

    override val authState: StateFlow<AuthenticationState> = mutableAuthState.asStateFlow()

    init {
        httpClient.onSessionRejected = {
            mutableAuthState.value = AuthenticationState.Unauthenticated
        }
    }

    override suspend fun initializeSession() {
        val storedToken = tokenStore.read()
        if (storedToken.isNullOrBlank()) {
            mutableAuthState.value = AuthenticationState.Unauthenticated
            return
        }
        when (val result = authApi.getSession()) {
            is NetworkResult.Success -> {
                val session = result.value
                val user = session.user
                if (session.authenticated && user != null) {
                    mutableAuthState.value = resolvePostAuthState(user)
                } else {
                    tokenStore.clear()
                    mutableAuthState.value = AuthenticationState.Unauthenticated
                }
            }
            is NetworkResult.Failure -> {
                if (result.error is AppError.Http && (result.error as AppError.Http).statusCode == 401) {
                    tokenStore.clear()
                }
                mutableAuthState.value = AuthenticationState.Unauthenticated
            }
        }
    }

    override suspend fun signInWithGoogle(idToken: String) {
        mutableAuthState.value = AuthenticationState.Authenticating("google")
        when (val result = authApi.googleOAuth(idToken, remember = true)) {
            is NetworkResult.Success -> {
                val response = result.value
                val sessionToken = response.sessionToken
                if (!sessionToken.isNullOrBlank()) {
                    tokenStore.write(sessionToken)
                }
                mutableAuthState.value = resolvePostAuthState(response.user)
            }
            is NetworkResult.Failure -> {
                val errorMessage = when (val error = result.error) {
                    is AppError.Http -> error.payload.error
                    is AppError.Connectivity -> error.message
                    else -> "Authentication failed"
                }
                mutableAuthState.value = AuthenticationState.Error(errorMessage)
            }
        }
    }

    override suspend fun updateUsername(username: String): AppError? {
        return when (val result = authApi.updateUsername(username)) {
            is NetworkResult.Success -> {
                val user = result.value.user
                mutableAuthState.value = resolvePostAuthState(user)
                null
            }
            is NetworkResult.Failure -> result.error
        }
    }

    override suspend fun updateGender(gender: String): AppError? {
        return when (val result = authApi.updateGender(gender)) {
            is NetworkResult.Success -> {
                val user = result.value.user
                mutableAuthState.value = resolvePostAuthState(user)
                null
            }
            is NetworkResult.Failure -> result.error
        }
    }

    override suspend fun signOut() {
        authApi.logout()
        tokenStore.clear()
        mutableAuthState.value = AuthenticationState.Unauthenticated
    }

    private fun resolvePostAuthState(user: ServerUser): AuthenticationState {
        return when {
            user.username.isNullOrBlank() -> AuthenticationState.NeedsOnboarding(user)
            else -> AuthenticationState.Authenticated(user)
        }
    }
}
