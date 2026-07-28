package com.boardcalls.feature.notifications

import kotlinx.coroutines.flow.Flow

interface NotificationGateway {
    val capability: Flow<NotificationCapability>

    suspend fun clearRegistration()
}

sealed interface NotificationCapability {
    data object NotConfigured : NotificationCapability
    data object Available : NotificationCapability
    data class Unavailable(val reason: String) : NotificationCapability
}
