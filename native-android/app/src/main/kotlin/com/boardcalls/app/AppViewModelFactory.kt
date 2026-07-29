package com.boardcalls.app

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import com.boardcalls.feature.authentication.AuthenticationViewModel
import com.boardcalls.feature.game.GameViewModel
import com.boardcalls.feature.matchmaking.MatchmakingViewModel

class AppViewModelFactory(private val container: AppDependencies) : ViewModelProvider.Factory {
    @Suppress("UNCHECKED_CAST")
    override fun <T : ViewModel> create(modelClass: Class<T>): T = when {
        modelClass.isAssignableFrom(AuthenticationViewModel::class.java) -> {
            AuthenticationViewModel(container.authenticationRepository, container.authApi) as T
        }
        modelClass.isAssignableFrom(MatchmakingViewModel::class.java) -> {
            MatchmakingViewModel(container.matchmakingRepository) as T
        }
        modelClass.isAssignableFrom(GameViewModel::class.java) -> {
            GameViewModel(container.gameRepository) as T
        }
        else -> error("Unknown ViewModel: ${modelClass.name}")
    }
}
