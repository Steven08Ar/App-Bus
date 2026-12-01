package co.appbus.core.api

import kotlinx.serialization.Serializable

// Modelos del perfil BUS (02_Documentacion/API.md, sección 5).

// ---------------------------------------------------------------- consentimiento

@Serializable
data class ConsentRequest(val consentType: String, val version: String)

// ---------------------------------------------------------------- viajes

@Serializable
data class ActiveTrip(
    val id: String,
    val busId: String,
    val busCode: String,
    val plate: String? = null,
    val routeId: String,
    val routeCode: String? = null,
    val status: String,
    val startedAt: String,
)

@Serializable
data class AvailableBus(val id: String, val code: String, val plate: String? = null, val capacity: Int? = null)

@Serializable
data class AvailableRoute(val id: String, val code: String, val name: String)

/** Respuesta de `GET /trips/active` para el perfil BUS. */
@Serializable
data class BusActiveTripResponse(
    val activeTrip: ActiveTrip? = null,
    val availableBuses: List<AvailableBus> = emptyList(),
    val availableRoutes: List<AvailableRoute> = emptyList(),
)

@Serializable
data class StartTripRequest(val busId: String, val routeId: String)

@Serializable
data class EndTripRequest(val status: String = "FINALIZADO")

@Serializable
data class Trip(
    val id: String,
    val busId: String,
    val routeId: String,
    val status: String,
    val startedAt: String,
    val endedAt: String? = null,
)

// ---------------------------------------------------------------- posiciones

@Serializable
data class PositionPoint(
    val clientPointId: String,
    val lat: Double,
    val lng: Double,
    val speedMps: Double? = null,
    val headingDeg: Double? = null,
    val accuracyMeters: Double? = null,
    val recordedAt: String,
    val source: String = "PHONE",
)

@Serializable
data class PositionBatchRequest(val positions: List<PositionPoint>)

@Serializable
data class PositionBatchResponse(
    val tripId: String,
    val acceptedCount: Int,
    val duplicateCount: Int = 0,
    val rejectedCount: Int = 0,
)

// ---------------------------------------------------------------- QR y abordajes

@Serializable
data class QrPublicKey(
    val kid: String,
    val algorithm: String,
    val publicKeyRawB64Url: String,
    val status: String,
    val activatedAt: String? = null,
    val verifyUntil: String? = null,
)

@Serializable
data class QrPublicKeysResponse(
    val serverTime: String,
    val clockSkewToleranceSeconds: Int = 15,
    val offlineMaxSyncHours: Int = 72,
    val keys: List<QrPublicKey>,
)

@Serializable
data class BoardingEvent(
    val clientEventId: String,
    val tripId: String,
    val qrToken: String,
    val scannedAt: String,
    val stopId: String? = null,
    val wasOffline: Boolean = false,
)

@Serializable
data class BoardingBatchRequest(val items: List<BoardingEvent>)

@Serializable
data class BoardingResult(
    val clientEventId: String,
    val status: String,
    val boardingId: String? = null,
    val reason: String? = null,
)

@Serializable
data class BoardingBatchResponse(
    val processed: Int,
    val accepted: Int,
    val duplicates: Int,
    val rejected: Int,
    val results: List<BoardingResult>,
)
