package com.boardcalls.feature.authentication

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.boardcalls.core.models.SessionState
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn

class AuthenticationViewModel(repository: AuthenticationRepository) : ViewModel() {
    val session: StateFlow<SessionState> = repository.session.stateIn(
        scope = viewModelScope,
        started = SharingStarted.WhileSubscribed(5_000),
        initialValue = SessionState(authenticated = false),
    )
}
