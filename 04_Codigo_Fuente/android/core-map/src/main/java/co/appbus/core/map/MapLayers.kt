package co.appbus.core.map

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color as AndroidColor
import android.graphics.Paint
import android.graphics.Path
import androidx.core.graphics.createBitmap
import androidx.core.graphics.toColorInt
import org.maplibre.android.style.expressions.Expression
import org.maplibre.android.style.layers.CircleLayer
import org.maplibre.android.style.layers.LineLayer
import org.maplibre.android.style.layers.Property
import org.maplibre.android.style.layers.PropertyFactory
import org.maplibre.android.style.layers.SymbolLayer
import org.maplibre.android.style.sources.GeoJsonSource

// Fuentes y capas propias que se dibujan encima del estilo del mapa (de abajo hacia arriba).
internal const val SOURCE_ROUTES = "rutas"
internal const val SOURCE_LEG = "tramo"
internal const val SOURCE_ARROWS = "flechas"
internal const val SOURCE_NEXT_STOP = "proxima-parada"
internal const val SOURCE_STOPS = "paradas"
internal const val SOURCE_BUSES = "buses"

internal const val LAYER_ROUTES_OTHER = "capa-rutas-otras"
internal const val LAYER_ROUTE_SELECTED = "capa-ruta-seleccionada"
internal const val LAYER_LEG_CASING = "capa-tramo-borde"
internal const val LAYER_LEG_DONE = "capa-tramo-recorrido"
internal const val LAYER_LEG_AHEAD = "capa-tramo-pendiente"
internal const val LAYER_ARROWS = "capa-flechas"
internal const val LAYER_NEXT_PULSE = "capa-proxima-pulso"
internal const val LAYER_STOPS = "capa-paradas"
internal const val LAYER_BUSES = "capa-buses"
internal const val LAYER_BUS_HEADING = "capa-buses-rumbo"
internal const val LAYER_BUS_LABELS = "capa-buses-texto"

private const val IMAGE_ARROW = "flecha-sentido"
private const val IMAGE_HEADING = "rumbo-bus"

/** Colores de las capas propias según el tema. */
internal data class OverlayColors(val halo: Int, val busActive: Int, val busStale: Int, val stopStroke: Int, val label: Int)

internal fun overlayColors(dark: Boolean) = if (dark) {
    OverlayColors(halo = "#0E1726".toColorInt(), busActive = "#F97316".toColorInt(), busStale = "#94A3B8".toColorInt(), stopStroke = "#0E1726".toColorInt(), label = "#E5E7EB".toColorInt())
} else {
    OverlayColors(halo = AndroidColor.WHITE, busActive = "#EA580C".toColorInt(), busStale = "#9CA3AF".toColorInt(), stopStroke = "#0F172A".toColorInt(), label = "#0F172A".toColorInt())
}

/**
 * Crea las fuentes, imágenes y capas propias. Se llama una vez por estilo; después solo se cambian
 * los datos de las fuentes y algunas propiedades (nunca se recrean capas en cada cuadro).
 */
internal fun addOverlayLayers(style: org.maplibre.android.maps.Style, colors: OverlayColors, density: Float) {
    listOf(SOURCE_ROUTES, SOURCE_LEG, SOURCE_ARROWS, SOURCE_NEXT_STOP, SOURCE_STOPS, SOURCE_BUSES)
        .forEach { style.addSource(GeoJsonSource(it)) }
    style.addImage(IMAGE_ARROW, chevronBitmap(density))
    style.addImage(IMAGE_HEADING, headingBitmap(density, colors.busActive))

    val routeColor = Expression.get("color")
    // Rutas no seleccionadas (o todas, si no hay selección).
    style.addLayer(
        LineLayer(LAYER_ROUTES_OTHER, SOURCE_ROUTES).withProperties(
            PropertyFactory.lineColor(routeColor),
            PropertyFactory.lineWidth(5f),
            PropertyFactory.lineOpacity(0.85f),
            PropertyFactory.lineCap(Property.LINE_CAP_ROUND),
            PropertyFactory.lineJoin(Property.LINE_JOIN_ROUND),
        ),
    )
    // Ruta seleccionada completa, atenuada para que destaque el tramo actual.
    style.addLayer(
        LineLayer(LAYER_ROUTE_SELECTED, SOURCE_ROUTES).withProperties(
            PropertyFactory.lineColor(routeColor),
            PropertyFactory.lineWidth(6f),
            PropertyFactory.lineOpacity(0.35f),
            PropertyFactory.lineCap(Property.LINE_CAP_ROUND),
            PropertyFactory.lineJoin(Property.LINE_JOIN_ROUND),
        ).withFilter(Expression.literal(false)),
    )
    // Tramo actual como «subrayado»: borde claro u oscuro, parte recorrida y parte pendiente más brillante.
    style.addLayer(legLayer(LAYER_LEG_CASING, "borde", Expression.color(colors.halo), 13f, 0.95f))
    style.addLayer(legLayer(LAYER_LEG_DONE, "recorrido", routeColor, 7f, 0.55f))
    style.addLayer(legLayer(LAYER_LEG_AHEAD, "pendiente", routeColor, 8f, 1f))
    style.addLayer(
        SymbolLayer(LAYER_ARROWS, SOURCE_ARROWS).withProperties(
            PropertyFactory.iconImage(IMAGE_ARROW),
            PropertyFactory.iconRotate(Expression.get("bearing")),
            PropertyFactory.iconRotationAlignment(Property.ICON_ROTATION_ALIGNMENT_MAP),
            PropertyFactory.iconAllowOverlap(true),
            PropertyFactory.iconIgnorePlacement(true),
            PropertyFactory.iconSize(0.9f),
        ),
    )
    style.addLayer(
        CircleLayer(LAYER_NEXT_PULSE, SOURCE_NEXT_STOP).withProperties(
            PropertyFactory.circleColor(routeColor),
            PropertyFactory.circleRadius(12f),
            PropertyFactory.circleOpacity(0.35f),
        ),
    )
    style.addLayer(
        CircleLayer(LAYER_STOPS, SOURCE_STOPS).withProperties(
            PropertyFactory.circleRadius(
                Expression.switchCase(Expression.get("destacada"), Expression.literal(8.5f), Expression.literal(6.5f)),
            ),
            PropertyFactory.circleColor(AndroidColor.WHITE),
            PropertyFactory.circleStrokeColor(colors.stopStroke),
            PropertyFactory.circleStrokeWidth(2.5f),
            PropertyFactory.circleOpacity(Expression.switchCase(Expression.get("atenuada"), Expression.literal(0.45f), Expression.literal(1f))),
            PropertyFactory.circleStrokeOpacity(
                Expression.switchCase(Expression.get("atenuada"), Expression.literal(0.45f), Expression.literal(1f)),
            ),
        ),
    )
    // Indicador de rumbo (cono por delante del bus), girado con el mapa.
    style.addLayer(
        SymbolLayer(LAYER_BUS_HEADING, SOURCE_BUSES).withProperties(
            PropertyFactory.iconImage(IMAGE_HEADING),
            PropertyFactory.iconRotate(Expression.get("bearing")),
            PropertyFactory.iconRotationAlignment(Property.ICON_ROTATION_ALIGNMENT_MAP),
            PropertyFactory.iconAllowOverlap(true),
            PropertyFactory.iconIgnorePlacement(true),
        ).withFilter(Expression.eq(Expression.get("stale"), Expression.literal(false))),
    )
    style.addLayer(
        CircleLayer(LAYER_BUSES, SOURCE_BUSES).withProperties(
            PropertyFactory.circleRadius(Expression.switchCase(Expression.get("seguido"), Expression.literal(12f), Expression.literal(10f))),
            // Buses con posición desactualizada en gris.
            PropertyFactory.circleColor(
                Expression.switchCase(Expression.get("stale"), Expression.color(colors.busStale), Expression.color(colors.busActive)),
            ),
            PropertyFactory.circleStrokeColor(AndroidColor.WHITE),
            PropertyFactory.circleStrokeWidth(3f),
        ),
    )
    style.addLayer(
        SymbolLayer(LAYER_BUS_LABELS, SOURCE_BUSES).withProperties(
            PropertyFactory.textField(Expression.get("label")),
            PropertyFactory.textSize(12f),
            PropertyFactory.textOffset(arrayOf(0f, 1.8f)),
            PropertyFactory.textAllowOverlap(true),
            PropertyFactory.textColor(colors.label),
            PropertyFactory.textHaloColor(colors.halo),
            PropertyFactory.textHaloWidth(1.5f),
        ),
    )
}

private fun legLayer(id: String, part: String, color: Expression, width: Float, opacity: Float) =
    LineLayer(id, SOURCE_LEG).withProperties(
        PropertyFactory.lineColor(color),
        PropertyFactory.lineWidth(width),
        PropertyFactory.lineOpacity(opacity),
        PropertyFactory.lineCap(Property.LINE_CAP_ROUND),
        PropertyFactory.lineJoin(Property.LINE_JOIN_ROUND),
    ).withFilter(Expression.eq(Expression.get("parte"), Expression.literal(part)))

/** Chevron blanco con borde oscuro que apunta hacia arriba (norte); el mapa lo gira con el rumbo. */
private fun chevronBitmap(density: Float): Bitmap {
    val size = (14 * density).toInt().coerceAtLeast(14)
    val bitmap = createBitmap(size, size)
    val canvas = Canvas(bitmap)
    val path = Path().apply {
        moveTo(size * 0.18f, size * 0.78f)
        lineTo(size * 0.5f, size * 0.3f)
        lineTo(size * 0.82f, size * 0.78f)
    }
    val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }
    canvas.drawPath(path, stroke.apply { color = AndroidColor.argb(110, 0, 0, 0); strokeWidth = size * 0.26f })
    canvas.drawPath(path, stroke.apply { color = AndroidColor.WHITE; strokeWidth = size * 0.14f })
    return bitmap
}

/** Cono de rumbo: triángulo por delante del círculo del bus, apuntando al norte antes de girarlo. */
private fun headingBitmap(density: Float, color: Int): Bitmap {
    val size = (44 * density).toInt().coerceAtLeast(44)
    val bitmap = createBitmap(size, size)
    val canvas = Canvas(bitmap)
    val c = size / 2f
    val path = Path().apply {
        moveTo(c, size * 0.02f)
        lineTo(c + size * 0.16f, size * 0.26f)
        lineTo(c - size * 0.16f, size * 0.26f)
        close()
    }
    canvas.drawPath(path, Paint(Paint.ANTI_ALIAS_FLAG).apply { this.color = color })
    canvas.drawPath(
        path,
        Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            this.color = AndroidColor.WHITE
            strokeWidth = size * 0.035f
            strokeJoin = Paint.Join.ROUND
        },
    )
    return bitmap
}
