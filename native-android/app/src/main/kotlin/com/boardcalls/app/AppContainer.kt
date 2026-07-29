package com.boardcalls.app

import android.content.Context
import com.boardcalls.core.networking.ApiConfiguration
import com.boardcalls.core.networking.AuthApiService
import com.boardcalls.core.networking.AuthTokenProvider
import com.boardcalls.core.networking.BoardCallsHttpClient
import com.boardcalls.core.networking.BoardCallsWebSocketClient
import com.boardcalls.core.networking.ConnectivityObserver
import com.boardcalls.core.security.KeystoreSecureTokenStore
import com.boardcalls.core.security.SecureTokenStore
import com.boardcalls.feature.authentication.AuthenticationRepository
import com.boardcalls.feature.authentication.DefaultAuthenticationRepository
import com.boardcalls.feature.authentication.GoogleSignInService
import com.boardcalls.feature.game.DefaultGameRepository
import com.boardcalls.feature.game.GameRepository
import com.boardcalls.feature.matchmaking.DefaultMatchmakingRepository
import com.boardcalls.feature.matchmaking.MatchmakingRepository
import com.boardcalls.feature.notifications.FoundationNotificationGateway
import com.boardcalls.feature.notifications.NotificationGateway
import com.boardcalls.feature.offlineengine.FoundationOfflineEngine
import com.boardcalls.feature.offlineengine.OfflineEngine
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

class AppContainer(context: Context) : AppDependencies {
    private val applicationScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    override val configuration = ApiConfiguration(
        environmentName = BuildConfig.ENVIRONMENT_NAME,
        httpBaseUrl = BuildConfig.API_BASE_URL,
        webSocketBaseUrl = BuildConfig.WEB_SOCKET_BASE_URL,
        nativeOrigin = BuildConfig.NATIVE_ORIGIN,
    )
    val tokenStore: SecureTokenStore = KeystoreSecureTokenStore(context)
    private val tokenProvider = AuthTokenProvider { tokenStore.read() }
    val httpClient = BoardCallsHttpClient(configuration, tokenProvider)
    override val authApi = AuthApiService(httpClient)
    val webSocketClient = BoardCallsWebSocketClient(configuration, tokenProvider, applicationScope)
    val connectivityObserver = ConnectivityObserver(context)
    override val connectivityState = connectivityObserver.state
    override val socialSocket = webSocketClient
    override val authenticationRepository: AuthenticationRepository = DefaultAuthenticationRepository(
        tokenStore = tokenStore,
        authApi = authApi,
        httpClient = httpClient,
    )
    override val matchmakingRepository: MatchmakingRepository = DefaultMatchmakingRepository(httpClient)
    override val gameRepository: GameRepository = DefaultGameRepository(webSocketClient, httpClient, applicationScope)
    val offlineEngine: OfflineEngine = FoundationOfflineEngine()
    val notificationGateway: NotificationGateway = FoundationNotificationGateway()
}
