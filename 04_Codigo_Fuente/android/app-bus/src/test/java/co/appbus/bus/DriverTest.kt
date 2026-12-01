package co.appbus.bus

import co.appbus.bus.domain.ConsentVersionProvider
import co.appbus.bus.domain.DriverRoute
import co.appbus.core.api.LatLng
import co.appbus.core.api.LineStringGeometry
import co.appbus.core.api.RouteDetail
import co.appbus.core.api.RouteStop
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ConsentVersionProviderTest {
    @Test
    fun `usa la version del servidor y la recuerda`() = runTest {
        var calls = 0
        val provider = ConsentVersionProvider(fetch = { calls++; "2026-12-v2" }, fallback = "0.1.0-borrador")
        assertEquals("2026-12-v2", provider.busLocation())
        assertEquals("2026-12-v2", provider.busLocation())
        assertEquals(1, calls)
    }

    @Test
    fun `sin servidor o sin el campo usa la compilada y vuelve a intentar despues`() = runTest {
        var answer: () -> String? = { throw java.io.IOException("sin red") }
        val provider = ConsentVersionProvider(fetch = { answer() }, fallback = "0.1.0-borrador")
        assertEquals("0.1.0-borrador", provider.busLocation())
        answer = { "  " }
        assertEquals("0.1.0-borrador", provider.busLocation())
        answer = { "2026-12-v2" }
        assertEquals("2026-12-v2", provider.busLocation())
    }
}

class DriverRouteTest {
    private fun stop(id: String, seq: Int, lat: Double, lng: Double) =
        RouteStop(stopId = id, sequence = seq, code = id, name = "Parada $id", location = LatLng(lat, lng))

    // Ruta inventada en «L»: norte y luego este.
    private val detail = RouteDetail(
        id = "r1",
        code = "R-01",
        name = "Ruta de prueba",
        geometry = LineStringGeometry("LineString", listOf(listOf(-73.12, 7.10), listOf(-73.12, 7.11), listOf(-73.11, 7.11))),
        stops = listOf(stop("C", 3, 7.11, -73.11), stop("A", 1, 7.10, -73.12), stop("B", 2, 7.11, -73.12)),
    )

    @Test
    fun `el conductor ve su tramo y la siguiente parada segun el GPS`() {
        val route = DriverRoute(detail)
        val leg = route.legAt(LatLng(7.105, -73.12005))!!
        assertEquals("A", leg.previous?.id)
        assertEquals("B", leg.next?.id)
        val later = route.legAt(LatLng(7.1101, -73.115))!!
        assertEquals("B", later.previous?.id)
        assertEquals("Parada C", later.next?.name)
    }

    @Test
    fun `sin trazado no hay tramo`() {
        val vacia = DriverRoute(detail.copy(geometry = LineStringGeometry("LineString", emptyList())))
        assertNull(vacia.legAt(LatLng(7.105, -73.12)))
    }
}
