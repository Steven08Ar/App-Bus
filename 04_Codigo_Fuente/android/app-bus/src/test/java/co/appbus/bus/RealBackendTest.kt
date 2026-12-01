package co.appbus.bus

import co.appbus.bus.domain.BoardingGuard
import co.appbus.bus.domain.BoardingUploader
import co.appbus.bus.domain.ConsentRules
import co.appbus.bus.domain.FlushResult
import co.appbus.bus.domain.GuardState
import co.appbus.bus.domain.InMemoryTextStorage
import co.appbus.bus.domain.JsonValueStore
import co.appbus.bus.domain.KeyRing
import co.appbus.bus.domain.PersistentQueue
import co.appbus.bus.domain.PositionSampler
import co.appbus.bus.domain.PositionUploader
import co.appbus.bus.domain.QrRejection
import co.appbus.bus.domain.QrVerifier
import co.appbus.bus.domain.QueuedPosition
import co.appbus.bus.domain.ScanOutcome
import co.appbus.bus.domain.ScanProcessor
import co.appbus.core.api.ApiClient
import co.appbus.core.api.ApiException
import co.appbus.core.api.AppBusApi
import co.appbus.core.api.BoardingEvent
import co.appbus.core.api.BusOperatorApi
import co.appbus.core.api.RegisterRequest
import co.appbus.core.session.InMemoryTokenStore
import java.util.UUID
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test

/**
 * Flujo completo del conductor contra un backend real, con datos inventados.
 * Se omite salvo que existan estas variables de entorno (nunca credenciales reales):
 * APPBUS_E2E_URL, APPBUS_E2E_BUS_EMAIL, APPBUS_E2E_BUS_PASSWORD y APPBUS_E2E_POLICY.
 */
class RealBackendTest {
    private val url = System.getenv("APPBUS_E2E_URL")

    private fun env(name: String): String = requireNotNull(System.getenv(name)) { "Falta $name" }

    /** Indica en qué paso falló, porque los errores del API no dicen qué llamada era. */
    private suspend fun <T> step(name: String, block: suspend () -> T): T = try {
        block()
    } catch (e: ApiException) {
        throw AssertionError("Paso «$name»: HTTP ${e.statusCode} ${e.message}", e)
    }

    @Test
    fun `flujo del conductor de punta a punta`() = runBlocking {
        assumeTrue("Sin backend de prueba configurado", !url.isNullOrBlank())

        // Un estudiante inventado obtiene su QR.
        val student = AppBusApi(ApiClient(env("APPBUS_E2E_URL"), InMemoryTokenStore()))
        step("registro del estudiante") { student.register(
            RegisterRequest(
                name = "Estudiante de Prueba",
                email = "estudiante-${UUID.randomUUID().toString().take(8)}@ejemplo.invalid",
                password = "Prueba-" + UUID.randomUUID(),
                acceptedPrivacyVersion = env("APPBUS_E2E_POLICY"),
            ),
        ) }
        val qrToken = step("QR del estudiante") { student.qrToken().qrToken }

        // El conductor inicia sesión, acepta el consentimiento y abre un viaje.
        val client = ApiClient(env("APPBUS_E2E_URL"), InMemoryTokenStore())
        val api = AppBusApi(client)
        val bus = BusOperatorApi(client)
        step("login del conductor") { api.login(env("APPBUS_E2E_BUS_EMAIL"), env("APPBUS_E2E_BUS_PASSWORD")) }
        assertEquals("BUS", api.me().role)
        val version = env("APPBUS_E2E_POLICY")
        step("consentimiento") {
            if (!ConsentRules.hasBusLocation(api.consents().items, version)) bus.acceptConsent("BUS_LOCATION", version)
        }
        assertTrue(ConsentRules.hasBusLocation(api.consents().items, version))

        var active = step("viaje activo") { bus.activeTrip() }
        active.activeTrip?.let { bus.endTrip(it.id) }
        active = bus.activeTrip()
        val chosenBus = active.availableBuses.first()
        val chosenRoute = active.availableRoutes.first()
        val trip = step("iniciar viaje") { bus.startTrip(chosenBus.id, chosenRoute.id) }
        assertEquals("EN_CURSO", trip.status)
        assertEquals(trip.id, bus.activeTrip().activeTrip?.id)

        // Claves públicas y verificación sin conexión del QR real.
        val ring = step("claves públicas") { KeyRing.from(bus.qrPublicKeys(), System.currentTimeMillis()) }
        val keys = JsonValueStore(InMemoryTextStorage(), KeyRing.serializer()).also { it.write(ring) }
        val boardings = PersistentQueue(InMemoryTextStorage(), BoardingEvent.serializer(), 100)
        val scanner = ScanProcessor(
            QrVerifier(),
            keys,
            BoardingGuard(JsonValueStore(InMemoryTextStorage(), GuardState.serializer())),
            boardings,
        )
        assertEquals(ScanOutcome.Accepted, scanner.process(qrToken, trip.id, online = false))
        assertEquals(ScanOutcome.Rejected(QrRejection.REPLAY), scanner.process(qrToken, trip.id, online = false))
        val second = step("segundo QR") { student.qrToken().qrToken }
        assertEquals(ScanOutcome.Rejected(QrRejection.ALREADY_BOARDED), scanner.process(second, trip.id, online = false))

        // Sincronización del abordaje: aceptado y, al reenviarlo, reconocido como repetido.
        val event = boardings.all().single()
        val uploader = BoardingUploader(bus, boardings)
        assertEquals(FlushResult.Done(1), uploader.flush())
        assertEquals(1, uploader.lastSummary.accepted)
        assertEquals("DUPLICATE_EVENT", bus.sendBoardings(listOf(event)).results.single().status)

        // Posiciones en una parada real de la ruta, enviadas por lote y repetidas (idempotentes).
        val stop = step("detalle de ruta") { api.route(chosenRoute.id).stops.first().location }
        val positions = PersistentQueue(InMemoryTextStorage(), QueuedPosition.serializer(), 100)
        val now = System.currentTimeMillis()
        val point = PositionSampler.toPoint(UUID.randomUUID().toString(), stop.lat, stop.lng, 8.0, 6.0, 90.0, now, ring.clockOffsetMs)!!
        positions.add(QueuedPosition(trip.id, point))
        assertEquals(FlushResult.Done(1), PositionUploader(bus, positions).flush())
        val repeated = bus.sendPositions(trip.id, listOf(point))
        assertEquals(1, repeated.duplicateCount)
        assertTrue(step("buses en vivo (visto por el estudiante)") { student.liveBuses(chosenRoute.id) }.items.any { it.tripId == trip.id })

        // Fin del viaje: luego las posiciones se rechazan y la app las descarta.
        assertEquals("FINALIZADO", bus.endTrip(trip.id).status)
        positions.add(QueuedPosition(trip.id, point.copy(clientPointId = UUID.randomUUID().toString())))
        assertEquals(FlushResult.TripClosed(trip.id), PositionUploader(bus, positions).flush())
        try {
            bus.endTrip(trip.id)
        } catch (e: ApiException) {
            assertEquals(409, e.statusCode)
        }
        api.logout()
        student.logout()
    }
}
