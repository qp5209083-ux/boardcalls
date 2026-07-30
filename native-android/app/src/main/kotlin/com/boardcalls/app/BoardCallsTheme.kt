package com.boardcalls.app

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val MidnightColors = darkColorScheme(
    primary = Color(0xFFE38A86),
    onPrimary = Color(0xFF3F080A),
    primaryContainer = Color(0xFF6E2528),
    background = Color(0xFF151112),
    surface = Color(0xFF151112),
    surfaceContainer = Color(0xFF251D1E),
    onSurface = Color(0xFFF7EEEE),
)

private val LightColors = lightColorScheme(
    primary = Color(0xFF9B3537),
    onPrimary = Color.White,
    primaryContainer = Color(0xFFF7D4D1),
    background = Color(0xFFFAF7F6),
    surface = Color(0xFFFAF7F6),
    surfaceContainer = Color(0xFFF1E8E7),
    onSurface = Color(0xFF291F20),
)

@Composable
fun BoardCallsTheme(
    appearance: BoardCallsAppearance = BoardCallsAppearance.Midnight,
    content: @Composable () -> Unit,
) {
    MaterialTheme(
        colorScheme = if (appearance == BoardCallsAppearance.Light) LightColors else MidnightColors,
        content = content,
    )
}

enum class BoardCallsAppearance {
    Light,
    Midnight,
}
