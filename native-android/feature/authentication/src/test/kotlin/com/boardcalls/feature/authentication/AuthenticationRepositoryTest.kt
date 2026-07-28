package com.boardcalls.feature.authentication

import com.boardcalls.core.security.SecureTokenStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AuthenticationRepositoryTest {
    @Test
    fun `repository reflects secure token presence and sign out`() = runTest {
        val tokenStore = FakeTokenStore()
        val repository = DefaultAuthenticationRepository(tokenStore)
        assertFalse(repository.session.first().authenticated)

        repository.storeSessionToken("opaque-session-token")
        assertTrue(repository.session.first().authenticated)

        repository.signOut()
        assertFalse(repository.session.first().authenticated)
    }
}

private class FakeTokenStore : SecureTokenStore {
    private val value = MutableStateFlow<String?>(null)
    override val token: Flow<String?> = value

    override suspend fun read(): String? = value.value

    override suspend fun write(token: String) { value.value = token }

    override suspend fun clear() { value.value = null }
}
