package com.narragol.ai.ui

import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.narragol.ai.ui.screens.HomeScreen
import com.narragol.ai.ui.screens.LiveMatchScreen
import com.narragol.ai.ui.screens.SettingsScreen
import com.narragol.ai.ui.theme.StadiumColors

private data class NavTab(
    val route: String,
    val label: String,
    val icon: ImageVector
)

private val navTabs = listOf(
    NavTab("home", "Inicio", Icons.Rounded.Home),
    NavTab("live", "Partida", Icons.Rounded.PlayArrow),
    NavTab("settings", "Configuracoes", Icons.Rounded.Settings)
)

@Composable
fun NarraGolApp(viewModel: MainViewModel = viewModel()) {
    val navController = rememberNavController()
    val backStack by navController.currentBackStackEntryAsState()
    val currentRoute = backStack?.destination?.route ?: "home"

    val settings by viewModel.settings.collectAsStateWithLifecycle()
    val teams by viewModel.teams.collectAsStateWithLifecycle()
    val matchState by viewModel.matchState.collectAsStateWithLifecycle()
    val voiceState by viewModel.voiceState.collectAsStateWithLifecycle()
    val captureState by viewModel.captureState.collectAsStateWithLifecycle()
    val captureCapabilities by viewModel.captureCapabilities.collectAsStateWithLifecycle()

    Scaffold(
        containerColor = StadiumColors.Background,
        bottomBar = {
            NavigationBar(containerColor = StadiumColors.Surface) {
                navTabs.forEach { tab ->
                    val selected = currentRoute == tab.route
                    NavigationBarItem(
                        selected = selected,
                        onClick = {
                            if (!selected) {
                                navController.navigate(tab.route) {
                                    popUpTo("home") { saveState = true }
                                    launchSingleTop = true
                                    restoreState = true
                                }
                            }
                        },
                        icon = { Icon(tab.icon, contentDescription = tab.label) },
                        label = { Text(tab.label) },
                        colors = NavigationBarItemDefaults.colors(
                            selectedIconColor = StadiumColors.Emerald,
                            selectedTextColor = StadiumColors.Emerald,
                            indicatorColor = StadiumColors.Emerald.copy(alpha = 0.14f),
                            unselectedIconColor = StadiumColors.TextMuted,
                            unselectedTextColor = StadiumColors.TextMuted
                        )
                    )
                }
            }
        }
    ) { innerPadding ->
        NavHost(
            navController = navController,
            startDestination = "home",
            modifier = Modifier.padding(innerPadding)
        ) {
            composable("home") {
                HomeScreen(
                    settings = settings,
                    voiceState = voiceState,
                    captureState = captureState,
                    captureCapabilities = captureCapabilities,
                    isOcrReady = viewModel.isOcrAnalyzerReady,
                    onOpenLiveMatch = {
                        navController.navigate("live") {
                            popUpTo("home") { saveState = true }
                            launchSingleTop = true
                            restoreState = true
                        }
                    },
                    onOpenSettings = {
                        navController.navigate("settings") {
                            popUpTo("home") { saveState = true }
                            launchSingleTop = true
                            restoreState = true
                        }
                    }
                )
            }
            composable("live") {
                LiveMatchScreen(
                    teams = teams,
                    matchState = matchState,
                    voiceState = voiceState,
                    onStartDemo = viewModel::startDemoMatch,
                    onPauseOrResume = viewModel::pauseOrResumeDemoMatch,
                    onReset = viewModel::resetDemoMatch,
                    onToggleMute = viewModel::toggleMute,
                    onTriggerEvent = viewModel::triggerManualDemoEvent
                )
            }
            composable("settings") {
                SettingsScreen(
                    teams = teams,
                    settings = settings,
                    voiceState = voiceState,
                    onUpdateSettings = viewModel::updateSettings,
                    onUpdateTeamNames = viewModel::updateTeamNames,
                    onTestVoice = viewModel::testNarrationVoice
                )
            }
        }
    }
}
