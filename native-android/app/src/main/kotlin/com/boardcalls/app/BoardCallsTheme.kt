package com.boardcalls.app

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val DarkColors = darkColorScheme(
    primary = Color(0xFF75E6A7),
    onPrimary = Color(0xFF00391F),
    primaryContainer = Color(0xFF155D38),
    background = Color(0xFF07110D),
    surface = Color(0xFF07110D),
    surfaceContainer = Color(0xFF11221A),
    onSurface = Color(0xFFE2F1E8),
)

private val LightColors = lightColorScheme(
    primary = Color(0xFF146C3D),
    onPrimary = Color.White,
    primaryContainer = Color(0xFFA7F2C2),
    background = Color(0xFFF4FBF6),
    surface = Color(0xFFF4FBF6),
    surfaceContainer = Color(0xFFE4F0E8),
    onSurface = Color(0xFF142019),
)

@Composable
fun BoardCallsTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = if (isSystemInDarkTheme()) DarkColors else LightColors,
        content = content,
    )
}
