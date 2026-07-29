package com.boardcalls.feature.authentication

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.boardcalls.core.models.AppError
import com.boardcalls.core.models.AuthenticationState
import com.boardcalls.core.networking.AuthenticationApi
import com.boardcalls.core.networking.NetworkResult
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

class AuthenticationViewModel(
    private val repository: AuthenticationRepository,
    private val authApi: AuthenticationApi,
) : ViewModel() {
    val authState: StateFlow<AuthenticationState> = repository.authState.stateIn(
        scope = viewModelScope,
        started = SharingStarted.WhileSubscribed(5_000),
        initialValue = AuthenticationState.Initializing,
    )

    private var serverGoogleClientId: String? = null

    fun initialize() {
        viewModelScope.launch {
            val sessionResult = authApi.getSession()
            serverGoogleClientId = when (sessionResult) {
                is NetworkResult.Success -> sessionResult.value.config?.googleClientId
                is NetworkResult.Failure -> null
            }
            repository.initializeSession()
        }
    }

    fun onGoogleIdToken(idToken: String) {
        viewModelScope.launch {
            repository.signInWithGoogle(idToken)
        }
    }

    fun updateUsername(username: String) {
        viewModelScope.launch {
            repository.updateUsername(username)
        }
    }

    fun updateGender(gender: String) {
        viewModelScope.launch {
            repository.updateGender(gender)
        }
    }

    fun signOut() {
        viewModelScope.launch {
            repository.signOut()
        }
    }

    fun googleClientId(): String? = serverGoogleClientId
}
