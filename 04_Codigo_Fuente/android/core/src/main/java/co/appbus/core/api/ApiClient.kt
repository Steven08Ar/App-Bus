package co.appbus.core.api

import co.appbus.core.session.StoredTokens
import co.appbus.core.session.TokenStore
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.DeserializationStrategy
import kotlinx.serialization.KSerializer
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody

/**
 * Cliente HTTP del API v1. Añade el token de acceso, lo renueva antes de que caduque y,
 * ante un 401, intenta una sola renovación con el token de refresco. Si la renovación
 * falla, borra la sesión y emite [sessionExpired].
 */
class ApiClient(
    baseUrl: String,
    private val tokens: TokenStore,
    val http: OkHttpClient = defaultHttpClient(),
    private val clock: () -> Long = System::currentTimeMillis,
) {
    val baseUrl: String = baseUrl.trimEnd('/')
    private val refreshMutex = Mutex()
    private val _sessionExpired = MutableSharedFlow<Unit>(extraBufferCapacity = 1)
    val sessionExpired: SharedFlow<Unit> = _sessionExpired.asSharedFlow()

    suspend fun hasSession(): Boolean = tokens.read() != null

    suspend fun saveSession(auth: AuthResponse) {
        tokens.save(
            StoredTokens(
                accessToken = auth.accessToken,
                refreshToken = auth.refreshToken,
                accessExpiresAtMs = clock() + auth.expiresIn * 1000,
            ),
        )
    }

    suspend fun clearSession() = tokens.clear()

    suspend fun currentRefreshToken(): String? = tokens.read()?.refreshToken

    /** Token de acceso vigente (lo renueva si le queda menos de 30 s), o null sin sesión. */
    suspend fun validAccessToken(): String? {
        val current = tokens.read() ?: return null
        if (current.accessExpiresAtMs - clock() > RENEW_MARGIN_MS) return current.accessToken
        return refresh(current)?.accessToken
    }

    suspend fun <T> get(path: String, out: DeserializationStrategy<T>, auth: Boolean = true): T =
        call(path, "GET", null, out, auth)

    suspend fun <B, T> post(
        path: String,
        body: B?,
        inSerializer: KSerializer<B>?,
        out: DeserializationStrategy<T>,
        auth: Boolean = true,
    ): T = call(path, "POST", encode(body, inSerializer), out, auth)

    suspend fun <B, T> patch(
        path: String,
        body: B,
        inSerializer: KSerializer<B>,
        out: DeserializationStrategy<T>,
    ): T = call(path, "PATCH", encode(body, inSerializer), out, auth = true)

    /** Respuesta en texto plano (por ejemplo, la exportación de datos en JSON). */
    suspend fun getRaw(path: String): String = execute(path, "GET", null, auth = true)

    private suspend fun <T> call(
        path: String,
        method: String,
        body: RequestBody?,
        out: DeserializationStrategy<T>,
        auth: Boolean,
    ): T {
        val text = execute(path, method, body, auth)
        return AppJson.decodeFromString(out, text.ifBlank { "{}" })
    }

    private suspend fun execute(path: String, method: String, body: RequestBody?, auth: Boolean): String {
        val token = if (auth) validAccessToken() ?: throw sessionLost() else null
        val first = send(path, method, body, token)
        if (first.code != 401 || !auth) return first.unwrap()

        // El token pudo revocarse o caducar a la vez: una única renovación y un reintento.
        val stored = tokens.read() ?: throw sessionLost()
        val renewed = refresh(stored) ?: throw sessionLost()
        return send(path, method, body, renewed.accessToken).unwrap()
    }

    private suspend fun refresh(used: StoredTokens): StoredTokens? = refreshMutex.withLock {
        // Si otra corrutina ya renovó mientras esperábamos, se usa ese resultado.
        val latest = tokens.read() ?: return null
        if (latest.refreshToken != used.refreshToken) return latest

        val body = encode(RefreshRequest(latest.refreshToken), RefreshRequest.serializer())
        val response = send("/api/v1/auth/refresh", "POST", body, null)
        if (response.code != 200) {
            if (response.code in 400..499) {
                tokens.clear()
                _sessionExpired.tryEmit(Unit)
                return null
            }
            throw response.toException()
        }
        val auth = AppJson.decodeFromString(AuthResponse.serializer(), response.body)
        val renewed = StoredTokens(auth.accessToken, auth.refreshToken, clock() + auth.expiresIn * 1000)
        tokens.save(renewed)
        renewed
    }

    private suspend fun send(path: String, method: String, body: RequestBody?, token: String?): RawResponse =
        withContext(Dispatchers.IO) {
            val request = Request.Builder()
                .url(baseUrl + path)
                .method(method, body ?: if (method == "POST") EMPTY_JSON else null)
                .header("Accept", "application/json")
                .apply { if (token != null) header("Authorization", "Bearer $token") }
                .build()
            try {
                http.newCall(request).execute().use { RawResponse(it.code, it.body.string()) }
            } catch (e: IOException) {
                throw NetworkException(e)
            }
        }

    private suspend fun sessionLost(): ApiException {
        tokens.clear()
        _sessionExpired.tryEmit(Unit)
        return ApiException(401, "Unauthorized", listOf("La sesión ha caducado"))
    }

    private fun <B> encode(body: B?, serializer: KSerializer<B>?): RequestBody? =
        if (body == null || serializer == null) null
        else AppJson.encodeToString(serializer, body).toRequestBody(JSON_TYPE)

    private class RawResponse(val code: Int, val body: String) {
        fun unwrap(): String = if (code in 200..299) body else throw toException()
        fun toException(): ApiException = ApiException.from(code, body)
    }

    companion object {
        private const val RENEW_MARGIN_MS = 30_000L
        private val JSON_TYPE = "application/json; charset=utf-8".toMediaType()
        private val EMPTY_JSON = "{}".toRequestBody(JSON_TYPE)

        fun defaultHttpClient(): OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .build()
    }
}
