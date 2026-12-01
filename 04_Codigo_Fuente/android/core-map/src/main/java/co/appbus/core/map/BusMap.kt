package co.appbus.core.map

import android.provider.Settings
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import co.appbus.core.route.BusMotion
import co.appbus.core.route.RouteGeometry
import co.appbus.core.route.RouteTracking
import co.appbus.core.route.StopOnRoute
import co.appbus.core.route.TrackingScene
import com.google.gson.JsonPrimitive
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import org.maplibre.android.MapLibre
import org.maplibre.android.camera.CameraUpdateFactory
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.geometry.LatLngBounds
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.MapView
import org.maplibre.android.maps.Style
import org.maplibre.android.style.expressions.Expression
import org.maplibre.android.style.layers.CircleLayer
import org.maplibre.android.style.layers.LineLayer
import org.maplibre.android.style.layers.PropertyFactory
import org.maplibre.android.style.sources.GeoJsonSource
import org.maplibre.geojson.Feature
import org.maplibre.geojson.FeatureCollection
import org.maplibre.geojson.LineString
import org.maplibre.geojson.Point
import co.appbus.core.api.LatLng as ApiLatLng

/** Parada de una ruta, en orden; [progress] es el del servidor si lo envía (si no, se calcula). */
data class MapRouteStop(val id: String, val progress: Double? = null)

data class MapRoute(
    val id: String,
    val colorHex: String?,
    val coordinates: List<ApiLatLng>,
    val stops: List<MapRouteStop> = emptyList(),
)

data class MapStop(val id: String, val name: String, val position: ApiLatLng)

data class MapBus(
    val id: String,
    val label: String,
    val position: ApiLatLng,
    val stale: Boolean,
    val routeId: String? = null,
    /** routeProgress del servidor: solo orienta la ubicación sobre el trazado. */
    val progressHint: Double? = null,
    val headingDeg: Double? = null,
    /** Instante de la posición (ms), para que el bus tarde en moverse lo mismo que tardó en la realidad. */
    val atMs: Long = 0,
    val previousStopId: String? = null,
    val nextStopId: String? = null,
)

/** Fondo neutro sin teselas de terceros, mientras no esté disponible el mapa propio. */
private fun neutralStyle(dark: Boolean): String =
    """{"version":8,"sources":{},"layers":[{"id":"fondo","type":"background",""" +
        """"paint":{"background-color":"${if (dark) "#1B1F24" else "#EEF1F4"}"}}]}"""

/** true si el sistema tiene las animaciones activadas (en accesibilidad se pueden quitar). */
fun systemAnimationsEnabled(context: android.content.Context): Boolean =
    Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) != 0f

/**
 * Mapa MapLibre con rutas, paradas y buses dibujados sobre el estilo indicado.
 *
 * Con una ruta seleccionada, la ruta completa se atenúa y se resalta el tramo actual del bus seguido
 * (parada anterior → siguiente) como un subrayado, con flechas de sentido que avanzan y la siguiente
 * parada latiendo. Los buses se deslizan por la calle entre posiciones y giran según su rumbo.
 * Si [animate] es false (o el sistema pide reducir movimiento), todo se dibuja sin animación.
 *
 * Si [styleUrl] es null o no se puede cargar, usa un fondo neutro. La atribución de OpenStreetMap está
 * siempre disponible en un botón compacto, porque las rutas y paradas también derivan de esos datos.
 */
@Composable
fun BusMap(
    styleUrl: String?,
    darkTheme: Boolean,
    routes: List<MapRoute>,
    stops: List<MapStop>,
    buses: List<MapBus>,
    onStopClick: (stopId: String) -> Unit,
    contentDescription: String,
    attribution: String,
    modifier: Modifier = Modifier,
    attributionLabel: String = "Créditos del mapa",
    selectedRouteId: String? = null,
    /** Bus que la cámara acompaña; null para no seguir ninguno. */
    followBusId: String? = null,
    /** Bus cuyo tramo se resalta; por defecto, el seguido o el primero activo de la ruta seleccionada. */
    trackedBusId: String? = null,
    onFollowCancelled: () -> Unit = {},
    onBusClick: (busId: String) -> Unit = {},
    animate: Boolean? = null,
) {
    val context = LocalContext.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val density = LocalDensity.current.density
    val animations = animate ?: remember { systemAnimationsEnabled(context) }
    var map by remember { mutableStateOf<MapLibreMap?>(null) }
    var style by remember { mutableStateOf<Style?>(null) }
    var cameraFitted by remember { mutableStateOf(false) }
    // Si el servidor del mapa no responde, se vuelve al fondo neutro para no perder rutas y buses.
    var styleFailed by remember { mutableStateOf(false) }
    val currentOnStopClick by rememberUpdatedState(onStopClick)
    val currentOnBusClick by rememberUpdatedState(onBusClick)
    val currentOnFollowCancelled by rememberUpdatedState(onFollowCancelled)

    val mapView = remember {
        MapLibre.getInstance(context)
        MapView(context).apply {
            onCreate(null)
            addOnDidFailLoadingMapListener { styleFailed = true }
            getMapAsync { m ->
                map = m
                m.uiSettings.isAttributionEnabled = false
                m.uiSettings.isLogoEnabled = false
                m.addOnMapClickListener { latLng ->
                    val point = m.projection.toScreenLocation(latLng)
                    m.queryRenderedFeatures(point, LAYER_BUSES).firstOrNull()?.getStringProperty("id")?.let {
                        currentOnBusClick(it)
                        return@addOnMapClickListener true
                    }
                    val id = m.queryRenderedFeatures(point, LAYER_STOPS).firstOrNull()?.getStringProperty("id")
                    if (id != null) currentOnStopClick(id)
                    id != null
                }
                // Si la persona mueve el mapa, se deja de seguir el bus.
                m.addOnCameraMoveStartedListener { reason ->
                    if (reason == MapLibreMap.OnCameraMoveStartedListener.REASON_API_GESTURE) currentOnFollowCancelled()
                }
            }
        }
    }

    DisposableEffect(lifecycle) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_START -> mapView.onStart()
                Lifecycle.Event.ON_RESUME -> mapView.onResume()
                Lifecycle.Event.ON_PAUSE -> mapView.onPause()
                Lifecycle.Event.ON_STOP -> mapView.onStop()
                Lifecycle.Event.ON_DESTROY -> mapView.onDestroy()
                else -> Unit
            }
        }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }

    LaunchedEffect(map, styleUrl, darkTheme, styleFailed) {
        val m = map ?: return@LaunchedEffect
        val builder = if (styleUrl != null && !styleFailed) Style.Builder().fromUri(styleUrl)
        else Style.Builder().fromJson(neutralStyle(darkTheme))
        style = null
        m.setStyle(builder) { loaded ->
            addOverlayLayers(loaded, overlayColors(darkTheme), density)
            style = loaded
        }
    }

    // Trazados y paradas ubicadas sobre cada ruta: se calculan una vez por cambio de datos, no por cuadro.
    val geometries = remember(routes) { routes.associate { it.id to RouteGeometry(it.coordinates) } }
    val stopsById = remember(stops) { stops.associateBy { it.id } }
    val stopsOnRoutes = remember(routes, stopsById, geometries) {
        routes.associate { r ->
            val ordered = r.stops.mapNotNull { s -> stopsById[s.id]?.let { Triple(s.id, it.name, it.position) to s.progress } }
            r.id to RouteTracking.stopsOnRoute(geometries.getValue(r.id), ordered.map { it.first }, ordered.map { it.second })
        }
    }
    val colorsById = remember(routes) { routes.associate { it.id to (it.colorHex ?: DEFAULT_ROUTE_COLOR) } }

    LaunchedEffect(style, routes) {
        val s = style ?: return@LaunchedEffect
        s.getSourceAs<GeoJsonSource>(SOURCE_ROUTES)?.setGeoJson(
            FeatureCollection.fromFeatures(routes.map { r ->
                Feature.fromGeometry(lineOf(r.coordinates)).apply {
                    addStringProperty("id", r.id)
                    addStringProperty("color", r.colorHex ?: DEFAULT_ROUTE_COLOR)
                }
            }),
        )
        val all = routes.flatMap { it.coordinates }
        if (!cameraFitted && all.size >= 2) {
            val bounds = LatLngBounds.Builder().includes(all.map { LatLng(it.lat, it.lng) }).build()
            map?.moveCamera(CameraUpdateFactory.newLatLngBounds(bounds, 64))
            cameraFitted = true
        }
    }

    // Ruta seleccionada: ella atenuada en su capa y las demás desvanecidas.
    LaunchedEffect(style, selectedRouteId) {
        val s = style ?: return@LaunchedEffect
        val others = s.getLayerAs<LineLayer>(LAYER_ROUTES_OTHER)
        val selected = s.getLayerAs<LineLayer>(LAYER_ROUTE_SELECTED)
        if (selectedRouteId == null) {
            others?.setFilter(Expression.literal(true))
            others?.setProperties(PropertyFactory.lineOpacity(0.85f), PropertyFactory.lineWidth(5f))
            selected?.setFilter(Expression.literal(false))
        } else {
            others?.setFilter(Expression.neq(Expression.get("id"), Expression.literal(selectedRouteId)))
            others?.setProperties(PropertyFactory.lineOpacity(0.18f), PropertyFactory.lineWidth(4f))
            selected?.setFilter(Expression.eq(Expression.get("id"), Expression.literal(selectedRouteId)))
        }
    }

    // Movimiento de los buses: cada posición real nueva arranca una animación por la calle.
    val motion = remember { BusMotion() }
    LaunchedEffect(buses, geometries, animations) {
        motion.update(
            buses.map { b ->
                BusMotion.Target(
                    id = b.id,
                    position = b.position,
                    geometry = b.routeId?.let(geometries::get),
                    progressHint = b.progressHint,
                    headingDeg = b.headingDeg,
                    atMs = b.atMs,
                )
            },
            nowMs = System.currentTimeMillis(),
            animate = animations,
        )
    }

    val currentBuses by rememberUpdatedState(buses)
    val tracked = trackedBusId ?: followBusId
        ?: buses.firstOrNull { !it.stale && it.routeId == selectedRouteId }?.id
    val currentTracked by rememberUpdatedState(tracked)
    val currentFollow by rememberUpdatedState(followBusId)

    // Un único bucle dibuja cada cuadro: buses, tramo, flechas y pulso. Solo cambia datos y propiedades.
    LaunchedEffect(style, selectedRouteId, stopsOnRoutes, animations) {
        val s = style ?: return@LaunchedEffect
        val busesSource = s.getSourceAs<GeoJsonSource>(SOURCE_BUSES) ?: return@LaunchedEffect
        val legSource = s.getSourceAs<GeoJsonSource>(SOURCE_LEG) ?: return@LaunchedEffect
        val arrowsSource = s.getSourceAs<GeoJsonSource>(SOURCE_ARROWS) ?: return@LaunchedEffect
        val nextSource = s.getSourceAs<GeoJsonSource>(SOURCE_NEXT_STOP) ?: return@LaunchedEffect
        val stopsSource = s.getSourceAs<GeoJsonSource>(SOURCE_STOPS) ?: return@LaunchedEffect
        val pulse = s.getLayerAs<CircleLayer>(LAYER_NEXT_PULSE)
        var lastDrawMs = 0L
        var lastCameraMs = 0L
        var lastStopsKey: Any? = Unit

        while (isActive) {
            val now = if (animations) withFrameMillis { System.currentTimeMillis() } else System.currentTimeMillis()
            // Unos 30 cuadros por segundo bastan y ahorran batería; sin animaciones, 4 por segundo.
            if (now - lastDrawMs < if (animations) FRAME_MS else STATIC_FRAME_MS) {
                if (!animations) delay(STATIC_FRAME_MS)
                continue
            }
            lastDrawMs = now
            val frames = motion.frame(now)
            val byId = currentBuses.associateBy { it.id }
            val trackedFrame = frames.firstOrNull { it.id == currentTracked }
            val trackedBus = currentTracked?.let(byId::get)

            busesSource.setGeoJson(
                FeatureCollection.fromFeatures(frames.mapNotNull { f ->
                    val b = byId[f.id] ?: return@mapNotNull null
                    Feature.fromGeometry(Point.fromLngLat(f.position.lng, f.position.lat)).apply {
                        addStringProperty("id", b.id)
                        addStringProperty("label", b.label)
                        addProperty("stale", JsonPrimitive(b.stale))
                        addProperty("seguido", JsonPrimitive(b.id == currentTracked))
                        addNumberProperty("bearing", f.bearing)
                    }
                }),
            )

            val activeBus = trackedBus?.takeIf { !it.stale }
            val routeId = activeBus?.routeId?.takeIf { it == selectedRouteId }
            val geometry = routeId?.let(geometries::get)
            val routeStops = routeId?.let(stopsOnRoutes::get).orEmpty()
            val progress = trackedFrame?.progress
            val scene = if (activeBus != null && geometry != null && geometry.isUsable && progress != null) {
                TrackingScene.build(
                    geometry, routeStops, progress, activeBus.previousStopId, activeBus.nextStopId,
                    zoom = map?.cameraPosition?.zoom ?: 14.0, nowMs = now, animate = animations,
                )
            } else {
                null
            }
            val color = routeId?.let(colorsById::get) ?: DEFAULT_ROUTE_COLOR
            legSource.setGeoJson(
                FeatureCollection.fromFeatures(
                    if (scene == null) emptyList() else listOfNotNull(
                        legFeature(scene.legLine, "borde", color),
                        legFeature(scene.doneLine, "recorrido", color),
                        legFeature(scene.aheadLine, "pendiente", color),
                    ),
                ),
            )
            arrowsSource.setGeoJson(
                FeatureCollection.fromFeatures(scene?.arrows.orEmpty().map { (p, bearing) ->
                    Feature.fromGeometry(Point.fromLngLat(p.lng, p.lat)).apply { addNumberProperty("bearing", bearing) }
                }),
            )
            val next: StopOnRoute? = scene?.leg?.next
            nextSource.setGeoJson(
                FeatureCollection.fromFeatures(listOfNotNull(next?.let { n ->
                    stopsById[n.id]?.let {
                        Feature.fromGeometry(Point.fromLngLat(it.position.lng, it.position.lat)).apply {
                            addStringProperty("color", color)
                        }
                    }
                })),
            )
            // Pulso de la siguiente parada: crece y se desvanece; sin animaciones queda un halo fijo.
            if (animations && next != null) {
                val k = (now % PULSE_MS).toFloat() / PULSE_MS
                pulse?.setProperties(PropertyFactory.circleRadius(10f + 14f * k), PropertyFactory.circleOpacity(0.5f * (1f - k)))
            } else {
                pulse?.setProperties(PropertyFactory.circleRadius(13f), PropertyFactory.circleOpacity(0.3f))
            }

            // Paradas: las de la ruta seleccionada normales y la siguiente más grande; las demás atenuadas.
            val stopsKey = Triple(selectedRouteId, next?.id, routeStops.size)
            if (stopsKey != lastStopsKey) {
                lastStopsKey = stopsKey
                val onSelected = selectedRouteId?.let(stopsOnRoutes::get)?.map { it.id }?.toSet()
                stopsSource.setGeoJson(
                    FeatureCollection.fromFeatures(stops.map { st ->
                        Feature.fromGeometry(Point.fromLngLat(st.position.lng, st.position.lat)).apply {
                            addStringProperty("id", st.id)
                            addStringProperty("name", st.name)
                            addProperty("destacada", JsonPrimitive(st.id == next?.id))
                            addProperty("atenuada", JsonPrimitive(onSelected != null && st.id !in onSelected))
                        }
                    }),
                )
            }

            // Seguir el bus: la cámara lo acompaña con un movimiento suave cada poco tiempo.
            val followFrame = frames.firstOrNull { it.id == currentFollow }
            if (followFrame != null && now - lastCameraMs > CAMERA_STEP_MS) {
                lastCameraMs = now
                val target = LatLng(followFrame.position.lat, followFrame.position.lng)
                if (animations) map?.easeCamera(CameraUpdateFactory.newLatLng(target), CAMERA_STEP_MS.toInt())
                else map?.moveCamera(CameraUpdateFactory.newLatLng(target))
            }
            if (!animations) delay(STATIC_FRAME_MS)
        }
    }

    Box(modifier.semantics { this.contentDescription = contentDescription }) {
        AndroidView(factory = { mapView })
        CompactAttribution(attribution, attributionLabel, Modifier.align(Alignment.BottomEnd).padding(8.dp))
    }
}

private fun lineOf(points: List<ApiLatLng>) = LineString.fromLngLats(points.map { Point.fromLngLat(it.lng, it.lat) })

private fun legFeature(points: List<ApiLatLng>, part: String, color: String): Feature? =
    if (points.size < 2) null else Feature.fromGeometry(lineOf(points)).apply {
        addStringProperty("parte", part)
        addStringProperty("color", color)
    }

private const val DEFAULT_ROUTE_COLOR = "#0F766E"
private const val FRAME_MS = 33L
private const val STATIC_FRAME_MS = 250L
private const val PULSE_MS = 1_600L
private const val CAMERA_STEP_MS = 900L
