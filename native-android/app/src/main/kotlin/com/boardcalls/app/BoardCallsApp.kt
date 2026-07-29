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
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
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
import com.boardcalls.core.models.AuthenticationState
import com.boardcalls.core.models.ConnectivityState
import com.boardcalls.feature.authentication.AuthenticationViewModel
import com.boardcalls.feature.authentication.LoginScreen
import com.boardcalls.feature.authentication.OnboardingScreen
import com.boardcalls.feature.game.GameScreen
import com.boardcalls.feature.game.GameViewModel
import com.boardcalls.feature.matchmaking.MatchmakingScreen
import com.boardcalls.feature.matchmaking.MatchmakingViewModel
import com.boardcalls.feature.profile.ProfileScreen
import com.boardcalls.feature.settings.SettingsScreen

private object Routes {
    const val Startup = "startup"
    const val Login = "login"
    const val Onboarding = "onboarding"
    const val Home = "home"
    const val Matchmaking = "matchmaking"
    const val Game = "game"
    const val Profile = "profile"
    const val Settings = "settings"

    val all = setOf(Startup, Login, Onboarding, Home, Matchmaking, Game, Profile, Settings)
}

@Composable
fun BoardCallsApp(container: AppContainer, initialRoute: String? = null) {
    val navController = rememberNavController()
    val auth: AuthenticationViewModel = viewModel(factory = AppViewModelFactory(container))
    val authState by auth.authState.collectAsStateWithLifecycle()
    val connectivity by container.connectivityObserver.state.collectAsStateWithLifecycle(ConnectivityState.Unavailable)
    val route = initialRoute?.takeIf(Routes.all::contains) ?: Routes.Startup

    LaunchedEffect(Unit) {
        auth.initialize()
    }

    LaunchedEffect(authState) {
        when (authState) {
            is AuthenticationState.Unauthenticated -> {
                container.webSocketClient.disconnect()
                navController.navigate(Routes.Login) {
                    popUpTo(0) { inclusive = true }
                }
            }
            is AuthenticationState.Authenticated -> {
                container.webSocketClient.connect("/api/social-realtime")
                navController.navigate(Routes.Home) {
                    popUpTo(0) { inclusive = true }
                }
            }
            is AuthenticationState.NeedsOnboarding -> {
                navController.navigate(Routes.Onboarding) {
                    popUpTo(0) { inclusive = true }
                }
            }
            else -> {}
        }
    }

    Scaffold { padding ->
        Box(Modifier.fillMaxSize().padding(padding)) {
            NavHost(navController = navController, startDestination = route) {
                composable(Routes.Startup) {
                    StartupScreen(authState)
                }
                composable(Routes.Login) {
                    LoginScreen(
                        authState = authState,
                        googleClientId = auth.googleClientId(),
                        onGoogleIdToken = { auth.onGoogleIdToken(it) },
                    )
                }
                composable(Routes.Onboarding) {
                    val user = (authState as? AuthenticationState.NeedsOnboarding)?.user
                    OnboardingScreen(
                        initialGender = user?.gender,
                        onComplete = { username, gender ->
                            auth.updateUsername(username)
                            auth.updateGender(gender)
                        },
                    )
                }
                composable(Routes.Home) {
                    HomeScreen(navController, auth)
                }
                composable(Routes.Matchmaking) {
                    val matchmaking: MatchmakingViewModel = viewModel(factory = AppViewModelFactory(container))
                    MatchmakingScreen(
                        viewModel = matchmaking,
                        onMatched = { matchId -> navController.navigate("${Routes.Game}/$matchId") },
                    )
                }
                composable("${Routes.Game}/{matchId}") { backStackEntry ->
                    val matchId = backStackEntry.arguments?.getString("matchId") ?: return@composable
                    val game: GameViewModel = viewModel(factory = AppViewModelFactory(container))
                    LaunchedEffect(matchId) { game.connect(matchId) }
                    GameScreen(
                        viewModel = game,
                        onLeave = {
                            game.dismissResult()
                            navController.popBackStack(Routes.Home, false)
                        },
                    )
                }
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

@Composable
private fun StartupScreen(authState: AuthenticationState) {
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
            when (authState) {
                is AuthenticationState.Initializing -> CircularProgressIndicator(
                    modifier = Modifier.padding(top = 16.dp),
                    color = MaterialTheme.colorScheme.primary,
                )
                is AuthenticationState.Authenticating -> {
                    CircularProgressIndicator(modifier = Modifier.padding(top = 16.dp))
                    Text("Signing in...", color = MaterialTheme.colorScheme.primary)
                }
                is AuthenticationState.Error -> Text(
                    authState.message,
                    color = MaterialTheme.colorScheme.error,
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.padding(top = 16.dp),
                )
                else -> {}
            }
        }
    }
}

@Composable
private fun HomeScreen(navController: NavHostController, auth: AuthenticationViewModel) {
    val authState by auth.authState.collectAsStateWithLifecycle()
    val user = (authState as? AuthenticationState.Authenticated)?.user

    Column(
        Modifier.fillMaxSize().padding(24.dp).testTag("home-screen"),
        verticalArrangement = Arrangement.spacedBy(18.dp),
    ) {
        Text("BoardCalls", style = MaterialTheme.typography.displaySmall, fontWeight = FontWeight.Black)
        user?.let {
            Text("Welcome, ${it.username ?: "Player"}", color = MaterialTheme.colorScheme.primary)
        }
        Card(
            shape = RoundedCornerShape(28.dp),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer),
        ) {
            Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("Ready to play", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Black)
                Text("Authentication, secure storage, and networking are active.")
                Button(onClick = { navController.navigate(Routes.Matchmaking) }) { Text("Open matchmaking") }
            }
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            HomeCard("Profile", Modifier.weight(1f)) { navController.navigate(Routes.Profile) }
            HomeCard("Settings", Modifier.weight(1f)) { navController.navigate(Routes.Settings) }
        }
        Button(
            onClick = { auth.signOut() },
            modifier = Modifier.fillMaxWidth(),
            colors = ButtonDefaults.buttonColors(
                containerColor = MaterialTheme.colorScheme.errorContainer,
                contentColor = MaterialTheme.colorScheme.onErrorContainer,
            ),
        ) {
            Text("Sign out")
        }
    }
}

@Composable
private fun HomeCard(label: String, modifier: Modifier, onClick: () -> Unit) {
    Card(onClick = onClick, modifier = modifier, shape = RoundedCornerShape(22.dp)) {
        Text(label, modifier = Modifier.padding(vertical = 28.dp, horizontal = 16.dp), fontWeight = FontWeight.Bold)
    }
}
