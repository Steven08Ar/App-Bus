package co.appbus.core.route

import co.appbus.core.api.LatLng
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sqrt

/**
 * Trazado de una ruta (LineString) con distancias en metros, para ubicar buses y paradas
 * a lo largo de las calles. El progreso es la fracción 0..1 de la longitud total.
 * Usa una proyección local equirectangular, precisa de sobra para el área metropolitana.
 */
class RouteGeometry(points: List<LatLng>) {
    val points: List<LatLng> = points.zipWithNext().filter { (a, b) -> a != b }.map { it.first } +
        listOfNotNull(points.lastOrNull())

    private val cumulative: DoubleArray = DoubleArray(this.points.size).also { acc ->
        for (i in 1 until this.points.size) acc[i] = acc[i - 1] + distanceMeters(this.points[i - 1], this.points[i])
    }

    val lengthMeters: Double get() = if (cumulative.isEmpty()) 0.0 else cumulative.last()

    val isUsable: Boolean get() = points.size >= 2 && lengthMeters > 0

    fun distanceAt(fraction: Double): Double = fraction.coerceIn(0.0, 1.0) * lengthMeters

    /** Punto sobre la línea en la fracción indicada. */
    fun pointAt(fraction: Double): LatLng {
        if (!isUsable) return points.firstOrNull() ?: LatLng(0.0, 0.0)
        val (i, t) = locate(distanceAt(fraction))
        return lerp(points[i], points[i + 1], t)
    }

    /** Rumbo (grados desde el norte, 0..360) del tramo de calle en esa fracción. */
    fun bearingAt(fraction: Double): Double {
        if (!isUsable) return 0.0
        val (i, _) = locate(distanceAt(fraction))
        return bearing(points[i], points[i + 1])
    }

    /**
     * Fracción del punto de la línea más cercano a [point]. Si se conoce [hint] (por ejemplo, el progreso
     * anterior del bus), en rutas que pasan dos veces por la misma calle se prefiere el tramo cercano a él.
     */
    fun project(point: LatLng, hint: Double? = null): Double {
        if (!isUsable) return 0.0
        var best = 0.0
        var bestScore = Double.MAX_VALUE
        for (i in 0 until points.size - 1) {
            val a = points[i]
            val b = points[i + 1]
            val (t, dist) = closestOnSegment(point, a, b)
            val along = cumulative[i] + t * (cumulative[i + 1] - cumulative[i])
            val score = dist + if (hint != null) HINT_WEIGHT * abs(along - distanceAt(hint)) else 0.0
            if (score < bestScore) {
                bestScore = score
                best = along
            }
        }
        return best / lengthMeters
    }

    /** Puntos de la línea entre dos fracciones (incluye los extremos interpolados). */
    fun slice(from: Double, to: Double): List<LatLng> {
        if (!isUsable) return emptyList()
        val start = distanceAt(minOf(from, to))
        val end = distanceAt(maxOf(from, to))
        val (i0, t0) = locate(start)
        val (i1, t1) = locate(end)
        val out = ArrayList<LatLng>(i1 - i0 + 2)
        out += lerp(points[i0], points[i0 + 1], t0)
        for (i in i0 + 1..i1) out += points[i]
        out += lerp(points[i1], points[i1 + 1], t1)
        return out.zipWithNext().filter { (a, b) -> a != b }.map { it.first } + out.last()
    }

    /**
     * Marcas cada [spacingMeters] entre dos fracciones, desplazadas [phaseMeters] (para animarlas),
     * con el rumbo de la calle en cada una. Sirve para las flechas de sentido.
     */
    fun marks(from: Double, to: Double, spacingMeters: Double, phaseMeters: Double): List<Pair<LatLng, Double>> {
        if (!isUsable || spacingMeters <= 0 || to <= from) return emptyList()
        val start = distanceAt(from)
        val end = distanceAt(to)
        val out = mutableListOf<Pair<LatLng, Double>>()
        var d = start + (phaseMeters % spacingMeters + spacingMeters) % spacingMeters
        while (d < end && out.size < MAX_MARKS) {
            val f = d / lengthMeters
            out += pointAt(f) to bearingAt(f)
            d += spacingMeters
        }
        return out
    }

    private fun locate(distance: Double): Pair<Int, Double> {
        val d = distance.coerceIn(0.0, lengthMeters)
        var lo = 0
        var hi = cumulative.size - 1
        while (hi - lo > 1) {
            val mid = (lo + hi) / 2
            if (cumulative[mid] <= d) lo = mid else hi = mid
        }
        val seg = cumulative[lo + 1] - cumulative[lo]
        return lo to if (seg <= 0) 0.0 else ((d - cumulative[lo]) / seg).coerceIn(0.0, 1.0)
    }

    companion object {
        private const val EARTH_RADIUS = 6_371_008.8
        private const val HINT_WEIGHT = 0.1
        private const val MAX_MARKS = 60

        fun distanceMeters(a: LatLng, b: LatLng): Double {
            val (x, y) = toLocal(b, a)
            return sqrt(x * x + y * y)
        }

        fun bearing(a: LatLng, b: LatLng): Double {
            val (x, y) = toLocal(b, a)
            return (Math.toDegrees(atan2(x, y)) + 360) % 360
        }

        fun lerp(a: LatLng, b: LatLng, t: Double) = LatLng(a.lat + (b.lat - a.lat) * t, a.lng + (b.lng - a.lng) * t)

        /** Metros (este, norte) de [p] respecto a [origin]. */
        private fun toLocal(p: LatLng, origin: LatLng): Pair<Double, Double> {
            val x = Math.toRadians(p.lng - origin.lng) * cos(Math.toRadians((p.lat + origin.lat) / 2)) * EARTH_RADIUS
            val y = Math.toRadians(p.lat - origin.lat) * EARTH_RADIUS
            return x to y
        }

        /** Parámetro t (0..1) del punto del segmento AB más cercano a P y su distancia en metros. */
        private fun closestOnSegment(p: LatLng, a: LatLng, b: LatLng): Pair<Double, Double> {
            val (bx, by) = toLocal(b, a)
            val (px, py) = toLocal(p, a)
            val len2 = bx * bx + by * by
            val t = if (len2 == 0.0) 0.0 else ((px * bx + py * by) / len2).coerceIn(0.0, 1.0)
            val dx = px - t * bx
            val dy = py - t * by
            return t to sqrt(dx * dx + dy * dy)
        }
    }
}
