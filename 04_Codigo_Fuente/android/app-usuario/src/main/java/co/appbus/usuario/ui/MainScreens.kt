package co.appbus.usuario.ui

import android.graphics.Bitmap
import android.view.WindowManager
import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.ui.platform.LocalContext
import androidx.compose.runtime.setValue
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.material3.FilterChip
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.appbus.core.map.BusMap
import co.appbus.usuario.domain.NextStops
import co.appbus.core.map.systemAnimationsEnabled
import co.appbus.core.map.MapRouteStop
import co.appbus.core.map.MapBus
import co.appbus.core.map.MapRoute
import co.appbus.core.map.MapStop
import co.appbus.usuario.BuildConfig
import co.appbus.usuario.R
import co.appbus.usuario.appViewModel
import co.appbus.usuario.domain.LiveBuses
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel

// ===================================================================== mapa

@Composable
fun MapScreen(onOpenStop: (String) -> Unit, modifier: Modifier = Modifier) {
    val vm = appViewModel { MapViewModel(it.api, it.socket) }
    val state by vm.state.collectAsStateWithLifecycle()
    val dark = isSystemInDarkTheme()
    val context = LocalContext.current
    val animate = remember { systemAnimationsEnabled(context) }
    val stops = remember(state.routes) {
        state.routes.flatMap { r -> r.stops.map { MapStop(it.stopId, it.name, it.location) } }.distinctBy { it.id }
    }
    val mapRoutes = remember(state.routes) {
        state.routes.map { r ->
            MapRoute(
                id = r.id,
                colorHex = r.colorHex,
                coordinates = r.geometry.coordinates.map { co.appbus.core.api.LatLng(it[1], it[0]) },
                stops = r.stops.sortedBy { it.sequence }.map { MapRouteStop(it.stopId, it.progress) },
            )
        }
    }
    val nextStops = remember(state.routes) { NextStops(state.routes) }
    val buses = state.buses.values.map {
        MapBus(
            id = it.tripId,
            label = it.busCode,
            position = it.position,
            stale = LiveBuses.isStale(it, state.nowMs, BuildConfig.TELEMETRY_STALE_SECONDS),
            routeId = it.routeId,
            progressHint = it.progressHint,
            headingDeg = it.headingDeg,
            atMs = it.lastPositionAtMs,
            previousStopId = it.previousStopId,
            nextStopId = it.nextStopId,
        )
    }

    // Ruta seleccionada: por defecto, la primera con un bus en vivo (o la primera de la lista).
    var chosenRoute by rememberSaveable { mutableStateOf<String?>(null) }
    val selectedRouteId = chosenRoute?.takeIf { id -> state.routes.any { it.id == id } }
        ?: buses.firstOrNull { !it.stale }?.routeId
        ?: state.routes.firstOrNull()?.id
    var followBusId by rememberSaveable { mutableStateOf<String?>(null) }
    val trackedBus = buses.firstOrNull { it.id == followBusId && !it.stale }
        ?: buses.firstOrNull { !it.stale && it.routeId == selectedRouteId }

    Column(modifier.fillMaxSize()) {
        ErrorBanner(state.error)
        if (state.error != null) {
            TextButton(onClick = vm::load, modifier = Modifier.padding(horizontal = 8.dp)) {
                Text(stringResource(R.string.retry))
            }
        }
        // Selector de ruta.
        LazyRow(
            contentPadding = PaddingValues(horizontal = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
        ) {
            items(state.routes, key = { it.id }) { route ->
                FilterChip(
                    selected = route.id == selectedRouteId,
                    onClick = {
                        chosenRoute = route.id
                        if (buses.firstOrNull { it.id == followBusId }?.routeId != route.id) followBusId = null
                    },
                    label = { Text(route.code) },
                )
            }
        }
        Box(Modifier.weight(1f)) {
            BusMap(
                styleUrl = if (BuildConfig.MAP_STYLE_ENABLED) {
                    if (dark) BuildConfig.MAP_STYLE_URL_OSCURO else BuildConfig.MAP_STYLE_URL_CLARO
                } else {
                    null
                },
                darkTheme = dark,
                routes = mapRoutes,
                stops = stops,
                buses = buses,
                onStopClick = onOpenStop,
                contentDescription = stringResource(R.string.map_description),
                attribution = stringResource(R.string.map_attribution),
                attributionLabel = stringResource(R.string.map_credits),
                modifier = Modifier.fillMaxSize(),
                selectedRouteId = selectedRouteId,
                followBusId = followBusId,
                trackedBusId = trackedBus?.id,
                onFollowCancelled = { followBusId = null },
                onBusClick = { id ->
                    followBusId = id
                    buses.firstOrNull { it.id == id }?.routeId?.let { chosenRoute = it }
                },
                animate = animate,
            )
            AssistChip(
                onClick = {},
                label = { Text(stringResource(if (state.live) R.string.map_live else R.string.map_offline)) },
                modifier = Modifier.align(Alignment.TopStart).padding(8.dp),
            )
            if (trackedBus != null) {
                FilterChip(
                    selected = followBusId == trackedBus.id,
                    onClick = { followBusId = if (followBusId == trackedBus.id) null else trackedBus.id },
                    label = {
                        Text(
                            if (followBusId == trackedBus.id) stringResource(R.string.map_following, trackedBus.label)
                            else stringResource(R.string.map_follow_bus, trackedBus.label),
                        )
                    },
                    modifier = Modifier.align(Alignment.TopEnd).padding(8.dp),
                )
            }
            if (state.loading) CircularProgressIndicator(Modifier.align(Alignment.Center))
        }
        // Lista accesible: lo mismo que el mapa, navegable con TalkBack, con la próxima parada de cada bus.
        LazyColumn(Modifier.fillMaxWidth().height(220.dp)) {
            item {
                Text(
                    pluralStringResource(R.plurals.map_buses_count, buses.size, buses.size),
                    style = MaterialTheme.typography.titleSmall,
                    modifier = Modifier.padding(12.dp).semantics { liveRegion = LiveRegionMode.Polite },
                )
            }
            items(buses.sortedBy { it.routeId != selectedRouteId }, key = { "bus-" + it.id }) { bus ->
                val next = state.buses[bus.id]?.let(nextStops::forBus)
                val text = when {
                    bus.stale -> stringResource(R.string.map_bus_stale, bus.label)
                    next != null -> stringResource(R.string.map_bus_next_stop, bus.label, next.name)
                    else -> bus.label
                }
                Text(
                    text,
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable(enabled = !bus.stale) {
                            followBusId = bus.id
                            bus.routeId?.let { chosenRoute = it }
                        }
                        .padding(horizontal = 16.dp, vertical = 8.dp),
                )
            }
            item {
                Text(
                    stringResource(R.string.map_stops_hint),
                    style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.padding(12.dp),
                )
            }
            state.routes.forEach { route ->
                item(key = "ruta-" + route.id) {
                    Text(
                        "${route.code} · ${route.name}",
                        style = MaterialTheme.typography.titleSmall,
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp).semantics { heading() },
                    )
                }
                items(route.stops, key = { route.id + "-" + it.stopId }) { stop ->
                    ListItem(
                        headlineContent = { Text(stop.name) },
                        supportingContent = stop.addressHint?.let { { Text(it) } },
                        modifier = Modifier.clickable { onOpenStop(stop.stopId) },
                    )
                }
            }
        }
    }
}

// ===================================================================== parada

@Composable
fun StopScreen(stopId: String, onBack: () -> Unit) {
    val vm = appViewModel(key = "parada-$stopId") { StopViewModel(it.api, stopId) }
    val state by vm.state.collectAsStateWithLifecycle()

    Column(Modifier.fillMaxSize().padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.back))
            }
            Text(
                state.data?.stop?.name ?: stringResource(R.string.stop_title),
                style = MaterialTheme.typography.headlineSmall,
                modifier = Modifier.semantics { heading() },
            )
        }
        ErrorBanner(state.error)
        when {
            state.loading -> CircularProgressIndicator(Modifier.padding(24.dp))
            state.data?.arrivals.isNullOrEmpty() -> Text(stringResource(R.string.stop_no_buses), Modifier.padding(16.dp))
            else -> LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(state.data!!.arrivals, key = { it.tripId }) { arrival ->
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(16.dp)) {
                            Text("${arrival.busCode} · ${arrival.routeName ?: arrival.routeCode.orEmpty()}",
                                style = MaterialTheme.typography.titleMedium)
                            val minutes = (arrival.etaSeconds / 60).toInt()
                            Text(
                                if (minutes < 1) stringResource(R.string.stop_eta_now)
                                else stringResource(R.string.stop_eta_minutes, minutes),
                                style = MaterialTheme.typography.headlineSmall,
                            )
                            Text(
                                stringResource(
                                    when (arrival.calculationMethod) {
                                        "SCHEDULE_FALLBACK" -> R.string.stop_method_schedule
                                        "DEGRADED_OFF_ROUTE" -> R.string.stop_method_off_route
                                        else -> R.string.stop_method_live
                                    },
                                ),
                                style = MaterialTheme.typography.bodySmall,
                            )
                        }
                    }
                }
            }
        }
    }
}

// ===================================================================== QR

/** Genera la imagen del código QR con ZXing (Apache-2.0). */
fun qrBitmap(content: String, size: Int = 720): ImageBitmap {
    val matrix = QRCodeWriter().encode(
        content,
        BarcodeFormat.QR_CODE,
        size,
        size,
        mapOf(EncodeHintType.MARGIN to 1, EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.M),
    )
    val pixels = IntArray(size * size) { i ->
        if (matrix[i % size, i / size]) android.graphics.Color.BLACK else android.graphics.Color.WHITE
    }
    return Bitmap.createBitmap(pixels, size, size, Bitmap.Config.ARGB_8888).asImageBitmap()
}

@Composable
fun QrScreen(modifier: Modifier = Modifier) {
    val vm = appViewModel { QrViewModel(it.api) }
    val state by vm.state.collectAsStateWithLifecycle()
    val activity = LocalActivity.current

    // Pantalla al máximo brillo mientras se muestra el código, para facilitar el escaneo.
    DisposableEffect(activity) {
        val window = activity?.window
        val previous = window?.attributes?.screenBrightness
        window?.attributes = window?.attributes?.apply {
            screenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_FULL
        }
        window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        onDispose {
            window?.attributes = window?.attributes?.apply {
                screenBrightness = previous ?: WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
            }
            window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
    }

    Column(
        modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(stringResource(R.string.qr_title), style = MaterialTheme.typography.headlineSmall,
            modifier = Modifier.semantics { heading() })
        Text(stringResource(R.string.qr_instructions), style = MaterialTheme.typography.bodyMedium,
            modifier = Modifier.padding(vertical = 12.dp))
        ErrorBanner(state.error)
        val token = state.token
        if (token == null) {
            CircularProgressIndicator(Modifier.padding(32.dp))
        } else {
            val image = remember(token.qrToken) { qrBitmap(token.qrToken) }
            Box(Modifier.background(Color.White).padding(12.dp)) {
                Image(image, contentDescription = stringResource(R.string.qr_description), modifier = Modifier.size(280.dp))
            }
            Text(
                stringResource(R.string.qr_seconds_left, state.secondsLeft.toInt()),
                style = MaterialTheme.typography.titleMedium,
                modifier = Modifier.padding(top = 12.dp),
            )
        }
    }
}

@Composable
internal fun SectionDivider() = HorizontalDivider(Modifier.padding(vertical = 16.dp))
