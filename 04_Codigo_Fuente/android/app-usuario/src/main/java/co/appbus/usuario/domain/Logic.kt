package co.appbus.usuario.domain

import co.appbus.core.api.LatLng
import co.appbus.core.api.LiveBus
import co.appbus.core.realtime.BusPositionUpdate
import co.appbus.core.api.RouteDetail
import co.appbus.core.route.RouteGeometry
import co.appbus.core.route.RouteTracking
import co.appbus.core.route.StopOnRoute
import java.time.Instant

/** Cuándo renovar el código QR: unos segundos antes de que caduque. */
object QrSchedule {
    const val RENEW_BEFORE_SECONDS = 5L
    /** Espera tras un 429 si el servidor no indica otra (el límite es por minuto). */
    const val RATE_LIMIT_WAIT_SECONDS = 15L

    fun secondsLeft(expiresAt: String, nowMs: Long): Long =
        ((Instant.parse(expiresAt).toEpochMilli() - nowMs) / 1000).coerceAtLeast(0)

    fun shouldRenew(expiresAt: String, nowMs: Long): Boolean =
        secondsLeft(expiresAt, nowMs) <= RENEW_BEFORE_SECONDS
}

/** Estado de un bus en el mapa. */
data class BusState(
    val tripId: String,
    val busCode: String,
    val routeId: String,
    val position: LatLng,
    val lastPositionAtMs: Long,
    val progressHint: Double? = null,
    val headingDeg: Double? = null,
    val previousStopId: String? = null,
    val nextStopId: String? = null,
)

/**
 * Combina la foto inicial (`GET /buses/live`) con las actualizaciones del WebSocket.
 * Un bus está desactualizado si su última posición tiene más de [staleSeconds].
 */
object LiveBuses {
    fun fromSnapshot(items: List<LiveBus>): Map<String, BusState> =
        items.associate {
            it.tripId to BusState(
                tripId = it.tripId,
                busCode = it.busCode,
                routeId = it.routeId,
                position = it.snappedPosition ?: it.position,
                lastPositionAtMs = Instant.parse(it.lastPositionAt).toEpochMilli(),
                progressHint = it.routeProgress,
                headingDeg = it.headingDeg,
                previousStopId = it.previousStopId,
                nextStopId = it.nextStopId,
            )
        }

    fun apply(current: Map<String, BusState>, update: BusPositionUpdate): Map<String, BusState> {
        val atMs = Instant.parse(update.lastPositionAt).toEpochMilli()
        val previous = current[update.tripId]
        // Las posiciones pueden llegar desordenadas: nunca retroceder en el tiempo.
        if (previous != null && previous.lastPositionAtMs > atMs) return current
        return current + (update.tripId to BusState(
            tripId = update.tripId,
            busCode = update.busCode ?: previous?.busCode ?: "",
            routeId = update.routeId,
            position = update.snappedPosition ?: update.position,
            lastPositionAtMs = atMs,
            progressHint = update.routeProgress,
            headingDeg = update.headingDeg,
            previousStopId = update.previousStopId,
            nextStopId = update.nextStopId,
        ))
    }

    fun remove(current: Map<String, BusState>, tripId: String): Map<String, BusState> = current - tripId

    fun isStale(bus: BusState, nowMs: Long, staleSeconds: Int): Boolean =
        nowMs - bus.lastPositionAtMs > staleSeconds * 1000L
}

/**
 * Siguiente parada de cada bus, para la lista accesible ("próxima parada: X"). Usa los trazados de las rutas
 * y, si el backend los envía, el progreso de las paradas y la parada siguiente.
 */
class NextStops(routes: List<RouteDetail>) {
    private val geometries = routes.associate { r ->
        r.id to RouteGeometry(r.geometry.coordinates.map { LatLng(it[1], it[0]) })
    }
    private val stops = routes.associate { r ->
        r.id to RouteTracking.stopsOnRoute(
            geometries.getValue(r.id),
            r.stops.sortedBy { it.sequence }.map { Triple(it.stopId, it.name, it.location) },
            r.stops.sortedBy { it.sequence }.map { it.progress },
        )
    }

    fun forBus(bus: BusState): StopOnRoute? {
        val geometry = geometries[bus.routeId]?.takeIf { it.isUsable } ?: return null
        val routeStops = stops[bus.routeId].orEmpty()
        val progress = geometry.project(bus.position, bus.progressHint)
        return RouteTracking.leg(routeStops, progress, bus.previousStopId, bus.nextStopId).next
    }
}

/** Validaciones de formularios (las mismas reglas que el backend). */
object Validation {
    private val EMAIL = Regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$")

    fun isValidEmail(value: String) = EMAIL.matches(value.trim())
    fun isValidName(value: String) = value.trim().length in 2..120
    fun isValidPassword(value: String) = value.length in 8..128
}
