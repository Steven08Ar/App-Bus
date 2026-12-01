package co.appbus.core.realtime

import co.appbus.core.api.AppJson
import co.appbus.core.api.LatLng
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener

/** Posición difundida por el backend en `bus.position.updated` (sin datos del conductor). */
@Serializable
data class BusPositionUpdate(
    val tripId: String,
    val busId: String,
    val busCode: String? = null,
    val routeId: String,
    val position: LatLng,
    val snappedPosition: LatLng? = null,
    val speedMps: Double? = null,
    val headingDeg: Double? = null,
    val offRoute: Boolean = false,
    val lastPositionAt: String,
    val routeProgress: Double? = null,
    val previousStopId: String? = null,
    val nextStopId: String? = null,
)

sealed interface LiveEvent {
    data object Connected : LiveEvent
    data class Position(val update: BusPositionUpdate) : LiveEvent
    data class TripEnded(val tripId: String) : LiveEvent
    /** El servidor cerró la conexión por sesión inválida o caducada (código 4001). */
    data object Unauthorized : LiveEvent
}

/**
 * Conexión a `/ws`. Los clientes nativos se autentican con la cabecera Authorization
 * (nunca con el token en la URL). Al abrir, se suscribe a cada ruta (máximo 10).
 * El flujo termina cuando la conexión se cierra; quien lo usa decide si reconecta.
 */
class LiveBusSocket(
    baseUrl: String,
    private val http: OkHttpClient,
) {
    private val wsUrl = baseUrl.trimEnd('/')
        .replaceFirst("https://", "wss://")
        .replaceFirst("http://", "ws://") + "/ws"

    fun connect(accessToken: String, routeIds: Collection<String>): Flow<LiveEvent> = callbackFlow {
        val request = Request.Builder()
            .url(wsUrl)
            .header("Authorization", "Bearer $accessToken")
            .build()

        val listener = object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                routeIds.take(MAX_ROUTES).forEach { id ->
                    webSocket.send(message("route.subscribe", id))
                }
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                parse(text)?.let { trySend(it) }
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                if (code == CLOSE_UNAUTHORIZED) trySend(LiveEvent.Unauthorized)
                webSocket.close(1000, null)
                close()
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                close()
            }
        }

        val socket = http.newWebSocket(request, listener)
        awaitClose { socket.close(1000, "Cierre del cliente") }
    }

    companion object {
        const val MAX_ROUTES = 10
        const val CLOSE_UNAUTHORIZED = 4001

        private fun message(type: String, routeId: String): String =
            buildJsonObject {
                put("type", type)
                put("data", buildJsonObject { put("routeId", routeId) })
            }.toString()

        /** Traduce un mensaje del servidor; ignora los tipos que la app no usa. */
        fun parse(text: String): LiveEvent? = runCatching {
            val root = AppJson.parseToJsonElement(text).jsonObject
            val data = root["data"] as? JsonObject
            when (root["type"]?.jsonPrimitive?.contentOrNull) {
                "auth.ok" -> LiveEvent.Connected
                "bus.position.updated" ->
                    data?.let { LiveEvent.Position(AppJson.decodeFromJsonElement<BusPositionUpdate>(it)) }
                "trip.ended" ->
                    data?.get("tripId")?.jsonPrimitive?.contentOrNull?.let { LiveEvent.TripEnded(it) }
                else -> null
            }
        }.getOrNull()
    }
}
