package com.boardcalls.feature.notifications

import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flowOf

class FoundationNotificationGateway : NotificationGateway {
    override val capability: Flow<NotificationCapability> = flowOf(NotificationCapability.NotConfigured)

    override suspend fun clearRegistration() = Unit
}
