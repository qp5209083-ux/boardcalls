package com.boardcalls.core.networking

import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl

data class ApiConfiguration(
    val environmentName: String,
    val httpBaseUrl: String,
    val webSocketBaseUrl: String,
    val nativeOrigin: String,
)

fun interface AuthTokenProvider {
    suspend fun token(): String?
}

internal fun resolveEndpoint(baseUrl: String, path: String): HttpUrl {
    val requestBaseUrl = when {
        baseUrl.startsWith("wss://") -> "https://${baseUrl.removePrefix("wss://")}"
        baseUrl.startsWith("ws://") -> "http://${baseUrl.removePrefix("ws://")}"
        else -> baseUrl
    }
    return "${requestBaseUrl.trimEnd('/')}/${path.trimStart('/')}".toHttpUrl()
}
