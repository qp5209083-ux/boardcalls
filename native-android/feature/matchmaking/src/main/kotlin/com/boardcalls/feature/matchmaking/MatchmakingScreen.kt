package com.boardcalls.feature.matchmaking

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedCard
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle

data class TimeControl(val minutes: Int, val label: String, val description: String)

private val timeControls = listOf(
    TimeControl(1, "1", "Bullet"),
    TimeControl(3, "3", "Blitz"),
    TimeControl(5, "5", "Rapid"),
    TimeControl(10, "10", "Classic"),
    TimeControl(30, "30", "Long"),
)

@Composable
fun MatchmakingScreen(
    viewModel: MatchmakingViewModel,
    onMatched: (matchId: String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()

    if (state.matchedGameId != null) {
        onMatched(state.matchedGameId!!)
        return
    }

    Column(
        modifier = modifier.fillMaxSize().padding(24.dp).testTag("matchmaking-screen"),
        verticalArrangement = Arrangement.spacedBy(20.dp),
    ) {
        Text("Find a match", style = MaterialTheme.typography.displaySmall, fontWeight = FontWeight.Black)

        Text("Time control", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            items(timeControls) { tc ->
                val selected = state.selectedMinutes == tc.minutes
                OutlinedCard(
                    onClick = { viewModel.selectTime(tc.minutes) },
                    border = if (selected) BorderStroke(2.dp, MaterialTheme.colorScheme.primary) else BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                    shape = RoundedCornerShape(16.dp),
                ) {
                    Column(
                        Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Text(tc.minutes.toString(), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                        Text(tc.description, style = MaterialTheme.typography.labelSmall)
                    }
                }
            }
        }

        Text("Mode", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            ModeChip("chat", "Chat", state.selectedMode == "chat") { viewModel.selectMode("chat") }
            ModeChip("call", "Call", state.selectedMode == "call") { viewModel.selectMode("call") }
        }

        when (val qs = state.queueState) {
            is MatchmakingState.Idle -> {
                Button(
                    onClick = { viewModel.joinQueue() },
                    modifier = Modifier.fillMaxWidth().height(52.dp).testTag("join-queue-button"),
                    shape = RoundedCornerShape(26.dp),
                ) {
                    Text("Find opponent", style = MaterialTheme.typography.titleMedium)
                }
            }
            is MatchmakingState.Waiting -> {
                Card(
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer),
                    shape = RoundedCornerShape(28.dp),
                ) {
                    Column(Modifier.fillMaxWidth().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        CircularProgressIndicator(modifier = Modifier.size(40.dp))
                        Spacer(Modifier.height(16.dp))
                        Text("Searching for opponent...", style = MaterialTheme.typography.titleMedium)
                        Text("${qs.minutes} min • ${qs.mode}", color = MaterialTheme.colorScheme.onPrimaryContainer)
                        Spacer(Modifier.height(12.dp))
                        OutlinedButton(
                            onClick = { viewModel.leaveQueue() },
                            modifier = Modifier.testTag("leave-queue-button"),
                        ) {
                            Text("Cancel")
                        }
                    }
                }
            }
            is MatchmakingState.Error -> {
                Text(qs.message, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyLarge, textAlign = TextAlign.Center)
                Button(onClick = { viewModel.clearError() }, modifier = Modifier.fillMaxWidth().testTag("matchmaking-error-dismiss")) {
                    Text("Dismiss")
                }
            }
            is MatchmakingState.Matched -> {
                onMatched(qs.snapshot.id)
            }
        }
    }
}

@Composable
private fun ModeChip(value: String, label: String, selected: Boolean, onClick: () -> Unit) {
    val container = if (selected) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surface
    val content = if (selected) MaterialTheme.colorScheme.onPrimaryContainer else MaterialTheme.colorScheme.onSurface
    Box(
        Modifier
            .clickable(onClick = onClick)
            .background(container, RoundedCornerShape(12.dp))
            .padding(horizontal = 20.dp, vertical = 10.dp),
    ) {
        Text(label, color = content, fontWeight = if (selected) FontWeight.Bold else FontWeight.Normal)
    }
}
