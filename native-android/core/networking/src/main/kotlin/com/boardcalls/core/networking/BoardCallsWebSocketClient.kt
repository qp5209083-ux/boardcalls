package com.boardcalls.core.networking

import com.boardcalls.core.models.AppError
import com.boardcalls.core.models.SocketStatus
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener

sealed interface SocketEvent {
    data class Text(val payload: String) : SocketEvent
    data class Failure(val error: AppError) : SocketEvent
}

class BoardCallsWebSocketClient(
    private val configuration: ApiConfiguration,
    private val tokenProvider: AuthTokenProvider,
    private val scope: CoroutineScope,
    private val reconnectPolicy: ReconnectPolicy = ReconnectPolicy(),
    client: OkHttpClient? = null,
) {
    private val client = client ?: OkHttpClient.Builder()
        .connectTimeout(CONNECT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .pingInterval(PING_INTERVAL_SECONDS, TimeUnit.SECONDS)
        .build()
    private val mutableStatus = MutableStateFlow(SocketStatus.Disconnected)
    private val mutableEvents = MutableSharedFlow<SocketEvent>(extraBufferCapacity = EVENT_BUFFER_CAPACITY)
    private var socket: WebSocket? = null
    private var reconnectJob: Job? = null
    private var path: String? = null
    private var reconnectAttempt = 0
    private var closedByClient = false
    private var connectionGeneration = 0L

    val status: StateFlow<SocketStatus> = mutableStatus.asStateFlow()
    val events: SharedFlow<SocketEvent> = mutableEvents.asSharedFlow()

    fun connect(path: String) {
        closedByClient = false
        this.path = path
        reconnectAttempt = 0
        reconnectJob?.cancel()
        socket?.close(NORMAL_CLOSE_CODE, "Replaced by client")
        socket = null
        open(path, reconnecting = false, generation = ++connectionGeneration)
    }

    fun send(payload: String): Boolean = socket?.send(payload) == true

    fun disconnect() {
        closedByClient = true
        connectionGeneration++
        reconnectJob?.cancel()
        reconnectJob = null
        socket?.close(NORMAL_CLOSE_CODE, "Client lifecycle stopped")
        socket = null
        mutableStatus.value = SocketStatus.Disconnected
    }

    private fun open(path: String, reconnecting: Boolean, generation: Long) {
        reconnectJob?.cancel()
        mutableStatus.value = if (reconnecting) SocketStatus.Reconnecting else SocketStatus.Connecting
        scope.launch {
            val url = resolveEndpoint(configuration.webSocketBaseUrl, path)
            val request = Request.Builder()
                .url(url)
                .header("Origin", configuration.nativeOrigin)
                .apply { tokenProvider.token()?.takeIf(String::isNotBlank)?.let { header(BoardCallsHttpClient.TOKEN_HEADER, it) } }
                .build()
            if (generation == connectionGeneration && !closedByClient) {
                socket = client.newWebSocket(request, listener(generation))
            }
        }
    }

    private fun listener(generation: Long) = object : WebSocketListener() {
        override fun onOpen(webSocket: WebSocket, response: Response) {
            if (!isCurrent(generation, webSocket)) return
            reconnectAttempt = 0
            mutableStatus.value = SocketStatus.Connected
        }

        override fun onMessage(webSocket: WebSocket, text: String) {
            if (!isCurrent(generation, webSocket)) return
            mutableEvents.tryEmit(SocketEvent.Text(text))
        }

        override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
            if (!isCurrent(generation, webSocket)) return
            socket = null
            if (closedByClient || code == REPLACED_CLOSE_CODE) {
                mutableStatus.value = SocketStatus.Disconnected
            } else {
                scheduleReconnect(generation)
            }
        }

        override fun onFailure(webSocket: WebSocket, error: Throwable, response: Response?) {
            if (!isCurrent(generation, webSocket)) return
            socket = null
            mutableEvents.tryEmit(SocketEvent.Failure(AppError.Connectivity(error.message ?: "WebSocket failed")))
            if (!closedByClient) scheduleReconnect(generation)
        }
    }

    private fun isCurrent(generation: Long, webSocket: WebSocket): Boolean =
        generation == connectionGeneration && webSocket === socket

    private fun scheduleReconnect(generation: Long) {
        val reconnectPath = path ?: return
        if (reconnectJob?.isActive == true) return
        mutableStatus.value = SocketStatus.Reconnecting
        reconnectJob = scope.launch {
            delay(reconnectPolicy.delayMillis(reconnectAttempt++))
            if (!closedByClient && generation == connectionGeneration) {
                reconnectJob = null
                open(reconnectPath, reconnecting = true, generation = generation)
            }
        }
    }

    private companion object {
        const val NORMAL_CLOSE_CODE = 1000
        const val REPLACED_CLOSE_CODE = 4001
        const val CONNECT_TIMEOUT_SECONDS = 10L
        const val PING_INTERVAL_SECONDS = 20L
        const val EVENT_BUFFER_CAPACITY = 32
    }
}
