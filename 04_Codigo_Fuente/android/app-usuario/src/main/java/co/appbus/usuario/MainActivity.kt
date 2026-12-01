package co.appbus.usuario

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Map
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.QrCode2
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import co.appbus.usuario.ui.LoginScreen
import co.appbus.usuario.ui.MapScreen
import co.appbus.usuario.ui.ProfileScreen
import co.appbus.usuario.ui.QrScreen
import co.appbus.usuario.ui.RegisterScreen
import co.appbus.usuario.ui.StopScreen
import co.appbus.usuario.ui.WelcomeScreen

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        val container = (application as AppUsuario).container
        setContent {
            AppBusTheme {
                AppNavigation(container)
            }
        }
    }
}

private val LightColors = lightColorScheme(
    primary = Color(0xFF0F766E),
    secondary = Color(0xFF1D4ED8),
    error = Color(0xFFB91C1C),
)
private val DarkColors = darkColorScheme(
    primary = Color(0xFF5EEAD4),
    secondary = Color(0xFF93C5FD),
    error = Color(0xFFFCA5A5),
)

@Composable
fun AppBusTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = if (isSystemInDarkTheme()) DarkColors else LightColors, content = content)
}

/** ViewModel creado con las dependencias de la app. */
@Composable
inline fun <reified VM : ViewModel> appViewModel(
    key: String? = null,
    crossinline create: (AppContainer) -> VM,
): VM {
    val container = (LocalContext.current.applicationContext as AppUsuario).container
    return viewModel(key = key, factory = viewModelFactory { initializer { create(container) } })
}

object Routes {
    const val WELCOME = "bienvenida"
    const val REGISTER = "registro"
    const val LOGIN = "login"
    const val MAIN = "principal"
    const val STOP = "parada/{stopId}"
    fun stop(id: String) = "parada/$id"
}

@Composable
private fun AppNavigation(container: AppContainer) {
    val nav = rememberNavController()
    val snackbar = remember { SnackbarHostState() }
    var start by remember { mutableStateOf<String?>(null) }
    val sessionExpiredText = stringResource(R.string.session_expired)

    LaunchedEffect(Unit) {
        start = if (container.client.hasSession()) Routes.MAIN else Routes.WELCOME
    }
    LaunchedEffect(Unit) {
        container.client.sessionExpired.collect {
            nav.navigateClearing(Routes.LOGIN)
            snackbar.showSnackbar(sessionExpiredText)
        }
    }

    val startDestination = start ?: return
    Scaffold(snackbarHost = { SnackbarHost(snackbar) }) { padding ->
        NavHost(nav, startDestination = startDestination, modifier = Modifier.padding(padding)) {
            composable(Routes.WELCOME) {
                WelcomeScreen(
                    onRegister = { nav.navigate(Routes.REGISTER) },
                    onLogin = { nav.navigate(Routes.LOGIN) },
                )
            }
            composable(Routes.REGISTER) {
                RegisterScreen(
                    onDone = { nav.navigateClearing(Routes.MAIN) },
                    onGoToLogin = { nav.navigate(Routes.LOGIN) },
                )
            }
            composable(Routes.LOGIN) {
                LoginScreen(
                    onDone = { nav.navigateClearing(Routes.MAIN) },
                    onGoToRegister = { nav.navigate(Routes.REGISTER) },
                )
            }
            composable(Routes.MAIN) {
                MainTabs(
                    onOpenStop = { nav.navigate(Routes.stop(it)) },
                    onSignedOut = { nav.navigateClearing(Routes.WELCOME) },
                    snackbar = snackbar,
                )
            }
            composable(Routes.STOP) { entry ->
                val stopId = entry.arguments?.getString("stopId").orEmpty()
                StopScreen(stopId = stopId, onBack = { nav.popBackStack() })
            }
        }
    }
}

private fun NavHostController.navigateClearing(route: String) {
    navigate(route) {
        popUpTo(graph.id) { inclusive = true }
        launchSingleTop = true
    }
}

private enum class Tab { MAP, QR, PROFILE }

@Composable
private fun MainTabs(onOpenStop: (String) -> Unit, onSignedOut: () -> Unit, snackbar: SnackbarHostState) {
    var tab by rememberSaveable { mutableStateOf(Tab.MAP) }
    Scaffold(
        bottomBar = {
            NavigationBar {
                NavigationBarItem(
                    selected = tab == Tab.MAP,
                    onClick = { tab = Tab.MAP },
                    icon = { Icon(Icons.Filled.Map, contentDescription = null) },
                    label = { Text(stringResource(R.string.tab_map)) },
                )
                NavigationBarItem(
                    selected = tab == Tab.QR,
                    onClick = { tab = Tab.QR },
                    icon = { Icon(Icons.Filled.QrCode2, contentDescription = null) },
                    label = { Text(stringResource(R.string.tab_qr)) },
                )
                NavigationBarItem(
                    selected = tab == Tab.PROFILE,
                    onClick = { tab = Tab.PROFILE },
                    icon = { Icon(Icons.Filled.Person, contentDescription = null) },
                    label = { Text(stringResource(R.string.tab_profile)) },
                )
            }
        },
    ) { padding ->
        val modifier = Modifier.padding(padding)
        when (tab) {
            Tab.MAP -> MapScreen(onOpenStop = onOpenStop, modifier = modifier)
            Tab.QR -> QrScreen(modifier = modifier)
            Tab.PROFILE -> ProfileScreen(onSignedOut = onSignedOut, snackbar = snackbar, modifier = modifier)
        }
    }
}
