package com.boardcalls.app

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import com.boardcalls.core.models.ConnectivityState
import com.boardcalls.feature.authentication.LoginScreen
import com.boardcalls.feature.authentication.AuthenticationViewModel
import com.boardcalls.feature.game.GameScreen
import com.boardcalls.feature.matchmaking.MatchmakingScreen
import com.boardcalls.feature.matchmaking.MatchmakingViewModel
import com.boardcalls.feature.profile.ProfileScreen
import com.boardcalls.feature.settings.SettingsScreen
import kotlinx.coroutines.delay

private object Routes {
    const val Startup = "startup"
    const val Login = "login"
    const val Home = "home"
    const val Matchmaking = "matchmaking"
    const val Game = "game"
    const val Profile = "profile"
    const val Settings = "settings"

    val all = setOf(Startup, Login, Home, Matchmaking, Game, Profile, Settings)
}

@Composable
fun BoardCallsApp(container: AppContainer, initialRoute: String? = null) {
    val navController = rememberNavController()
    val viewModelFactory = AppViewModelFactory(container)
    val route = initialRoute?.takeIf(Routes.all::contains) ?: Routes.Startup
    val connectivity by container.connectivityObserver.state.collectAsStateWithLifecycle(ConnectivityState.Unavailable)
    Scaffold { padding ->
        Box(Modifier.fillMaxSize().padding(padding)) {
            NavHost(navController = navController, startDestination = route) {
                composable(Routes.Startup) {
                    StartupScreen(hold = initialRoute == Routes.Startup) { navController.replaceWith(Routes.Login) }
                }
                composable(Routes.Login) {
                    val authentication: AuthenticationViewModel = viewModel(factory = viewModelFactory)
                    val session by authentication.session.collectAsStateWithLifecycle()
                    LoginScreen(
                        hasStoredSession = session.authenticated,
                        onOpenFoundation = { navController.replaceWith(Routes.Home) },
                    )
                }
                composable(Routes.Home) { HomeScreen(navController) }
                composable(Routes.Matchmaking) {
                    val matchmaking: MatchmakingViewModel = viewModel(factory = viewModelFactory)
                    val readiness by matchmaking.readiness.collectAsStateWithLifecycle()
                    MatchmakingScreen(
                        message = readiness.message,
                        onPreviewGame = { navController.navigate(Routes.Game) },
                    )
                }
                composable(Routes.Game) { GameScreen() }
                composable(Routes.Profile) { ProfileScreen() }
                composable(Routes.Settings) { SettingsScreen(container.configuration.environmentName) }
            }
            if (connectivity == ConnectivityState.Unavailable) {
                Text(
                    "Offline",
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(12.dp)
                        .background(MaterialTheme.colorScheme.errorContainer, RoundedCornerShape(50))
                        .padding(horizontal = 12.dp, vertical = 6.dp),
                    color = MaterialTheme.colorScheme.onErrorContainer,
                    style = MaterialTheme.typography.labelMedium,
                )
            }
        }
    }
}

private fun NavHostController.replaceWith(route: String) {
    navigate(route) { popUpTo(graph.startDestinationId) { inclusive = true } }
}

@Composable
private fun StartupScreen(hold: Boolean, onReady: () -> Unit) {
    if (!hold) LaunchedEffect(Unit) { delay(STARTUP_DELAY_MILLIS); onReady() }
    Box(Modifier.fillMaxSize().testTag("startup-screen"), contentAlignment = Alignment.Center) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text(
                "BC",
                style = MaterialTheme.typography.displayLarge,
                color = MaterialTheme.colorScheme.primary,
                fontWeight = FontWeight.Black,
            )
            Text("BoardCalls", style = MaterialTheme.typography.headlineLarge, fontWeight = FontWeight.Black)
            Text("Native foundation", color = MaterialTheme.colorScheme.primary)
        }
    }
}

@Composable
private fun HomeScreen(navController: NavHostController) {
    Column(
        Modifier.fillMaxSize().padding(24.dp).testTag("home-screen"),
        verticalArrangement = Arrangement.spacedBy(18.dp),
    ) {
        Text("BoardCalls", style = MaterialTheme.typography.displaySmall, fontWeight = FontWeight.Black)
        Text("Native command center", color = MaterialTheme.colorScheme.primary)
        Card(
            shape = RoundedCornerShape(28.dp),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer),
        ) {
            Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("Ready for the next move", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Black)
                Text("Architecture, secure storage, connectivity, HTTP, and WebSocket foundations are active.")
                Button(onClick = { navController.navigate(Routes.Matchmaking) }) { Text("Open matchmaking") }
            }
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            HomeCard("Profile", Modifier.weight(1f)) { navController.navigate(Routes.Profile) }
            HomeCard("Settings", Modifier.weight(1f)) { navController.navigate(Routes.Settings) }
        }
    }
}

@Composable
private fun HomeCard(label: String, modifier: Modifier, onClick: () -> Unit) {
    Card(onClick = onClick, modifier = modifier, shape = RoundedCornerShape(22.dp)) {
        Text(label, modifier = Modifier.padding(vertical = 28.dp, horizontal = 16.dp), fontWeight = FontWeight.Bold)
    }
}

private const val STARTUP_DELAY_MILLIS = 700L
