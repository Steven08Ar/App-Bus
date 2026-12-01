package co.appbus.bus.domain

import co.appbus.core.api.ApiException
import co.appbus.core.api.BoardingEvent
import co.appbus.core.api.BusOperatorApi
import co.appbus.core.api.NetworkException
import co.appbus.core.api.PositionPoint
import kotlinx.serialization.Serializable

@Serializable
data class QueuedPosition(val tripId: String, val point: PositionPoint)

/** Resultado de un intento de envío. */
sealed interface FlushResult {
    /** Se enviaron [sent] elementos (o no había nada). */
    data class Done(val sent: Int) : FlushResult
    /** Sin red, servidor saturado o caído: se reintentará más tarde sin perder nada. */
    data object RetryLater : FlushResult
    /** El viaje ya no admite posiciones (cerrado, ajeno o inexistente): se descartaron. */
    data class TripClosed(val tripId: String) : FlushResult
    /** La sesión caducó: la cola se conserva para cuando vuelva a iniciar sesión. */
    data object SessionLost : FlushResult
}

/**
 * Convierte una lectura del GPS en un punto del contrato (§5.4). Descarta las lecturas
 * imprecisas que el servidor no usaría y ajusta la hora al reloj del servidor.
 */
object PositionSampler {
    const val MAX_ACCURACY_METERS = 150.0
    private const val MAX_SPEED_MPS = 40.0

    fun toPoint(
        id: String,
        lat: Double,
        lng: Double,
        accuracyMeters: Double?,
        speedMps: Double?,
        headingDeg: Double?,
        recordedAtLocalMs: Long,
        clockOffsetMs: Long,
    ): PositionPoint? {
        if (lat !in -90.0..90.0 || lng !in -180.0..180.0 || lat.isNaN() || lng.isNaN()) return null
        if (accuracyMeters != null && (accuracyMeters.isNaN() || accuracyMeters > MAX_ACCURACY_METERS)) return null
        return PositionPoint(
            clientPointId = id,
            lat = lat,
            lng = lng,
            speedMps = speedMps?.takeUnless { it.isNaN() }?.coerceIn(0.0, MAX_SPEED_MPS),
            headingDeg = headingDeg?.takeUnless { it.isNaN() }?.let { ((it % 360) + 360) % 360 },
            accuracyMeters = accuracyMeters?.coerceAtLeast(0.0),
            recordedAt = IsoUtc.format(recordedAtLocalMs + clockOffsetMs),
        )
    }
}

/** Vacía la cola de posiciones con `POST /trips/:tripId/positions/batch` (idempotente por `clientPointId`). */
class PositionUploader(
    private val api: BusOperatorApi,
    private val queue: PersistentQueue<QueuedPosition>,
) {
    suspend fun flush(): FlushResult {
        var sent = 0
        while (true) {
            val head = queue.peek(BusOperatorApi.MAX_BATCH)
            if (head.isEmpty()) return FlushResult.Done(sent)
            val tripId = head.first().tripId
            val batch = head.takeWhile { it.tripId == tripId }
            val ids = batch.map { it.point.clientPointId }.toSet()
            try {
                api.sendPositions(tripId, batch.map { it.point })
            } catch (e: NetworkException) {
                return FlushResult.RetryLater
            } catch (e: ApiException) {
                when {
                    e.isUnauthorized -> return FlushResult.SessionLost
                    // Viaje cerrado (409), ajeno (403) o inexistente (404): no tiene sentido reintentar.
                    e.statusCode == 403 || e.statusCode == 404 || e.statusCode == 409 -> {
                        queue.removeIf { it.tripId == tripId }
                        return FlushResult.TripClosed(tripId)
                    }
                    // Lote mal formado: se descarta para que no bloquee la cola para siempre.
                    e.statusCode == 400 -> {
                        queue.removeIf { it.point.clientPointId in ids }
                        continue
                    }
                    else -> return FlushResult.RetryLater
                }
            }
            queue.removeIf { it.point.clientPointId in ids }
            sent += batch.size
        }
    }
}

/** Totales de la última sincronización de abordajes (sin datos de las personas). */
data class BoardingSyncSummary(val accepted: Int = 0, val duplicates: Int = 0, val rejected: Int = 0)

/**
 * Envía los abordajes con `POST /boardings/batch`. Cada evento lleva su `clientEventId`, así que
 * reenviar un lote tras un corte no duplica nada. Un evento sale de la cola solo cuando el servidor
 * lo ha procesado (aceptado, repetido o rechazado).
 */
class BoardingUploader(
    private val api: BusOperatorApi,
    private val queue: PersistentQueue<BoardingEvent>,
) {
    var lastSummary = BoardingSyncSummary()
        private set

    suspend fun flush(): FlushResult {
        var sent = 0
        var summary = BoardingSyncSummary()
        while (true) {
            val batch = queue.peek(BusOperatorApi.MAX_BATCH)
            if (batch.isEmpty()) break
            when (val outcome = send(batch)) {
                is Outcome.Processed -> {
                    val done = outcome.results.keys
                    if (done.isEmpty()) return FlushResult.RetryLater
                    queue.removeIf { it.clientEventId in done }
                    sent += done.size
                    summary = summary.plus(outcome.results.values)
                }
                Outcome.Retry -> {
                    lastSummary = summary
                    return FlushResult.RetryLater
                }
                Outcome.Session -> {
                    lastSummary = summary
                    return FlushResult.SessionLost
                }
                Outcome.BadBatch -> {
                    if (batch.size == 1) {
                        // Un evento que el servidor no acepta ni siquiera como estructura: se descarta.
                        queue.removeIf { it.clientEventId == batch.single().clientEventId }
                        summary = summary.copy(rejected = summary.rejected + 1)
                    } else {
                        // Se envían de uno en uno para aislar el evento problemático.
                        for (event in batch) {
                            when (val single = send(listOf(event))) {
                                is Outcome.Processed -> {
                                    queue.removeIf { it.clientEventId in single.results.keys }
                                    sent += single.results.size
                                    summary = summary.plus(single.results.values)
                                }
                                Outcome.BadBatch -> {
                                    queue.removeIf { it.clientEventId == event.clientEventId }
                                    summary = summary.copy(rejected = summary.rejected + 1)
                                }
                                Outcome.Retry -> {
                                    lastSummary = summary
                                    return FlushResult.RetryLater
                                }
                                Outcome.Session -> {
                                    lastSummary = summary
                                    return FlushResult.SessionLost
                                }
                            }
                        }
                    }
                }
            }
        }
        lastSummary = summary
        return FlushResult.Done(sent)
    }

    private sealed interface Outcome {
        data class Processed(val results: Map<String, String>) : Outcome
        data object Retry : Outcome
        data object Session : Outcome
        data object BadBatch : Outcome
    }

    private suspend fun send(batch: List<BoardingEvent>): Outcome = try {
        val response = api.sendBoardings(batch)
        val wanted = batch.map { it.clientEventId }.toSet()
        Outcome.Processed(response.results.filter { it.clientEventId in wanted }.associate { it.clientEventId to it.status })
    } catch (e: NetworkException) {
        Outcome.Retry
    } catch (e: ApiException) {
        when {
            e.isUnauthorized -> Outcome.Session
            e.statusCode == 400 -> Outcome.BadBatch
            else -> Outcome.Retry // 403, 429, 503 (QR desactivado) o 5xx: se conserva.
        }
    }

    private fun BoardingSyncSummary.plus(statuses: Collection<String>) = BoardingSyncSummary(
        accepted = accepted + statuses.count { it == "ACCEPTED" },
        duplicates = duplicates + statuses.count { it == "DUPLICATE_EVENT" },
        rejected = rejected + statuses.count { it.startsWith("REJECTED") },
    )
}
