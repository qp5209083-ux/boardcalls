package com.boardcalls.core.security

import kotlinx.coroutines.flow.Flow

interface SecureTokenStore {
    val token: Flow<String?>

    suspend fun read(): String?

    suspend fun write(token: String)

    suspend fun clear()
}
