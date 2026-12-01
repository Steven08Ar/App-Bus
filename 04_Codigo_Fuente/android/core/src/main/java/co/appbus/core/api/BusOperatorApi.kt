package co.appbus.core.api

import java.net.URLEncoder

/** Endpoints del perfil BUS (app del conductor). Comparte el [ApiClient] y la sesión con [AppBusApi]. */
class BusOperatorApi(val client: ApiClient) {

    suspend fun acceptConsent(consentType: String, version: String): Consent =
        client.post("/api/v1/me/consents", ConsentRequest(consentType, version), ConsentRequest.serializer(), Consent.serializer())

    suspend fun activeTrip(): BusActiveTripResponse =
        client.get("/api/v1/trips/active", BusActiveTripResponse.serializer())

    suspend fun startTrip(busId: String, routeId: String): Trip =
        client.post("/api/v1/trips/start", StartTripRequest(busId, routeId), StartTripRequest.serializer(), Trip.serializer())

    suspend fun endTrip(tripId: String, status: String = "FINALIZADO"): Trip =
        client.post("/api/v1/trips/${enc(tripId)}/end", EndTripRequest(status), EndTripRequest.serializer(), Trip.serializer())

    /** De 1 a [MAX_BATCH] posiciones; el servidor descarta las repetidas por `clientPointId`. */
    suspend fun sendPositions(tripId: String, positions: List<PositionPoint>): PositionBatchResponse {
        require(positions.size in 1..MAX_BATCH)
        return client.post(
            "/api/v1/trips/${enc(tripId)}/positions/batch",
            PositionBatchRequest(positions),
            PositionBatchRequest.serializer(),
            PositionBatchResponse.serializer(),
        )
    }

    suspend fun qrPublicKeys(): QrPublicKeysResponse =
        client.get("/api/v1/qr/public-keys", QrPublicKeysResponse.serializer())

    /** De 1 a [MAX_BATCH] abordajes; idempotente por `clientEventId`. */
    suspend fun sendBoardings(items: List<BoardingEvent>): BoardingBatchResponse {
        require(items.size in 1..MAX_BATCH)
        return client.post(
            "/api/v1/boardings/batch",
            BoardingBatchRequest(items),
            BoardingBatchRequest.serializer(),
            BoardingBatchResponse.serializer(),
        )
    }

    private fun enc(value: String) = URLEncoder.encode(value, "UTF-8")

    companion object {
        const val MAX_BATCH = 200
    }
}
