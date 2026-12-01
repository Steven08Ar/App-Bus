package co.appbus.core.route

import co.appbus.core.api.LatLng
import kotlin.math.pow

/** Lo que se dibuja para el bus seguido: tramo actual partido en recorrido y pendiente, flechas y parada siguiente. */
data class TrackingScene(
    val leg: Leg,
    /** Tramo completo (parada anterior → siguiente), para el borde del «subrayado». */
    val legLine: List<LatLng>,
    /** De la parada anterior al bus. */
    val doneLine: List<LatLng>,
    /** Del bus a la parada siguiente (la parte más brillante). */
    val aheadLine: List<LatLng>,
    /** Flechas de sentido sobre la parte pendiente: posición y rumbo. */
    val arrows: List<Pair<LatLng, Double>>,
) {
    companion object {
        /** Velocidad a la que avanzan las flechas, en pantallas: un espaciado cada [ARROW_CYCLE_MS]. */
        const val ARROW_CYCLE_MS = 1_400L

        /**
         * Construye la escena para un bus en [progress]. Las flechas se separan según el zoom para verse
         * igual de densas en pantalla, y se desplazan con [nowMs] si [animate] es true.
         */
        fun build(
            geometry: RouteGeometry,
            stops: List<StopOnRoute>,
            progress: Double,
            previousStopId: String? = null,
            nextStopId: String? = null,
            zoom: Double = 14.0,
            nowMs: Long = 0,
            animate: Boolean = true,
        ): TrackingScene {
            val leg = RouteTracking.leg(stops, progress, previousStopId, nextStopId)
            val (from, to) = leg.bounds()
            val bus = progress.coerceIn(from, to)
            val spacing = arrowSpacingMeters(zoom)
            val phase = if (animate) (nowMs % ARROW_CYCLE_MS).toDouble() / ARROW_CYCLE_MS * spacing else 0.0
            return TrackingScene(
                leg = leg,
                legLine = geometry.slice(from, to),
                doneLine = if (bus > from) geometry.slice(from, bus) else emptyList(),
                aheadLine = if (to > bus) geometry.slice(bus, to) else emptyList(),
                arrows = geometry.marks(bus, to, spacing, phase),
            )
        }

        /** ~70 px en pantalla a cualquier zoom (a zoom 15, unos 70 m). */
        fun arrowSpacingMeters(zoom: Double): Double = (70.0 * 2.0.pow(15.0 - zoom)).coerceIn(20.0, 2_000.0)
    }
}
