package com.boardcalls.feature.game

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

@Composable
fun GameScreen(modifier: Modifier = Modifier) {
    Column(
        modifier = modifier.fillMaxSize().padding(18.dp).testTag("game-screen"),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        PlayerRow("Opponent", "05:00")
        NativeBoard(Modifier.fillMaxWidth().aspectRatio(1f))
        PlayerRow("You", "05:00")
        Card(
            shape = RoundedCornerShape(22.dp),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainer),
        ) {
            Text(
                "Native board rendering only. No fake match, engine, or protocol messages are active.",
                modifier = Modifier.padding(16.dp),
            )
        }
    }
}

@Composable
private fun PlayerRow(name: String, clock: String) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        Text(name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        Text(clock, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Black)
    }
}

@Composable
private fun NativeBoard(modifier: Modifier = Modifier) {
    val light = Color(0xFFDDE9D3)
    val dark = Color(0xFF416A52)
    Box(modifier.background(dark)) {
        Canvas(Modifier.fillMaxSize()) {
            val square = size.width / BOARD_SIZE
            for (row in 0 until BOARD_SIZE) {
                for (column in 0 until BOARD_SIZE) {
                    drawRect(
                        color = if ((row + column) % 2 == 0) light else dark,
                        topLeft = Offset(column * square, row * square),
                        size = androidx.compose.ui.geometry.Size(square, square),
                    )
                }
            }
        }
        Text("NATIVE", modifier = Modifier.align(Alignment.Center), color = Color.White, fontWeight = FontWeight.Black)
    }
}

private const val BOARD_SIZE = 8
