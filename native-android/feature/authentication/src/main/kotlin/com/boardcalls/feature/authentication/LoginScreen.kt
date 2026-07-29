package com.boardcalls.feature.authentication

import android.app.Activity
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.boardcalls.core.models.AuthenticationState
import kotlinx.coroutines.launch

@Composable
fun LoginScreen(
    authState: AuthenticationState,
    googleClientId: String?,
    onGoogleIdToken: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val activity = remember { context as? Activity }
    val scope = rememberCoroutineScope()
    val googleSignInService = remember { GoogleSignInService(context) }
    var signInError by remember { mutableStateOf<String?>(null) }

    Column(
        modifier = modifier.fillMaxSize().padding(24.dp).testTag("login-screen"),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text("BoardCalls", style = MaterialTheme.typography.displaySmall, fontWeight = FontWeight.Black)
        Text("Sign in to play", color = MaterialTheme.colorScheme.primary)
        Spacer(Modifier.height(28.dp))

        Card(
            shape = RoundedCornerShape(28.dp),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainer),
        ) {
            Column(
                Modifier.padding(20.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text("Welcome", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                Text(
                    "Sign in with your Google account to play chess and connect with others.",
                    style = MaterialTheme.typography.bodyMedium,
                    textAlign = TextAlign.Center,
                )

                Spacer(Modifier.height(8.dp))

                Button(
                    onClick = {
                        val clientId = googleClientId
                        if (clientId.isNullOrBlank()) {
                            signInError = "Google sign-in is not configured"
                            return@Button
                        }
                        if (activity == null) {
                            signInError = "Internal error: no activity context"
                            return@Button
                        }
                        signInError = null
                        scope.launch {
                            val result = googleSignInService.requestIdToken(clientId)
                            result.onSuccess { idToken ->
                                onGoogleIdToken(idToken)
                            }.onFailure { error ->
                                signInError = error.message ?: "Sign-in failed"
                            }
                        }
                    },
                    modifier = Modifier.fillMaxWidth().testTag("google-sign-in-button"),
                    enabled = authState !is AuthenticationState.Authenticating,
                ) {
                    if (authState is AuthenticationState.Authenticating) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(20.dp),
                            strokeWidth = 2.dp,
                            color = MaterialTheme.colorScheme.onPrimary,
                        )
                    } else {
                        Text("Sign in with Google")
                    }
                }

                val errorMessage = (authState as? AuthenticationState.Error)?.message ?: signInError
                if (errorMessage != null) {
                    Text(
                        errorMessage,
                        color = MaterialTheme.colorScheme.error,
                        style = MaterialTheme.typography.bodySmall,
                        textAlign = TextAlign.Center,
                    )
                }

                if (googleClientId.isNullOrBlank()) {
                    Text(
                        "Google sign-in is not available. Contact support.",
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        style = MaterialTheme.typography.bodySmall,
                        textAlign = TextAlign.Center,
                    )
                }
            }
        }
    }
}
