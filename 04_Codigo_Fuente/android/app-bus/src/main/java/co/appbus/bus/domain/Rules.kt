package co.appbus.bus.domain

import co.appbus.core.api.Consent

object ConsentRules {
    const val BUS_LOCATION = "BUS_LOCATION"

    /** El conductor necesita el consentimiento BUS_LOCATION vigente y de la versión que exige el backend. */
    fun hasBusLocation(items: List<Consent>, version: String): Boolean =
        items.any { it.consentType == BUS_LOCATION && it.version == version && it.revokedAt == null }
}

object Validation {
    private val EMAIL = Regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")
    fun email(value: String) = value.trim().length <= 254 && EMAIL.matches(value.trim())
    fun password(value: String) = value.isNotEmpty()
}

/**
 * Evita leer el mismo QR varias veces seguidas mientras el estudiante sigue mostrándolo:
 * sin esto, la segunda lectura saldría en rojo por repetido justo después del verde.
 */
class ScanDebouncer(private val windowMs: Long = 10_000) {
    private val seen = LinkedHashMap<String, Long>()

    /** true si este texto se debe procesar ahora. */
    fun shouldProcess(text: String, nowMs: Long): Boolean {
        seen.entries.removeAll { nowMs - it.value > windowMs }
        if (text in seen) return false
        seen[text] = nowMs
        return true
    }
}

/**
 * Versión vigente del consentimiento BUS_LOCATION: la que publica el backend en
 * `GET /privacy/policy-version` y, si no responde o no la envía, la compilada en la app.
 * Solo se guarda la del servidor, para volver a intentarlo si se usó la de respaldo.
 */
class ConsentVersionProvider(
    private val fetch: suspend () -> String?,
    private val fallback: String,
) {
    private var fromServer: String? = null

    suspend fun busLocation(): String {
        fromServer?.let { return it }
        val remote = try {
            fetch()?.trim()?.takeIf { it.isNotEmpty() }
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (_: Exception) {
            null
        }
        fromServer = remote
        return remote ?: fallback
    }
}

/** Trazado y paradas de la ruta del viaje, para mostrar al conductor su tramo y la siguiente parada. */
class DriverRoute(detail: co.appbus.core.api.RouteDetail) {
    private val geometry = co.appbus.core.route.RouteGeometry(detail.geometry.coordinates.map { co.appbus.core.api.LatLng(it[1], it[0]) })
    private val stops = detail.stops.sortedBy { it.sequence }.let { ordered ->
        co.appbus.core.route.RouteTracking.stopsOnRoute(
            geometry,
            ordered.map { Triple(it.stopId, it.name, it.location) },
            ordered.map { it.progress },
        )
    }
    private var lastProgress: Double? = null

    /** Tramo en el que va el bus según la última posición del GPS, o null si no se puede ubicar. */
    fun legAt(position: co.appbus.core.api.LatLng): co.appbus.core.route.Leg? {
        if (!geometry.isUsable || stops.isEmpty()) return null
        val progress = geometry.project(position, lastProgress)
        lastProgress = progress
        return co.appbus.core.route.RouteTracking.leg(stops, progress)
    }
}
