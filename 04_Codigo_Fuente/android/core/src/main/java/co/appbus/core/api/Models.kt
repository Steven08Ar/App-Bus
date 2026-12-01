package co.appbus.core.api

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/** JSON del contrato: tolera campos nuevos del backend sin romper la app. */
val AppJson: Json = Json {
    ignoreUnknownKeys = true
    explicitNulls = false
    encodeDefaults = true
}

@Serializable
data class LatLng(val lat: Double, val lng: Double)

// ---------------------------------------------------------------- cuentas

@Serializable
data class UserProfile(
    val id: String,
    val name: String,
    val email: String,
    val role: String,
    val isActive: Boolean = true,
)

@Serializable
data class AuthResponse(
    val accessToken: String,
    val refreshToken: String,
    val expiresIn: Long,
    val user: UserProfile? = null,
)

@Serializable
data class RegisterRequest(
    val name: String,
    val email: String,
    val password: String,
    val acceptedPrivacyVersion: String,
)

@Serializable
data class LoginRequest(val email: String, val password: String)

@Serializable
data class RefreshRequest(val refreshToken: String)

@Serializable
data class LogoutRequest(val refreshToken: String? = null, val allSessions: Boolean = false)

@Serializable
data class UpdateMeRequest(
    val name: String? = null,
    val currentPassword: String? = null,
    val newPassword: String? = null,
)

@Serializable
data class Consent(
    val id: String,
    val consentType: String,
    val version: String,
    val acceptedAt: String,
    val revokedAt: String? = null,
)

@Serializable
data class ConsentsResponse(
    val items: List<Consent>,
    val currentPrivacyPolicyVersion: String? = null,
)

@Serializable
data class DeleteMyDataRequest(val currentPassword: String, val reason: String? = null)

@Serializable
data class PrivacyDeleteResponse(val requestId: String, val status: String, val completedAt: String)

// ---------------------------------------------------------------- rutas y paradas

@Serializable
data class Page<T>(val items: List<T>, val total: Int = 0, val page: Int = 1, val limit: Int = 20)

@Serializable
data class RouteSummary(
    val id: String,
    val code: String,
    val name: String,
    val description: String? = null,
    val colorHex: String? = null,
    val lengthMeters: Double? = null,
    val stopsCount: Int? = null,
    val isActive: Boolean = true,
)

@Serializable
data class LineStringGeometry(val type: String, val coordinates: List<List<Double>>)

@Serializable
data class RouteStop(
    val stopId: String,
    val sequence: Int,
    val code: String,
    val name: String,
    val addressHint: String? = null,
    val location: LatLng,
    val estimatedOffsetSeconds: Int? = null,
    /** Fracción 0..1 de la parada a lo largo del trazado (si el backend la envía). */
    val progress: Double? = null,
    val distanceFromStartMeters: Double? = null,
)

@Serializable
data class RouteDetail(
    val id: String,
    val code: String,
    val name: String,
    val colorHex: String? = null,
    val geometry: LineStringGeometry,
    val stops: List<RouteStop> = emptyList(),
    /** "ROUTED" si el trazado sigue las calles, "MANUAL" si no. */
    val geometrySource: String? = null,
)

@Serializable
data class Stop(
    val id: String,
    val code: String,
    val name: String,
    val addressHint: String? = null,
    val location: LatLng,
)

// ---------------------------------------------------------------- buses en vivo y llegada

@Serializable
data class LiveBus(
    val tripId: String,
    val busId: String,
    val busCode: String,
    val routeId: String,
    val routeCode: String? = null,
    val routeName: String? = null,
    val position: LatLng,
    val snappedPosition: LatLng? = null,
    val speedMps: Double? = null,
    val headingDeg: Double? = null,
    val offRoute: Boolean = false,
    val stale: Boolean = false,
    val lastPositionAt: String,
    val routeProgress: Double? = null,
    val previousStopId: String? = null,
    val nextStopId: String? = null,
)

@Serializable
data class LiveBusesResponse(val serverTime: String, val items: List<LiveBus>)

@Serializable
data class EtaArrival(
    val tripId: String,
    val busCode: String,
    val routeId: String,
    val routeCode: String? = null,
    val routeName: String? = null,
    val distanceMeters: Double? = null,
    val etaSeconds: Long,
    val estimatedArrivalAt: String,
    val calculationMethod: String,
    val lastPositionAt: String? = null,
)

@Serializable
data class StopEtaResponse(val serverTime: String, val stop: Stop, val arrivals: List<EtaArrival>)

// ---------------------------------------------------------------- privacidad

/** Respuesta de `GET /privacy/policy-version` (público, sin sesión). */
@Serializable
data class PolicyVersions(
    val currentPrivacyPolicyVersion: String,
    val busLocationConsentVersion: String? = null,
)

// ---------------------------------------------------------------- QR

@Serializable
data class QrTokenResponse(
    val qrToken: String,
    val jti: String,
    val kid: String,
    val issuedAt: String,
    val expiresAt: String,
    val ttlSeconds: Int,
)

/** Cuerpo de error del contrato: { statusCode, error, message }. */
@Serializable
data class ApiErrorBody(
    val statusCode: Int,
    val error: String? = null,
    val message: kotlinx.serialization.json.JsonElement? = null,
)
