package com.boardcalls.feature.authentication

import com.boardcalls.core.models.SessionState
import com.boardcalls.core.security.SecureTokenStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

interface AuthenticationRepository {
    val session: Flow<SessionState>

    suspend fun storeSessionToken(token: String)

    suspend fun signOut()
}

class DefaultAuthenticationRepository(
    private val tokenStore: SecureTokenStore,
) : AuthenticationRepository {
    override val session: Flow<SessionState> = tokenStore.token.map { token ->
        SessionState(authenticated = !token.isNullOrBlank())
    }

    override suspend fun storeSessionToken(token: String) = tokenStore.write(token)

    override suspend fun signOut() = tokenStore.clear()
}
