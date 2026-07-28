package com.boardcalls.feature.authentication

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp

@Composable
fun OnboardingScreen(
    initialGender: String?,
    onComplete: (username: String, gender: String) -> Unit,
    modifier: Modifier = Modifier,
) {
    var username by rememberSaveable { mutableStateOf("") }
    var gender by rememberSaveable { mutableStateOf(initialGender ?: "") }
    var saving by rememberSaveable { mutableStateOf(false) }
    var errorMessage by rememberSaveable { mutableStateOf<String?>(null) }

    Column(
        modifier = modifier.fillMaxSize().padding(24.dp).testTag("onboarding-screen"),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text("BoardCalls", style = MaterialTheme.typography.displaySmall, fontWeight = FontWeight.Black)
        Spacer(Modifier.height(28.dp))

        Card(
            shape = RoundedCornerShape(28.dp),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainer),
        ) {
            Column(
                Modifier.padding(20.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Text("Complete your profile", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                Text(
                    "Choose a username and gender to start playing.",
                    style = MaterialTheme.typography.bodyMedium,
                )

                OutlinedTextField(
                    value = username,
                    onValueChange = { username = it.take(20); errorMessage = null },
                    label = { Text("Username") },
                    supportingText = { Text("3-20 characters, letters and numbers") },
                    singleLine = true,
                    enabled = !saving,
                    isError = errorMessage != null,
                    modifier = Modifier.fillMaxWidth(),
                )

                OutlinedTextField(
                    value = gender,
                    onValueChange = { gender = it.lowercase().take(6); errorMessage = null },
                    label = { Text("Gender") },
                    supportingText = { Text("male or female") },
                    singleLine = true,
                    enabled = !saving,
                    isError = errorMessage != null,
                    modifier = Modifier.fillMaxWidth(),
                )

                val displayedError = errorMessage
                if (displayedError != null) {
                    Text(
                        displayedError,
                        color = MaterialTheme.colorScheme.error,
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.fillMaxWidth(),
                        textAlign = TextAlign.Start,
                    )
                }

                Button(
                    onClick = {
                        val trimmed = username.trim()
                        val genderTrimmed = gender.trim().lowercase()
                        if (trimmed.length < 3) {
                            errorMessage = "Username must be at least 3 characters"
                            return@Button
                        }
                        if (genderTrimmed != "male" && genderTrimmed != "female") {
                            errorMessage = "Gender must be male or female"
                            return@Button
                        }
                        saving = true
                        errorMessage = null
                        onComplete(trimmed, genderTrimmed)
                    },
                    modifier = Modifier.fillMaxWidth(),
                    enabled = !saving,
                ) {
                    if (saving) {
                        CircularProgressIndicator(
                            modifier = Modifier.padding(end = 8.dp).height(16.dp),
                            strokeWidth = 2.dp,
                            color = MaterialTheme.colorScheme.onPrimary,
                        )
                    }
                    Text(if (saving) "Saving..." else "Continue")
                }
            }
        }
    }
}
