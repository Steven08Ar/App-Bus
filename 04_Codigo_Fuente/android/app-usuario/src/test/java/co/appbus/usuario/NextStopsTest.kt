package co.appbus.usuario

import co.appbus.core.api.LatLng
import co.appbus.core.api.LineStringGeometry
import co.appbus.core.api.LiveBus
import co.appbus.core.api.RouteDetail
import co.appbus.core.api.RouteStop
import co.appbus.core.realtime.BusPositionUpdate
import co.appbus.usuario.domain.LiveBuses
import co.appbus.usuario.domain.NextStops
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class NextStopsTest {
    private fun stop(id: String, seq: Int, lat: Double, lng: Double, progress: Double? = null) =
        RouteStop(stopId = id, sequence = seq, code = id, name = "Parada $id", location = LatLng(lat, lng), progress = progress)

    // Ruta inventada en «L»: ~1,1 km al norte y luego ~1,1 km al este.
    private val route = RouteDetail(
        id = "r1",
        code = "R-01",
        name = "Ruta de prueba",
        geometry = LineStringGeometry("LineString", listOf(listOf(-73.12, 7.10), listOf(-73.12, 7.11), listOf(-73.11, 7.11))),
        stops = listOf(stop("A", 1, 7.10, -73.12), stop("B", 2, 7.11, -73.12), stop("C", 3, 7.11, -73.11)),
    )

    private fun live(lat: Double, lng: Double, next: String? = null, prev: String? = null, progress: Double? = null) = LiveBus(
        tripId = "t1",
        busId = "b1",
        busCode = "BUS-01",
        routeId = "r1",
        position = LatLng(lat, lng),
        lastPositionAt = "2026-12-01T12:00:00Z",
        routeProgress = progress,
        previousStopId = prev,
        nextStopId = next,
    )

    @Test
    fun `calcula la proxima parada proyectando el bus sobre la ruta`() {
        val buses = LiveBuses.fromSnapshot(listOf(live(7.105, -73.12)))
        assertEquals("Parada B", NextStops(listOf(route)).forBus(buses.getValue("t1"))?.name)
        val ahead = LiveBuses.fromSnapshot(listOf(live(7.11, -73.115)))
        assertEquals("C", NextStops(listOf(route)).forBus(ahead.getValue("t1"))?.id)
    }

    @Test
    fun `usa la parada siguiente del servidor si es coherente`() {
        val buses = LiveBuses.fromSnapshot(listOf(live(7.105, -73.12, next = "B", prev = "A", progress = 0.25)))
        val bus = buses.getValue("t1")
        assertEquals(0.25, bus.progressHint!!, 0.0)
        assertEquals("B", NextStops(listOf(route)).forBus(bus)?.id)
    }

    @Test
    fun `los campos nuevos del WebSocket llegan al estado del bus`() {
        val update = BusPositionUpdate(
            tripId = "t1",
            busId = "b1",
            busCode = "BUS-01",
            routeId = "r1",
            position = LatLng(7.11, -73.115),
            headingDeg = 90.0,
            lastPositionAt = "2026-12-01T12:00:05Z",
            routeProgress = 0.75,
            previousStopId = "B",
            nextStopId = "C",
        )
        val bus = LiveBuses.apply(emptyMap(), update).getValue("t1")
        assertEquals("C", bus.nextStopId)
        assertEquals(90.0, bus.headingDeg!!, 0.0)
        assertEquals("C", NextStops(listOf(route)).forBus(bus)?.id)
    }

    @Test
    fun `sin la ruta cargada no inventa la parada`() {
        val bus = LiveBuses.fromSnapshot(listOf(live(7.105, -73.12))).getValue("t1")
        assertNull(NextStops(emptyList()).forBus(bus))
    }
}
