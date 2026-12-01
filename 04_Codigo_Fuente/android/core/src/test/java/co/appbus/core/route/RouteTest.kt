package co.appbus.core.route

import co.appbus.core.api.LatLng
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Trazado en «L» inventado: ~1,1 km al norte y luego ~1,1 km al este. */
private val A = LatLng(7.10, -73.12)
private val B = LatLng(7.11, -73.12)
private val C = LatLng(7.11, -73.11)
private val L = RouteGeometry(listOf(A, B, C))

class RouteGeometryTest {
    @Test
    fun `mide la longitud en metros y ubica puntos y rumbos sobre la calle`() {
        assertEquals(1112.0 + 1104.0, L.lengthMeters, 6.0)
        val firstLeg = 1112.0 / L.lengthMeters
        assertEquals(7.105, L.pointAt(firstLeg / 2).lat, 1e-4)
        assertEquals(-73.12, L.pointAt(firstLeg / 2).lng, 1e-9)
        assertEquals(0.0, L.bearingAt(0.1), 0.5)
        assertEquals(90.0, L.bearingAt(0.9), 0.5)
        assertEquals(C, L.pointAt(1.0))
    }

    @Test
    fun `proyecta un punto desviado sobre el trazado`() {
        val p = L.project(LatLng(7.105, -73.1201))
        assertEquals(0.5 * 1112.0 / L.lengthMeters, p, 0.005)
        assertEquals(1.0, L.project(LatLng(7.115, -73.10)), 1e-9)
    }

    @Test
    fun `en una ida y vuelta por la misma calle usa el progreso anterior para decidir`() {
        val ida = RouteGeometry(listOf(A, B, A))
        val enMedio = LatLng(7.105, -73.12)
        assertEquals(0.25, ida.project(enMedio, hint = 0.2), 0.01)
        assertEquals(0.75, ida.project(enMedio, hint = 0.8), 0.01)
    }

    @Test
    fun `recorta un tramo y reparte marcas desplazables`() {
        val tramo = L.slice(0.25, 0.75)
        assertEquals(L.pointAt(0.25), tramo.first())
        assertEquals(L.pointAt(0.75), tramo.last())
        assertTrue(B in tramo)
        val marcas = L.marks(0.0, 1.0, spacingMeters = 500.0, phaseMeters = 0.0)
        assertEquals(5, marcas.size)
        val desplazadas = L.marks(0.0, 1.0, spacingMeters = 500.0, phaseMeters = 100.0)
        assertEquals(100.0, RouteGeometry.distanceMeters(A, desplazadas.first().first), 1.0)
        assertTrue(L.marks(0.5, 0.4, 100.0, 0.0).isEmpty())
    }

    @Test
    fun `un trazado vacio o de un punto no falla`() {
        val vacio = RouteGeometry(emptyList())
        assertEquals(0.0, vacio.project(A), 0.0)
        assertTrue(vacio.slice(0.0, 1.0).isEmpty())
        assertEquals(A, RouteGeometry(listOf(A, A)).pointAt(0.5))
    }
}

class RouteTrackingTest {
    private val stops = listOf(
        StopOnRoute("s0", "Terminal", 0.0),
        StopOnRoute("s1", "Centro", 0.5),
        StopOnRoute("s2", "Campus", 1.0),
    )

    @Test
    fun `calcula la parada anterior y la siguiente segun el progreso`() {
        assertEquals(Leg(stops[0], stops[1]), RouteTracking.leg(stops, 0.3))
        assertEquals(Leg(stops[1], stops[2]), RouteTracking.leg(stops, 0.5))
        assertEquals(Leg(stops[2], null), RouteTracking.leg(stops, 1.0))
        assertEquals(0.5 to 1.0, RouteTracking.leg(stops, 0.7).bounds())
    }

    @Test
    fun `usa las paradas del servidor solo si son coherentes con el progreso`() {
        assertEquals(Leg(stops[0], stops[1]), RouteTracking.leg(stops, 0.3, "s0", "s1"))
        // Inconsistentes (el bus ya pasó s1): se calcula.
        assertEquals(Leg(stops[1], stops[2]), RouteTracking.leg(stops, 0.8, "s0", "s1"))
        assertEquals(Leg(null, null), RouteTracking.leg(emptyList(), 0.5))
    }

    @Test
    fun `ubica las paradas con el progreso del servidor o proyectandolas en orden`() {
        val paradas = listOf(Triple("a", "A", A), Triple("b", "B", B), Triple("c", "C", C))
        val proyectadas = RouteTracking.stopsOnRoute(L, paradas)
        assertEquals(0.0, proyectadas[0].progress, 1e-9)
        assertEquals(1112.0 / L.lengthMeters, proyectadas[1].progress, 0.003)
        assertEquals(1.0, proyectadas[2].progress, 1e-9)
        val delServidor = RouteTracking.stopsOnRoute(L, paradas, listOf(0.0, 0.42, null))
        assertEquals(0.42, delServidor[1].progress, 0.0)
        assertEquals(1.0, delServidor[2].progress, 1e-9)
    }
}

class BusMotionTest {
    private fun target(progress: Double, atMs: Long, geometry: RouteGeometry? = L, heading: Double? = null) =
        BusMotion.Target("bus", L.pointAt(progress), geometry, null, heading, atMs)

    @Test
    fun `el bus se desliza por la calle entre dos posiciones`() {
        val motion = BusMotion()
        motion.update(listOf(target(0.40, atMs = 0)), nowMs = 1_000, animate = true)
        motion.update(listOf(target(0.60, atMs = 2_000)), nowMs = 3_000, animate = true)
        assertTrue(motion.isAnimating(3_500))
        val mitad = motion.frame(4_000).single()
        assertEquals(0.50, mitad.progress!!, 0.002)
        // Va por el trazado: pasa por la esquina B en lugar de cortar en diagonal.
        assertEquals(0.0, RouteGeometry.distanceMeters(mitad.position, L.pointAt(mitad.progress)), 0.5)
        val fin = motion.frame(5_000).single()
        assertEquals(0.60, fin.progress!!, 0.002)
        assertEquals(90.0, fin.bearing, 0.5)
        assertTrue(!motion.isAnimating(5_001))
    }

    @Test
    fun `sin animaciones el bus salta directo`() {
        val motion = BusMotion()
        motion.update(listOf(target(0.40, atMs = 0)), nowMs = 0, animate = false)
        motion.update(listOf(target(0.60, atMs = 2_000)), nowMs = 2_000, animate = false)
        assertEquals(0.60, motion.frame(2_000).single().progress!!, 0.002)
        assertTrue(!motion.isAnimating(2_000))
    }

    @Test
    fun `un retroceso o un salto grande no se anima por la calle`() {
        val motion = BusMotion()
        motion.update(listOf(target(0.70, atMs = 0)), nowMs = 0, animate = true)
        motion.update(listOf(target(0.20, atMs = 2_000)), nowMs = 2_000, animate = true)
        // Va en línea recta hacia el destino y el tramo ya es el del destino.
        assertEquals(0.20, motion.frame(2_500).single().progress!!, 0.002)
    }

    @Test
    fun `sin trazado usa el rumbo del servidor y la linea recta, y olvida buses que ya no estan`() {
        val motion = BusMotion()
        motion.update(listOf(target(0.1, atMs = 0, geometry = null, heading = 45.0)), nowMs = 0, animate = true)
        val f = motion.frame(0).single()
        assertNull(f.progress)
        assertEquals(45.0, f.bearing, 0.0)
        motion.update(emptyList(), nowMs = 10, animate = true)
        assertTrue(motion.frame(10).isEmpty())
    }
}

class TrackingSceneTest {
    private val stops = listOf(StopOnRoute("s0", "Terminal", 0.0), StopOnRoute("s1", "Centro", 0.6), StopOnRoute("s2", "Campus", 1.0))

    @Test
    fun `parte el tramo actual en recorrido y pendiente alrededor del bus`() {
        val scene = TrackingScene.build(L, stops, progress = 0.3, zoom = 15.0, animate = false)
        assertEquals(Leg(stops[0], stops[1]), scene.leg)
        assertEquals(L.pointAt(0.0), scene.legLine.first())
        assertEquals(L.pointAt(0.6), scene.legLine.last())
        assertEquals(L.pointAt(0.3), scene.doneLine.last())
        assertEquals(L.pointAt(0.3), scene.aheadLine.first())
        assertEquals(L.pointAt(0.6), scene.aheadLine.last())
        // Flechas solo por delante del bus, con el rumbo de la calle.
        assertTrue(scene.arrows.isNotEmpty())
        assertTrue(scene.arrows.all { L.project(it.first) in 0.3..0.6 })
    }

    @Test
    fun `las flechas avanzan con el tiempo y quedan quietas sin animaciones`() {
        val t0 = TrackingScene.build(L, stops, 0.3, zoom = 15.0, nowMs = 0, animate = true).arrows.first().first
        val t1 = TrackingScene.build(L, stops, 0.3, zoom = 15.0, nowMs = 700, animate = true).arrows.first().first
        val quieta1 = TrackingScene.build(L, stops, 0.3, zoom = 15.0, nowMs = 0, animate = false).arrows.first().first
        val quieta2 = TrackingScene.build(L, stops, 0.3, zoom = 15.0, nowMs = 700, animate = false).arrows.first().first
        assertEquals(35.0, RouteGeometry.distanceMeters(t0, t1), 1.0)
        assertEquals(quieta1, quieta2)
    }

    @Test
    fun `el espaciado de las flechas se adapta al zoom`() {
        assertEquals(70.0, TrackingScene.arrowSpacingMeters(15.0), 1e-9)
        assertEquals(140.0, TrackingScene.arrowSpacingMeters(14.0), 1e-9)
        assertEquals(20.0, TrackingScene.arrowSpacingMeters(20.0), 1e-9)
    }

    @Test
    fun `al final de la ruta no hay parte pendiente`() {
        val scene = TrackingScene.build(L, stops, progress = 1.0, animate = false)
        assertNull(scene.leg.next)
        assertTrue(scene.aheadLine.isEmpty())
        assertTrue(scene.arrows.isEmpty())
    }
}
