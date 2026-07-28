package com.boardcalls.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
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
                LoginScreen(hasStoredSession = false, onOpenFoundation = {})
            }
        }
        composeRule.onNodeWithTag("login-screen").assertIsDisplayed()
    }
}
