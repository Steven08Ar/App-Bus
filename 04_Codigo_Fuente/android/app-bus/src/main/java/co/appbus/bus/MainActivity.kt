package co.appbus.bus

import android.content.Context
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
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
import co.appbus.bus.service.TripTrackingService
import co.appbus.bus.ui.ConsentScreen
import co.appbus.bus.ui.LoginScreen
import co.appbus.bus.ui.ScanScreen
import co.appbus.bus.ui.TrackingController
import co.appbus.bus.ui.TripScreen

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        setContent {
            ConductorTheme {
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
fun ConductorTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = if (isSystemInDarkTheme()) DarkColors else LightColors, content = content)
}

/** Servicio de ubicación real, iniciado desde la app en primer plano. */
class ServiceTrackingController(private val context: Context) : TrackingController {
    override fun start() = TripTrackingService.start(context)
    override fun stop() = TripTrackingService.stop(context)
}

/** ViewModel creado con las dependencias de la app. */
@Composable
inline fun <reified VM : ViewModel> appViewModel(
    key: String? = null,
    crossinline create: (ConductorContainer, Context) -> VM,
): VM {
    val context = LocalContext.current.applicationContext
    return viewModel(key = key, factory = viewModelFactory { initializer { create(context.container, context) } })
}

object Routes {
    const val LOGIN = "login"
    const val CONSENT = "consentimiento"
    const val TRIP = "viaje"
    const val SCAN = "escaner"
}

@Composable
private fun AppNavigation(container: ConductorContainer) {
    val nav = rememberNavController()
    val snackbar = remember { SnackbarHostState() }
    var start by remember { mutableStateOf<String?>(null) }
    val sessionExpiredText = stringResource(R.string.session_expired)
    val context = LocalContext.current

    LaunchedEffect(Unit) {
        start = if (container.client.hasSession()) Routes.TRIP else Routes.LOGIN
    }
    LaunchedEffect(Unit) {
        container.client.sessionExpired.collect {
            TripTrackingService.stop(context)
            nav.navigateClearing(Routes.LOGIN)
            snackbar.showSnackbar(sessionExpiredText)
        }
    }

    val startDestination = start ?: return
    Scaffold(snackbarHost = { SnackbarHost(snackbar) }) { padding ->
        NavHost(nav, startDestination = startDestination, modifier = Modifier.padding(padding)) {
            composable(Routes.LOGIN) {
                LoginScreen(onDone = { nav.navigateClearing(Routes.TRIP) })
            }
            composable(Routes.CONSENT) {
                ConsentScreen(
                    onAccepted = { nav.navigateClearing(Routes.TRIP) },
                    onSignedOut = { nav.navigateClearing(Routes.LOGIN) },
                )
            }
            composable(Routes.TRIP) {
                TripScreen(
                    onScan = { nav.navigate(Routes.SCAN) },
                    onNeedsConsent = { nav.navigateClearing(Routes.CONSENT) },
                    onSignedOut = { nav.navigateClearing(Routes.LOGIN) },
                    snackbar = snackbar,
                )
            }
            composable(Routes.SCAN) {
                ScanScreen(onBack = { nav.popBackStack() })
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
