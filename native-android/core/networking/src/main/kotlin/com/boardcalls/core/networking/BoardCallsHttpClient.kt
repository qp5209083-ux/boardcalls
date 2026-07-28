package com.boardcalls.core.networking

import android.util.Log
import com.boardcalls.core.models.ApiErrorPayload
import com.boardcalls.core.models.AppError
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import kotlin.coroutines.resume

class BoardCallsHttpClient(
    private val configuration: ApiConfiguration,
    private val tokenProvider: AuthTokenProvider,
    private val json: Json = defaultJson,
    client: OkHttpClient? = null,
) {
    private val loggerTag = "BC-HTTP"

    private val client = client ?: OkHttpClient.Builder()
        .connectTimeout(CONNECT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
        .readTimeout(READ_TIMEOUT_SECONDS, TimeUnit.SECONDS)
        .writeTimeout(WRITE_TIMEOUT_SECONDS, TimeUnit.SECONDS)
        .callTimeout(CALL_TIMEOUT_SECONDS, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .addInterceptor { chain ->
            val request = chain.request()
            try {
                Log.v(loggerTag, "${request.method} ${request.url.encodedPath}")
            } catch (_: RuntimeException) { }
            val response = chain.proceed(request)
            if (response.code == 401 && request.header(TOKEN_HEADER) != null) {
                try {
                    Log.w(loggerTag, "Received 401 for ${request.method} ${request.url.encodedPath} - session rejected")
                } catch (_: RuntimeException) { }
                onSessionRejected?.invoke()
            }
            response
        }
        .build()

    var onSessionRejected: (() -> Unit)? = null

    suspend fun get(path: String): NetworkResult<String> = execute(path, "GET", null)

    suspend fun post(path: String, body: String = "{}"): NetworkResult<String> = execute(path, "POST", body)

    suspend fun put(path: String, body: String): NetworkResult<String> = execute(path, "PUT", body)

    suspend fun patch(path: String, body: String): NetworkResult<String> = execute(path, "PATCH", body)

    suspend fun delete(path: String): NetworkResult<String> = execute(path, "DELETE", null)

    suspend fun execute(path: String, method: String, body: String?): NetworkResult<String> {
        val request = request(path, method, body)
        return try {
            val response = client.newCall(request).await()
            response.use {
                val responseBody = it.body?.string().orEmpty()
                if (it.isSuccessful) NetworkResult.Success(responseBody)
                else NetworkResult.Failure(AppError.Http(it.code, parseError(responseBody)))
            }
        } catch (error: IOException) {
            NetworkResult.Failure(AppError.Connectivity(error.message ?: "Network request failed"))
        }
    }

    private suspend fun request(path: String, method: String, body: String?): Request {
        val url = resolveEndpoint(configuration.httpBaseUrl, path)
        val builder = Request.Builder()
            .url(url)
            .header("Accept", JSON_MEDIA_TYPE)
            .header("Origin", configuration.nativeOrigin)
        val token = tokenProvider.token()
        if (!token.isNullOrBlank()) {
            builder.header(TOKEN_HEADER, token)
        }
        val requestBody = body?.toRequestBody(JSON_MEDIA_TYPE.toMediaType())
        return builder.method(method, requestBody).build()
    }

    private fun parseError(body: String): ApiErrorPayload = try {
        json.decodeFromString<ApiErrorPayload>(body)
    } catch (_: SerializationException) {
        ApiErrorPayload(error = body.take(ERROR_PREVIEW_LENGTH).ifBlank { "Request failed" })
    }

    private suspend fun Call.await(): Response = suspendCancellableCoroutine { continuation ->
        continuation.invokeOnCancellation { cancel() }
        enqueue(object : Callback {
            override fun onFailure(call: Call, error: IOException) {
                if (continuation.isActive) continuation.resumeWith(Result.failure(error))
            }

            override fun onResponse(call: Call, response: Response) {
                if (continuation.isActive) continuation.resume(response) else response.close()
            }
        })
    }

    companion object {
        const val TOKEN_HEADER = "X-BoardCalls-Token"
        private const val JSON_MEDIA_TYPE = "application/json"
        private const val CONNECT_TIMEOUT_SECONDS = 10L
        private const val READ_TIMEOUT_SECONDS = 20L
        private const val WRITE_TIMEOUT_SECONDS = 20L
        private const val CALL_TIMEOUT_SECONDS = 30L
        private const val ERROR_PREVIEW_LENGTH = 200
        val defaultJson: Json = Json { ignoreUnknownKeys = true; explicitNulls = false }
    }
}
