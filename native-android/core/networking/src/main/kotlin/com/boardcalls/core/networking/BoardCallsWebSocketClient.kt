package com.boardcalls.core.networking

import com.boardcalls.core.models.AppError
import com.boardcalls.core.models.SocketStatus
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.channels.Channel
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

interface SocialSocket {
    fun connect(path: String)
    fun disconnect()
}

class BoardCallsWebSocketClient(
    private val configuration: ApiConfiguration,
    private val tokenProvider: AuthTokenProvider,
    private val scope: CoroutineScope,
    private val reconnectPolicy: ReconnectPolicy = ReconnectPolicy(),
    client: OkHttpClient? = null,
) : SocialSocket {
    private val client = client ?: OkHttpClient.Builder()
        .connectTimeout(CONNECT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .pingInterval(PING_INTERVAL_SECONDS, TimeUnit.SECONDS)
        .build()
    private val mutableStatus = MutableStateFlow(SocketStatus.Disconnected)
    private val mutableEvents = MutableSharedFlow<SocketEvent>(extraBufferCapacity = EVENT_BUFFER_CAPACITY)
    private val outbound = Channel<String>(OUTBOUND_QUEUE_CAPACITY, onBufferOverflow = BufferOverflow.DROP_OLDEST)
    private var socket: WebSocket? = null
    private var reconnectJob: Job? = null
    private var sendJob: Job? = null
    private var path: String? = null
    private var reconnectAttempt = 0
    private var closedByClient = false
    private var connectionGeneration = 0L

    val status: StateFlow<SocketStatus> = mutableStatus.asStateFlow()
    val events: SharedFlow<SocketEvent> = mutableEvents.asSharedFlow()

    override fun connect(path: String) {
        closedByClient = false
        this.path = path
        reconnectAttempt = 0
        reconnectJob?.cancel()
        sendJob?.cancel()
        socket?.close(NORMAL_CLOSE_CODE, "Replaced by client")
        socket = null
        open(path, reconnecting = false, generation = ++connectionGeneration)
        sendJob = scope.launch {
            for (payload in outbound) {
                if (payload.length > MAX_PAYLOAD_SIZE) continue
                socket?.send(payload)
            }
        }
    }

    fun send(payload: String): Boolean {
        if (payload.length > MAX_PAYLOAD_SIZE) return false
        return outbound.trySend(payload).isSuccess
    }

    override fun disconnect() {
        closedByClient = true
        connectionGeneration++
        reconnectJob?.cancel()
        sendJob?.cancel()
        sendJob = null
        socket?.close(NORMAL_CLOSE_CODE, "Client lifecycle stopped")
        socket = null
        outbound.trySend(CLOSE_SENTINEL)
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
            if (text.length > MAX_PAYLOAD_SIZE) {
                webSocket.close(PAYLOAD_TOO_LARGE_CODE, "Payload exceeds maximum size")
                return
            }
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
        if (path == null || reconnectJob?.isActive == true) return
        val policyResult = reconnectPolicy.delayMillis(reconnectAttempt)
        if (!policyResult.shouldRetry) {
            mutableStatus.value = SocketStatus.Disconnected
            return
        }
        reconnectAttempt++
        mutableStatus.value = SocketStatus.Reconnecting
        reconnectJob = scope.launch {
            delay(policyResult.delayMs)
            if (!closedByClient && generation == connectionGeneration) {
                reconnectJob = null
                open(path!!, reconnecting = true, generation = generation)
            }
        }
    }

    private companion object {
        const val NORMAL_CLOSE_CODE = 1000
        const val REPLACED_CLOSE_CODE = 4001
        const val PAYLOAD_TOO_LARGE_CODE = 4002
        const val UNPARSEABLE_MESSAGE_CODE = 4003
        const val CONNECT_TIMEOUT_SECONDS = 10L
        const val PING_INTERVAL_SECONDS = 20L
        const val EVENT_BUFFER_CAPACITY = 32
        const val OUTBOUND_QUEUE_CAPACITY = 64
        const val MAX_PAYLOAD_SIZE = 256 * 1024
        const val CLOSE_SENTINEL = ""
    }
}
