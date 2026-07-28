package com.boardcalls.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import com.boardcalls.core.models.AuthenticationState
import com.boardcalls.feature.authentication.LoginScreen
import org.junit.Rule
import org.junit.Test

class FoundationNavigationTest {
    @get:Rule
    val composeRule = createComposeRule()

    @Test
    fun loginScreenIsNativeComposeContent() {
        composeRule.setContent {
            BoardCallsTheme {
                LoginScreen(
                    authState = AuthenticationState.Unauthenticated,
                    googleClientId = "test-client-id",
                    onGoogleIdToken = {},
                )
            }
        }
        composeRule.onNodeWithTag("login-screen").assertIsDisplayed()
    }
}
