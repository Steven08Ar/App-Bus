package co.appbus.core.route

import co.appbus.core.api.LatLng

/** Parada ubicada a lo largo del trazado (progreso 0..1). */
data class StopOnRoute(val id: String, val name: String, val progress: Double)

/** Tramo en el que va un bus: de la parada anterior a la siguiente (cualquiera puede faltar en los extremos). */
data class Leg(val previous: StopOnRoute?, val next: StopOnRoute?) {
    /** Fracción donde empieza y termina el tramo sobre la ruta. */
    fun bounds(): Pair<Double, Double> = (previous?.progress ?: 0.0) to (next?.progress ?: 1.0)
}

object RouteTracking {

    /**
     * Ubica las paradas sobre el trazado. Usa el progreso del servidor si viene (campo `progress`) y, si no,
     * proyecta la parada sobre la línea, avanzando en orden para no confundir idas y vueltas por la misma calle.
     */
    fun stopsOnRoute(
        geometry: RouteGeometry,
        stops: List<Triple<String, String, LatLng>>,
        serverProgress: List<Double?> = emptyList(),
    ): List<StopOnRoute> {
        var last = 0.0
        return stops.mapIndexed { i, (id, name, position) ->
            val progress = serverProgress.getOrNull(i)?.takeIf { it in 0.0..1.0 }
                ?: geometry.project(position, hint = last).coerceAtLeast(last)
            last = progress
            StopOnRoute(id, name, progress)
        }
    }

    /**
     * Tramo para un bus en [progress]. Si el servidor indicó `previousStopId` y `nextStopId` y son coherentes
     * con el progreso, se usan; si no, se calcula: la última parada ya pasada y la primera por delante.
     */
    fun leg(
        stops: List<StopOnRoute>,
        progress: Double,
        previousStopId: String? = null,
        nextStopId: String? = null,
    ): Leg {
        if (stops.isEmpty()) return Leg(null, null)
        val byId = stops.associateBy { it.id }
        val serverPrev = previousStopId?.let(byId::get)
        val serverNext = nextStopId?.let(byId::get)
        if (serverPrev != null && serverNext != null &&
            serverPrev.progress <= progress + EPS && progress <= serverNext.progress + EPS
        ) {
            return Leg(serverPrev, serverNext)
        }
        val previous = stops.lastOrNull { it.progress <= progress + EPS }
        val next = stops.firstOrNull { it.progress > progress + EPS }
        return Leg(previous, next)
    }

    private const val EPS = 1e-6
}

/**
 * Anima el movimiento de los buses entre posiciones reales: cada bus se desliza por la calle
 * (interpolando el progreso sobre el trazado) en lugar de saltar en línea recta, y gira según su rumbo.
 * Sin Android: se prueba en la JVM y lo usa el mapa en cada cuadro.
 */
class BusMotion(
    private val minDurationMs: Long = 600,
    private val maxDurationMs: Long = 4_000,
) {
    /** Posición real recibida del servidor. */
    data class Target(
        val id: String,
        val position: LatLng,
        val geometry: RouteGeometry?,
        /** Progreso aproximado (el del servidor, si viene): solo orienta la proyección. */
        val progressHint: Double?,
        val headingDeg: Double?,
        /** Instante de la posición (ms, reloj del servidor), para estimar la duración del movimiento. */
        val atMs: Long,
    )

    /** Lo que se dibuja en un cuadro. */
    data class Frame(val id: String, val position: LatLng, val bearing: Double, val progress: Double?)

    private class Track(
        var fromPos: LatLng,
        var toPos: LatLng,
        var fromProgress: Double?,
        var toProgress: Double?,
        var geometry: RouteGeometry?,
        var startMs: Long,
        var durationMs: Long,
        var bearing: Double,
        var lastAtMs: Long,
    )

    private val tracks = LinkedHashMap<String, Track>()

    /** Registra las posiciones nuevas. Con [animate] en false, los buses saltan sin animación. */
    fun update(targets: List<Target>, nowMs: Long, animate: Boolean) {
        val ids = targets.map { it.id }.toSet()
        tracks.keys.retainAll(ids)
        for (t in targets) {
            val geometry = t.geometry?.takeIf { it.isUsable }
            val existing = tracks[t.id]
            if (existing != null && existing.lastAtMs == t.atMs && existing.toPos == t.position) continue
            val current = existing?.let { frameOf(t.id, it, nowMs) }
            val toProgress = geometry?.project(t.position, hint = current?.progress ?: t.progressHint)
            val fromProgress = current?.progress?.takeIf { geometry != null && existing.geometry === geometry }
            // Se anima por la calle solo si avanza un trecho razonable; un salto grande o hacia atrás se hace directo.
            val alongStreet = fromProgress != null && toProgress != null &&
                toProgress >= fromProgress && toProgress - fromProgress < MAX_ANIMATED_FRACTION
            val interval = if (existing != null) t.atMs - existing.lastAtMs else 0L
            val duration = if (!animate || current == null) 0L else interval.coerceIn(minDurationMs, maxDurationMs)
            val bearing = when {
                geometry != null && toProgress != null -> geometry.bearingAt(toProgress)
                t.headingDeg != null -> t.headingDeg
                current != null && current.position != t.position -> RouteGeometry.bearing(current.position, t.position)
                else -> existing?.bearing ?: 0.0
            }
            tracks[t.id] = Track(
                fromPos = current?.position ?: t.position,
                toPos = t.position.let { p -> if (geometry != null && toProgress != null) geometry.pointAt(toProgress) else p },
                fromProgress = if (alongStreet) fromProgress else null,
                toProgress = toProgress,
                geometry = geometry,
                startMs = nowMs,
                durationMs = duration,
                bearing = bearing,
                lastAtMs = t.atMs,
            )
        }
    }

    fun frame(nowMs: Long): List<Frame> = tracks.map { (id, track) -> frameOf(id, track, nowMs) }

    /** true mientras algún bus se está moviendo (para no pedir cuadros sin necesidad). */
    fun isAnimating(nowMs: Long): Boolean = tracks.values.any { nowMs - it.startMs < it.durationMs }

    private fun frameOf(id: String, t: Track, nowMs: Long): Frame {
        val k = if (t.durationMs <= 0) 1.0 else ((nowMs - t.startMs).toDouble() / t.durationMs).coerceIn(0.0, 1.0)
        val geometry = t.geometry
        val from = t.fromProgress
        val to = t.toProgress
        return if (geometry != null && from != null && to != null) {
            val p = from + (to - from) * k
            Frame(id, geometry.pointAt(p), if (k < 1.0 && to > from) geometry.bearingAt(p) else t.bearing, p)
        } else {
            // Salto directo (o sin trazado): se mueve en línea recta y el tramo ya es el del destino.
            Frame(id, RouteGeometry.lerp(t.fromPos, t.toPos, k), t.bearing, to)
        }
    }

    private companion object {
        const val MAX_ANIMATED_FRACTION = 0.25
    }
}
