package co.appbus.bus.ui

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.location.LocationManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.RadioButton
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.appbus.bus.R
import co.appbus.bus.ServiceTrackingController
import co.appbus.bus.appViewModel
import co.appbus.bus.service.TripTrackingService

/** Paso del permiso que se está explicando antes de pedirlo. */
private enum class PermissionStep { NONE, LOCATION, NOTIFICATIONS, LOCATION_DENIED, LOCATION_OFF }

@Composable
fun TripScreen(
    onScan: () -> Unit,
    onNeedsConsent: () -> Unit,
    onSignedOut: () -> Unit,
    snackbar: SnackbarHostState,
) {
    val vm = appViewModel { c, ctx -> TripViewModel(c, ServiceTrackingController(ctx)) }
    val state by vm.state.collectAsStateWithLifecycle()
    val tracking by TripTrackingService.status.collectAsStateWithLifecycle()
    val context = LocalContext.current
    var step by rememberSaveable { mutableStateOf(PermissionStep.NONE) }
    var confirmEnd by rememberSaveable { mutableStateOf(false) }

    LaunchedEffect(state.needsConsent) { if (state.needsConsent) onNeedsConsent() }
    LaunchedEffect(state.signedOut) { if (state.signedOut) onSignedOut() }
    // Si hay un viaje abierto y el servicio no corre (la app se cerró o el teléfono se reinició), se reanuda.
    LaunchedEffect(state.trip?.tripId) {
        if (state.trip != null && hasLocationPermission(context)) vm.resumeTrackingIfNeeded(tracking.running)
    }
    val closedText = stringResource(R.string.trip_closed_remotely)
    LaunchedEffect(tracking.tripClosedRemotely) {
        if (tracking.tripClosedRemotely) {
            snackbar.showSnackbar(closedText)
            vm.load()
        }
    }

    // Orden: 1) ubicación precisa (con explicación), 2) notificaciones (Android 13+), 3) iniciar el viaje.
    val notificationsLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        // Aunque se niegue, el servicio funciona; solo no se verá la notificación en la bandeja.
        step = PermissionStep.NONE
        vm.startTrip()
    }
    val locationLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { result ->
        if (result.values.any { it }) {
            step = nextStepAfterLocation(context)
            if (step == PermissionStep.NONE) vm.startTrip()
        } else {
            step = PermissionStep.LOCATION_DENIED
        }
    }
    fun beginStart() {
        step = when {
            !isLocationEnabled(context) -> PermissionStep.LOCATION_OFF
            !hasLocationPermission(context) -> PermissionStep.LOCATION
            else -> nextStepAfterLocation(context)
        }
        if (step == PermissionStep.NONE) vm.startTrip()
    }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(stringResource(R.string.trip_title), style = MaterialTheme.typography.headlineSmall,
            modifier = Modifier.semantics { heading() })
        ErrorBanner(state.error)
        if (state.offline) {
            TextButton(onClick = vm::load) { Text(stringResource(R.string.retry)) }
        }
        if (state.loading) {
            CircularProgressIndicator(Modifier.align(Alignment.CenterHorizontally))
            return@Column
        }

        val trip = state.trip
        if (trip != null) {
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(stringResource(R.string.trip_in_progress), style = MaterialTheme.typography.titleMedium,
                        modifier = Modifier.semantics { heading() })
                    Text(stringResource(R.string.trip_bus_route, trip.busCode, trip.routeCode.orEmpty()),
                        style = MaterialTheme.typography.headlineSmall)
                    Text(
                        stringResource(
                            when {
                                !tracking.running -> R.string.tracking_stopped
                                tracking.offline -> R.string.tracking_offline
                                else -> R.string.tracking_running
                            },
                        ),
                        style = MaterialTheme.typography.bodyMedium,
                        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                    )
                    // Tramo actual según el GPS: de la parada anterior a la siguiente.
                    val leg = tracking.lastPosition?.let { p -> state.route?.legAt(p) }
                    leg?.next?.let { next ->
                        Text(
                            stringResource(R.string.trip_next_stop, next.name),
                            style = MaterialTheme.typography.titleMedium,
                            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                        )
                    }
                    if (leg?.previous != null && leg.next != null) {
                        Text(
                            stringResource(R.string.trip_leg, leg.previous!!.name, leg.next!!.name),
                            style = MaterialTheme.typography.bodySmall,
                        )
                    }
                    if (tracking.pendingPositions > 0) {
                        Text(
                            pluralStringResource(R.plurals.pending_positions, tracking.pendingPositions, tracking.pendingPositions),
                            style = MaterialTheme.typography.bodySmall,
                        )
                    }
                }
            }
            Button(
                onClick = onScan,
                enabled = state.keysReady,
                modifier = Modifier.fillMaxWidth().height(64.dp),
            ) {
                Icon(Icons.Filled.QrCodeScanner, contentDescription = null)
                Text(stringResource(R.string.scan_action), Modifier.padding(start = 12.dp),
                    style = MaterialTheme.typography.titleMedium)
            }
            if (!state.keysReady) {
                Text(stringResource(R.string.keys_missing), style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.error)
            }
            BoardingSyncInfo(state, onSync = vm::syncNow)
            HorizontalDivider()
            OutlinedButton(
                onClick = { confirmEnd = true },
                enabled = !state.busy,
                colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.error),
                modifier = Modifier.fillMaxWidth(),
            ) { Text(stringResource(R.string.trip_end)) }
        } else {
            Text(stringResource(R.string.trip_choose_bus), style = MaterialTheme.typography.titleMedium,
                modifier = Modifier.semantics { heading() })
            if (state.buses.isEmpty()) Text(stringResource(R.string.trip_no_buses), style = MaterialTheme.typography.bodyMedium)
            Column(Modifier.selectableGroup()) {
                state.buses.forEach { bus ->
                    ChoiceRow(
                        label = listOfNotNull(bus.code, bus.plate).joinToString(" · "),
                        selected = state.selectedBusId == bus.id,
                        onSelect = { vm.selectBus(bus.id) },
                    )
                }
            }
            Text(stringResource(R.string.trip_choose_route), style = MaterialTheme.typography.titleMedium,
                modifier = Modifier.semantics { heading() })
            if (state.routes.isEmpty()) Text(stringResource(R.string.trip_no_routes), style = MaterialTheme.typography.bodyMedium)
            Column(Modifier.selectableGroup()) {
                state.routes.forEach { route ->
                    ChoiceRow(
                        label = "${route.code} · ${route.name}",
                        selected = state.selectedRouteId == route.id,
                        onSelect = { vm.selectRoute(route.id) },
                    )
                }
            }
            Text(stringResource(R.string.trip_location_notice), style = MaterialTheme.typography.bodySmall)
            Button(
                onClick = ::beginStart,
                enabled = state.canStart && !state.offline,
                modifier = Modifier.fillMaxWidth().height(56.dp),
            ) { Text(stringResource(R.string.trip_start)) }
            if (state.pendingBoardings > 0) BoardingSyncInfo(state, onSync = vm::syncNow)
            HorizontalDivider()
            TextButton(onClick = vm::logout, enabled = !state.busy) { Text(stringResource(R.string.logout)) }
        }
        if (state.busy) CircularProgressIndicator(Modifier.align(Alignment.CenterHorizontally))
    }

    when (step) {
        PermissionStep.LOCATION -> ExplainDialog(
            title = stringResource(R.string.perm_location_title),
            body = stringResource(R.string.perm_location_body),
            onContinue = {
                locationLauncher.launch(
                    arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION),
                )
            },
            onCancel = { step = PermissionStep.NONE },
        )
        PermissionStep.NOTIFICATIONS -> ExplainDialog(
            title = stringResource(R.string.perm_notifications_title),
            body = stringResource(R.string.perm_notifications_body),
            onContinue = {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    notificationsLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                }
            },
            onCancel = {
                step = PermissionStep.NONE
                vm.startTrip()
            },
        )
        PermissionStep.LOCATION_DENIED -> InfoDialog(stringResource(R.string.perm_location_denied)) { step = PermissionStep.NONE }
        PermissionStep.LOCATION_OFF -> InfoDialog(stringResource(R.string.location_off)) { step = PermissionStep.NONE }
        PermissionStep.NONE -> Unit
    }

    if (confirmEnd) {
        AlertDialog(
            onDismissRequest = { confirmEnd = false },
            title = { Text(stringResource(R.string.trip_end_title)) },
            text = { Text(stringResource(R.string.trip_end_body)) },
            confirmButton = {
                TextButton(onClick = {
                    confirmEnd = false
                    vm.endTrip()
                }) { Text(stringResource(R.string.trip_end), color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { confirmEnd = false }) { Text(stringResource(R.string.cancel)) } },
        )
    }
}

@Composable
private fun BoardingSyncInfo(state: TripState, onSync: () -> Unit) {
    Column(Modifier.semantics { liveRegion = LiveRegionMode.Polite }) {
        Text(
            if (state.pendingBoardings == 0) stringResource(R.string.boardings_synced)
            else pluralStringResource(R.plurals.boardings_pending, state.pendingBoardings, state.pendingBoardings),
            style = MaterialTheme.typography.bodyMedium,
        )
        state.lastSync?.takeIf { it.accepted + it.rejected + it.duplicates > 0 }?.let {
            Text(stringResource(R.string.boardings_last_sync, it.accepted, it.rejected), style = MaterialTheme.typography.bodySmall)
        }
        if (state.pendingBoardings > 0) TextButton(onClick = onSync) { Text(stringResource(R.string.boardings_sync_now)) }
    }
}

@Composable
private fun ChoiceRow(label: String, selected: Boolean, onSelect: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .height(48.dp)
            .selectable(selected = selected, onClick = onSelect, role = Role.RadioButton),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        RadioButton(selected = selected, onClick = null)
        Text(label, Modifier.padding(start = 12.dp), style = MaterialTheme.typography.bodyLarge)
    }
}

@Composable
private fun ExplainDialog(title: String, body: String, onContinue: () -> Unit, onCancel: () -> Unit) {
    AlertDialog(
        onDismissRequest = onCancel,
        title = { Text(title) },
        text = { Text(body) },
        confirmButton = { TextButton(onClick = onContinue) { Text(stringResource(R.string.perm_continue)) } },
        dismissButton = { TextButton(onClick = onCancel) { Text(stringResource(R.string.cancel)) } },
    )
}

@Composable
private fun InfoDialog(text: String, onDismiss: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        text = { Text(text) },
        confirmButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.accept)) } },
    )
}

private fun hasLocationPermission(context: Context) =
    ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
        ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

private fun nextStepAfterLocation(context: Context): PermissionStep =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
        ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
    ) {
        PermissionStep.NOTIFICATIONS
    } else {
        PermissionStep.NONE
    }

private fun isLocationEnabled(context: Context): Boolean {
    val manager = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
    return androidx.core.location.LocationManagerCompat.isLocationEnabled(manager)
}
