package co.appbus.core.api

import java.net.URLEncoder

/** Endpoints del contrato v1 (02_Documentacion/API.md) que usan las apps. */
class AppBusApi(val client: ApiClient) {

    // -------- cuentas
    suspend fun register(request: RegisterRequest): AuthResponse =
        client.post("/api/v1/auth/register", request, RegisterRequest.serializer(), AuthResponse.serializer(), auth = false)
            .also { client.saveSession(it) }

    suspend fun login(email: String, password: String): AuthResponse =
        client.post("/api/v1/auth/login", LoginRequest(email, password), LoginRequest.serializer(), AuthResponse.serializer(), auth = false)
            .also { client.saveSession(it) }

    /** Cierra la sesión en el servidor (si se puede) y siempre la borra del dispositivo. */
    suspend fun logout(allSessions: Boolean = false) {
        try {
            val refreshToken = client.currentRefreshToken()
            client.post(
                "/api/v1/auth/logout",
                LogoutRequest(refreshToken = refreshToken, allSessions = allSessions),
                LogoutRequest.serializer(),
                IgnoredResponse.serializer(),
            )
        } catch (_: Exception) {
            // Aunque falle la red, la sesión local se borra.
        } finally {
            client.clearSession()
        }
    }

    /** Versiones vigentes de la política y del consentimiento de ubicación del bus (público). */
    suspend fun policyVersions(): PolicyVersions =
        client.get("/api/v1/privacy/policy-version", PolicyVersions.serializer(), auth = false)

    suspend fun me(): UserProfile = client.get("/api/v1/me", UserProfile.serializer())

    suspend fun updateMe(request: UpdateMeRequest): UserProfile =
        client.patch("/api/v1/me", request, UpdateMeRequest.serializer(), UserProfile.serializer())

    suspend fun consents(): ConsentsResponse = client.get("/api/v1/me/consents", ConsentsResponse.serializer())

    // -------- rutas, paradas, buses y llegada
    suspend fun routes(): List<RouteSummary> =
        client.get("/api/v1/routes?limit=100", Page.serializer(RouteSummary.serializer())).items

    suspend fun route(routeId: String): RouteDetail =
        client.get("/api/v1/routes/${enc(routeId)}", RouteDetail.serializer())

    /** Paradas sin enviar la ubicación del usuario (la cercanía se calcula en el teléfono). */
    suspend fun stops(): List<Stop> =
        client.get("/api/v1/stops?limit=100", Page.serializer(Stop.serializer())).items

    suspend fun liveBuses(routeId: String? = null): LiveBusesResponse =
        client.get(
            "/api/v1/buses/live" + (routeId?.let { "?routeId=${enc(it)}" } ?: ""),
            LiveBusesResponse.serializer(),
        )

    suspend fun stopEta(stopId: String): StopEtaResponse =
        client.get("/api/v1/stops/${enc(stopId)}/eta", StopEtaResponse.serializer())

    // -------- QR y privacidad
    suspend fun qrToken(): QrTokenResponse =
        client.post("/api/v1/qr/token", null, null, QrTokenResponse.serializer())

    /** Paquete JSON con todos los datos de la persona, tal como lo entrega el backend. */
    suspend fun exportMyData(): String = client.getRaw("/api/v1/me/privacy/export")

    suspend fun deleteMyAccount(currentPassword: String): PrivacyDeleteResponse =
        client.post(
            "/api/v1/me/privacy/delete",
            DeleteMyDataRequest(currentPassword),
            DeleteMyDataRequest.serializer(),
            PrivacyDeleteResponse.serializer(),
        ).also { client.clearSession() }

    private fun enc(value: String) = URLEncoder.encode(value, "UTF-8")
}

/** Para respuestas cuyo contenido no interesa. */
@kotlinx.serialization.Serializable
internal class IgnoredResponse
