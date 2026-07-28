package com.boardcalls.feature.authentication

import com.boardcalls.core.models.AuthenticationState
import com.boardcalls.core.networking.ApiConfiguration
import com.boardcalls.core.networking.AuthTokenProvider
import com.boardcalls.core.networking.AuthApiService
import com.boardcalls.core.networking.BoardCallsHttpClient
import com.boardcalls.core.security.SecureTokenStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AuthenticationRepositoryTest {
    @Test
    fun `unauthenticated when no token stored`() = runTest {
        val tokenStore = FakeTokenStore()
        val server = MockWebServer()
        server.enqueue(MockResponse().setResponseCode(200).setBody("""{"authenticated":true,"user":{"id":"1","username":"test"}}"""))
        server.start()
        val repository = createRepository(tokenStore, server.url("/").toString())
        repository.initializeSession()
        server.shutdown()
        val state = repository.authState.first()
        assertTrue("Expected Unauthenticated state", state is AuthenticationState.Unauthenticated)
    }

    @Test
    fun `authenticated when valid stored token`() = runTest {
        val tokenStore = FakeTokenStore()
        tokenStore.write("valid-token")
        val server = MockWebServer()
        server.enqueue(MockResponse().setResponseCode(200).setBody(
            """{"authenticated":true,"user":{"id":"1","username":"testuser"}}"""
        ))
        server.start()
        val repository = createRepository(tokenStore, server.url("/").toString())
        repository.initializeSession()
        server.shutdown()
        val state = repository.authState.first()
        assertTrue("Expected Authenticated state", state is AuthenticationState.Authenticated)
    }

    @Test
    fun `sign out clears token and transitions to unauthenticated`() = runTest {
        val tokenStore = FakeTokenStore()
        tokenStore.write("valid-token")
        val repository = createRepository(tokenStore)
        repository.signOut()
        assertFalse("Token should be cleared", tokenStore.hasToken())
        val state = repository.authState.first()
        assertTrue("Expected Unauthenticated state", state is AuthenticationState.Unauthenticated)
    }

    @Test
    fun `expired session clears stored token`() = runTest {
        val tokenStore = FakeTokenStore()
        tokenStore.write("expired-token")
        val server = MockWebServer()
        server.enqueue(MockResponse().setResponseCode(200).setBody(
            """{"authenticated":false,"user":null}"""
        ))
        server.start()
        val repository = createRepository(tokenStore, server.url("/").toString())
        repository.initializeSession()
        server.shutdown()
        assertFalse("Expired session token should be cleared", tokenStore.hasToken())
        val state = repository.authState.first()
        assertTrue(state is AuthenticationState.Unauthenticated)
    }
}

private fun createRepository(
    tokenStore: FakeTokenStore,
    apiUrl: String = "http://localhost:8080",
): DefaultAuthenticationRepository {
    val configuration = ApiConfiguration("test", apiUrl, apiUrl.replace("http", "ws"), "https://app.boardcalls.com")
    val httpClient = BoardCallsHttpClient(configuration, AuthTokenProvider { tokenStore.read() })
    val authApi = AuthApiService(httpClient)
    return DefaultAuthenticationRepository(tokenStore, authApi, httpClient)
}

private class FakeTokenStore : SecureTokenStore {
    private val value = MutableStateFlow<String?>(null)
    override val token: Flow<String?> = value

    override suspend fun read(): String? = value.value

    override suspend fun write(token: String) { value.value = token }

    override suspend fun clear() { value.value = null }

    fun hasToken(): Boolean = value.value != null
}
