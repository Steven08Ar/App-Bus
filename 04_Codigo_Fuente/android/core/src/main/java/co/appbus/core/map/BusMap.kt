package co.appbus.core.map

import android.graphics.Color as AndroidColor
import androidx.compose.foundation.background
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.graphics.toColorInt
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.google.gson.JsonPrimitive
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
import org.maplibre.android.style.layers.SymbolLayer
import org.maplibre.android.style.sources.GeoJsonSource
import org.maplibre.geojson.Feature
import org.maplibre.geojson.FeatureCollection
import org.maplibre.geojson.LineString
import org.maplibre.geojson.Point

data class MapRoute(val id: String, val colorHex: String?, val coordinates: List<co.appbus.core.api.LatLng>)
data class MapStop(val id: String, val name: String, val position: co.appbus.core.api.LatLng)
data class MapBus(val id: String, val label: String, val position: co.appbus.core.api.LatLng, val stale: Boolean)

/** Fondo neutro sin teselas de terceros, mientras no esté disponible el mapa propio. */
private fun neutralStyle(dark: Boolean): String =
    """{"version":8,"sources":{},"layers":[{"id":"fondo","type":"background",""" +
        """"paint":{"background-color":"${if (dark) "#1B1F24" else "#EEF1F4"}"}}]}"""

/**
 * Mapa MapLibre con rutas, paradas y buses dibujados sobre el estilo indicado.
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
) {
    val context = LocalContext.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    var map by remember { mutableStateOf<MapLibreMap?>(null) }
    var style by remember { mutableStateOf<Style?>(null) }
    var cameraFitted by remember { mutableStateOf(false) }
    // Si el servidor del mapa no responde, se vuelve al fondo neutro para no perder rutas y buses.
    var styleFailed by remember { mutableStateOf(false) }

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
                    val id = m.queryRenderedFeatures(point, LAYER_STOPS)
                        .firstOrNull()?.getStringProperty("id")
                    if (id != null) onStopClick(id)
                    id != null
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
        m.setStyle(builder) { loaded ->
            addOverlayLayers(loaded)
            style = loaded
        }
    }

    LaunchedEffect(style, routes) {
        val s = style ?: return@LaunchedEffect
        s.getSourceAs<GeoJsonSource>(SOURCE_ROUTES)?.setGeoJson(
            FeatureCollection.fromFeatures(routes.map { r ->
                Feature.fromGeometry(LineString.fromLngLats(r.coordinates.map { Point.fromLngLat(it.lng, it.lat) })).apply {
                    addStringProperty("id", r.id)
                    addStringProperty("color", r.colorHex ?: "#0F766E")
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

    LaunchedEffect(style, stops) {
        style?.getSourceAs<GeoJsonSource>(SOURCE_STOPS)?.setGeoJson(
            FeatureCollection.fromFeatures(stops.map { s ->
                Feature.fromGeometry(Point.fromLngLat(s.position.lng, s.position.lat)).apply {
                    addStringProperty("id", s.id)
                    addStringProperty("name", s.name)
                }
            }),
        )
    }

    LaunchedEffect(style, buses) {
        style?.getSourceAs<GeoJsonSource>(SOURCE_BUSES)?.setGeoJson(
            FeatureCollection.fromFeatures(buses.map { b ->
                Feature.fromGeometry(Point.fromLngLat(b.position.lng, b.position.lat)).apply {
                    addStringProperty("id", b.id)
                    addStringProperty("label", b.label)
                    addProperty("stale", JsonPrimitive(b.stale))
                }
            }),
        )
    }

    Box(modifier.semantics { this.contentDescription = contentDescription }) {
        AndroidView(factory = { mapView })
        CompactAttribution(attribution, attributionLabel, Modifier.align(Alignment.BottomEnd).padding(8.dp))
    }
}

/**
 * Atribución de OpenStreetMap (obligatoria por la ODbL) en un botón «i» compacto: al tocarlo se despliega
 * el texto completo y al tocarlo otra vez se recoge. TalkBack anuncia el botón y si está desplegado.
 */
@Composable
private fun CompactAttribution(text: String, label: String, modifier: Modifier = Modifier) {
    var open by rememberSaveable { mutableStateOf(false) }
    val shape = RoundedCornerShape(50)
    Row(
        modifier
            .clip(shape)
            .background(if (open) Color.White.copy(alpha = 0.92f) else Color.Transparent)
            .animateContentSize(),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (open) {
            Text(
                text = text,
                style = MaterialTheme.typography.labelSmall,
                color = Color.Black,
                modifier = Modifier.padding(start = 10.dp, end = 4.dp),
            )
        }
        Box(
            Modifier
                .size(48.dp)
                .toggleable(value = open, role = Role.Switch, onValueChange = { open = it })
                .semantics { contentDescription = label },
            contentAlignment = Alignment.Center,
        ) {
            Box(
                Modifier
                    .size(24.dp)
                    .clip(CircleShape)
                    .background(Color.White.copy(alpha = 0.92f))
                    .border(1.dp, Color.Black.copy(alpha = 0.15f), CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    "i",
                    color = Color.Black.copy(alpha = 0.75f),
                    fontStyle = FontStyle.Italic,
                    fontWeight = FontWeight.SemiBold,
                    style = MaterialTheme.typography.labelMedium,
                )
            }
        }
    }
}

private const val SOURCE_ROUTES = "rutas"
private const val SOURCE_STOPS = "paradas"
private const val SOURCE_BUSES = "buses"
private const val LAYER_STOPS = "capa-paradas"

private fun addOverlayLayers(style: Style) {
    style.addSource(GeoJsonSource(SOURCE_ROUTES))
    style.addSource(GeoJsonSource(SOURCE_STOPS))
    style.addSource(GeoJsonSource(SOURCE_BUSES))
    style.addLayer(
        LineLayer("capa-rutas", SOURCE_ROUTES).withProperties(
            PropertyFactory.lineColor(Expression.get("color")),
            PropertyFactory.lineWidth(5f),
            PropertyFactory.lineOpacity(0.85f),
        ),
    )
    style.addLayer(
        CircleLayer(LAYER_STOPS, SOURCE_STOPS).withProperties(
            PropertyFactory.circleRadius(7f),
            PropertyFactory.circleColor(AndroidColor.WHITE),
            PropertyFactory.circleStrokeColor("#0F172A".toColorInt()),
            PropertyFactory.circleStrokeWidth(2.5f),
        ),
    )
    style.addLayer(
        CircleLayer("capa-buses", SOURCE_BUSES).withProperties(
            PropertyFactory.circleRadius(11f),
            // Buses con posición desactualizada en gris.
            PropertyFactory.circleColor(
                Expression.switchCase(
                    Expression.get("stale"), Expression.color("#9CA3AF".toColorInt()),
                    Expression.color("#DC2626".toColorInt()),
                ),
            ),
            PropertyFactory.circleStrokeColor(AndroidColor.WHITE),
            PropertyFactory.circleStrokeWidth(3f),
        ),
    )
    style.addLayer(
        SymbolLayer("capa-buses-texto", SOURCE_BUSES).withProperties(
            PropertyFactory.textField(Expression.get("label")),
            PropertyFactory.textSize(12f),
            PropertyFactory.textOffset(arrayOf(0f, 1.6f)),
            PropertyFactory.textAllowOverlap(true),
        ),
    )
}
