package com.boardcalls.core.security

import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * Contract tests for [SecureTokenStore] using an in-memory implementation.
 *
 * These tests verify the abstract contract:
 * - token save and retrieval
 * - token clearing
 * - missing-token behaviour (returns null)
 * - no plaintext token persistence after clear
 * - flow emits correct states
 *
 * Behaviour requiring Android Keystore (corrupt encrypted data, invalidated key,
 * hardware-backed encryption) requires Android instrumentation tests on a
 * real device or emulator — not reproducible in JVM unit tests.
 */
class SecureTokenStoreContractTest {
    @Test
    fun `read returns null when no token stored`() = runTest {
        val store = InMemorySecureTokenStore()
        assertNull(store.read())
    }

    @Test
    fun `flow emits null when no token stored`() = runTest {
        val store = InMemorySecureTokenStore()
        assertNull(store.token.first())
    }

    @Test
    fun `write and read returns the stored token`() = runTest {
        val store = InMemorySecureTokenStore()
        store.write("session-token-abc")
        assertEquals("session-token-abc", store.read())
    }

    @Test
    fun `flow reflects written token`() = runTest {
        val store = InMemorySecureTokenStore()
        store.write("another-token")
        assertEquals("another-token", store.token.first())
    }

    @Test
    fun `clear removes token`() = runTest {
        val store = InMemorySecureTokenStore()
        store.write("token-to-clear")
        store.clear()
        assertNull(store.read())
    }

    @Test
    fun `clear updates flow to null`() = runTest {
        val store = InMemorySecureTokenStore()
        store.write("token")
        store.clear()
        assertNull(store.token.first())
    }

    @Test
    fun `repeated writes update token`() = runTest {
        val store = InMemorySecureTokenStore()
        store.write("first")
        store.write("second")
        assertEquals("second", store.read())
    }

    @Test(expected = IllegalArgumentException::class)
    fun `blank token is rejected`() = runTest {
        val store = InMemorySecureTokenStore()
        store.write("   ")
    }

    @Test(expected = IllegalArgumentException::class)
    fun `empty token is rejected`() = runTest {
        val store = InMemorySecureTokenStore()
        store.write("")
    }

    @Test
    fun `write then clear then write round-trips`() = runTest {
        val store = InMemorySecureTokenStore()
        store.write("a")
        store.clear()
        assertNull(store.read())
        store.write("b")
        assertEquals("b", store.read())
    }

    @Test
    fun `double clear is safe`() = runTest {
        val store = InMemorySecureTokenStore()
        store.write("x")
        store.clear()
        store.clear()
        assertNull(store.read())
    }
}

/**
 * In-memory [SecureTokenStore] for contract testing.
 *
 * Does NOT provide encryption — that requires Android Keystore which is
 * unavailable in JVM unit tests. Use [KeystoreSecureTokenStore] on device.
 */
internal class InMemorySecureTokenStore : SecureTokenStore {
    private val _token = MutableStateFlow<String?>(null)

    override val token: Flow<String?> = _token.asStateFlow()

    override suspend fun read(): String? = _token.value

    override suspend fun write(token: String) {
        require(token.isNotBlank()) { "Session token must not be blank." }
        _token.value = token
    }

    override suspend fun clear() { _token.value = null }
}
