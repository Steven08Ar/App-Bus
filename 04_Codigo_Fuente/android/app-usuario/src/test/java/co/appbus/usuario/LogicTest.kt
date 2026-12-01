package co.appbus.usuario

import co.appbus.core.api.LatLng
import co.appbus.core.api.LiveBus
import co.appbus.core.realtime.BusPositionUpdate
import co.appbus.usuario.domain.LiveBuses
import co.appbus.usuario.domain.QrSchedule
import co.appbus.usuario.domain.Validation
import java.time.Instant
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LogicTest {
    private val t0 = Instant.parse("2026-11-30T12:00:00Z").toEpochMilli()

    @Test
    fun `el QR se renueva cinco segundos antes de caducar`() {
        val expiresAt = "2026-11-30T12:01:00Z"
        assertEquals(60, QrSchedule.secondsLeft(expiresAt, t0))
        assertFalse(QrSchedule.shouldRenew(expiresAt, t0 + 54_000))
        assertTrue(QrSchedule.shouldRenew(expiresAt, t0 + 55_000))
        assertEquals(0, QrSchedule.secondsLeft(expiresAt, t0 + 120_000))
    }

    private fun update(trip: String, at: String, lat: Double) =
        BusPositionUpdate(trip, "b-$trip", "BUS-$trip", "r1", LatLng(lat, -73.1), lastPositionAt = at)

    @Test
    fun `combina la foto inicial con las actualizaciones en vivo`() {
        val snapshot = LiveBuses.fromSnapshot(
            listOf(
                LiveBus("t1", "b1", "BUS-01", "r1", position = LatLng(7.0, -73.0),
                    snappedPosition = LatLng(7.01, -73.0), lastPositionAt = "2026-11-30T12:00:00Z"),
            ),
        )
        // Usa la posición ajustada a la ruta cuando existe.
        assertEquals(7.01, snapshot.getValue("t1").position.lat, 0.0)

        val moved = LiveBuses.apply(snapshot, update("t1", "2026-11-30T12:00:05Z", 7.05))
        assertEquals(7.05, moved.getValue("t1").position.lat, 0.0)
        assertEquals("BUS-t1", moved.getValue("t1").busCode)

        val withNew = LiveBuses.apply(moved, update("t2", "2026-11-30T12:00:06Z", 7.2))
        assertEquals(setOf("t1", "t2"), withNew.keys)
        assertEquals(setOf("t2"), LiveBuses.remove(withNew, "t1").keys)
    }

    @Test
    fun `una posicion antigua que llega tarde no hace retroceder al bus`() {
        val current = LiveBuses.apply(emptyMap(), update("t1", "2026-11-30T12:00:10Z", 7.10))
        val late = LiveBuses.apply(current, update("t1", "2026-11-30T12:00:05Z", 7.05))
        assertEquals(7.10, late.getValue("t1").position.lat, 0.0)
    }

    @Test
    fun `un bus queda desactualizado tras el umbral`() {
        val bus = LiveBuses.apply(emptyMap(), update("t1", "2026-11-30T12:00:00Z", 7.0)).getValue("t1")
        assertFalse(LiveBuses.isStale(bus, t0 + 120_000, 120))
        assertTrue(LiveBuses.isStale(bus, t0 + 120_001, 120))
    }

    @Test
    fun `valida los formularios con las reglas del backend`() {
        assertTrue(Validation.isValidEmail("persona@ejemplo.invalid"))
        assertFalse(Validation.isValidEmail("persona@"))
        assertFalse(Validation.isValidName("A"))
        assertTrue(Validation.isValidName("Ana"))
        assertFalse(Validation.isValidPassword("corta"))
        assertTrue(Validation.isValidPassword("ClaveDePrueba1"))
        assertFalse(Validation.isValidPassword("x".repeat(129)))
    }
}
