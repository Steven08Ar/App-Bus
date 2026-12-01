package co.appbus.bus.domain

import co.appbus.core.api.BoardingEvent
import kotlinx.serialization.Serializable

/** Viaje en curso guardado en el teléfono, para retomar el envío si el sistema reinicia el servicio. */
@Serializable
data class CurrentTrip(
    val tripId: String,
    val busCode: String,
    val routeId: String,
    val routeCode: String? = null,
)

sealed interface ScanOutcome {
    data object Accepted : ScanOutcome
    data class Rejected(val reason: QrRejection) : ScanOutcome
}

/**
 * Lo que pasa al leer un QR: verificación sin conexión, reglas locales y, si es válido,
 * el abordaje queda en la cola para sincronizarlo con el servidor.
 */
class ScanProcessor(
    private val verifier: QrVerifier,
    private val keys: JsonValueStore<KeyRing>,
    private val guard: BoardingGuard,
    private val boardings: PersistentQueue<BoardingEvent>,
    private val ids: IdGenerator = IdGenerator.Random,
    private val clock: () -> Long = System::currentTimeMillis,
) {
    suspend fun process(token: String, tripId: String?, online: Boolean): ScanOutcome {
        if (tripId == null) return ScanOutcome.Rejected(QrRejection.NO_TRIP)
        val keyRing = keys.read()
        val localNow = clock()
        val valid = when (val check = verifier.verify(token, keyRing, localNow)) {
            is QrCheck.Invalid -> return ScanOutcome.Rejected(check.reason)
            is QrCheck.Valid -> check
        }
        // keyRing no es nulo aquí: sin claves la verificación ya habría fallado.
        val serverNow = keyRing!!.serverNow(localNow)
        guard.admit(tripId, valid, serverNow, keyRing.skewSeconds)?.let { return ScanOutcome.Rejected(it) }
        boardings.add(
            BoardingEvent(
                clientEventId = ids.next(),
                tripId = tripId,
                qrToken = token.trim(),
                scannedAt = IsoUtc.format(serverNow),
                wasOffline = !online,
            ),
        )
        return ScanOutcome.Accepted
    }
}
