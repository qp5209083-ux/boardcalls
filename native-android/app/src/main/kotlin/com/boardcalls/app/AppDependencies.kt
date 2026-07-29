package com.boardcalls.app

import com.boardcalls.core.models.ConnectivityState
import com.boardcalls.core.networking.ApiConfiguration
import com.boardcalls.core.networking.AuthenticationApi
import com.boardcalls.core.networking.SocialSocket
import com.boardcalls.feature.authentication.AuthenticationRepository
import com.boardcalls.feature.game.GameRepository
import com.boardcalls.feature.matchmaking.MatchmakingRepository
import kotlinx.coroutines.flow.StateFlow

interface AppDependencies {
    val configuration: ApiConfiguration
    val authApi: AuthenticationApi
    val authenticationRepository: AuthenticationRepository
    val matchmakingRepository: MatchmakingRepository
    val gameRepository: GameRepository
    val connectivityState: StateFlow<ConnectivityState>
    val socialSocket: SocialSocket
}
