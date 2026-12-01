package co.appbus.core.api

import co.appbus.core.realtime.LiveBusSocket
import co.appbus.core.realtime.LiveEvent
import co.appbus.core.session.InMemoryTokenStore
import co.appbus.core.session.StoredTokens
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import okhttp3.Headers
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test

class ApiClientTest {
    private lateinit var server: MockWebServer
    private val now = 1_800_000_000_000L

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
    }

    @After
    fun tearDown() {
        server.close()
    }

    private fun json(code: Int, body: String) =
        MockResponse.Builder().code(code).headers(Headers.headersOf("Content-Type", "application/json")).body(body).build()

    private fun client(store: InMemoryTokenStore) =
        ApiClient(server.url("/").toString(), store, clock = { now })

    private fun validTokens(access: String = "acceso-1", refresh: String = "refresco-1") =
        StoredTokens(access, refresh, now + 600_000)

    private val profileJson = """{"id":"u1","name":"Persona","email":"persona@ejemplo.invalid","role":"USUARIO","isActive":true}"""

    @Test
    fun `el inicio de sesion guarda los tokens y la caducidad`() = runBlocking {
        val store = InMemoryTokenStore()
        server.enqueue(json(200, """{"accessToken":"a","refreshToken":"r","expiresIn":900,"user":$profileJson}"""))

        AppBusApi(client(store)).login("persona@ejemplo.invalid", "ClaveDePrueba1")

        val saved = store.read()!!
        assertEquals("a", saved.accessToken)
        assertEquals("r", saved.refreshToken)
        assertEquals(now + 900_000, saved.accessExpiresAtMs)
        val request = server.takeRequest()
        assertEquals("/api/v1/auth/login", request.url.encodedPath)
        assertNull(request.headers["Authorization"])
    }

    @Test
    fun `envia el token de acceso como cabecera Bearer`() = runBlocking {
        server.enqueue(json(200, profileJson))
        AppBusApi(client(InMemoryTokenStore(validTokens()))).me()
        assertEquals("Bearer acceso-1", server.takeRequest().headers["Authorization"])
    }

    @Test
    fun `ante un 401 renueva el token una vez y repite la peticion`() = runBlocking {
        val store = InMemoryTokenStore(validTokens())
        server.enqueue(json(401, """{"statusCode":401,"error":"Unauthorized","message":"Token inválido"}"""))
        server.enqueue(json(200, """{"accessToken":"acceso-2","refreshToken":"refresco-2","expiresIn":900}"""))
        server.enqueue(json(200, profileJson))

        val profile = AppBusApi(client(store)).me()

        assertEquals("u1", profile.id)
        server.takeRequest()
        val refresh: RecordedRequest = server.takeRequest()
        assertEquals("/api/v1/auth/refresh", refresh.url.encodedPath)
        assertTrue(refresh.body!!.utf8().contains("refresco-1"))
        assertEquals("Bearer acceso-2", server.takeRequest().headers["Authorization"])
        assertEquals("refresco-2", store.read()!!.refreshToken)
    }

    @Test
    fun `renueva antes de que caduque el token de acceso`() = runBlocking {
        val store = InMemoryTokenStore(StoredTokens("viejo", "refresco-1", now + 5_000))
        server.enqueue(json(200, """{"accessToken":"nuevo","refreshToken":"refresco-2","expiresIn":900}"""))
        server.enqueue(json(200, profileJson))

        AppBusApi(client(store)).me()

        assertEquals("/api/v1/auth/refresh", server.takeRequest().url.encodedPath)
        assertEquals("Bearer nuevo", server.takeRequest().headers["Authorization"])
    }

    @Test
    fun `si la renovacion falla borra la sesion y avisa`() = runBlocking {
        val store = InMemoryTokenStore(validTokens())
        val api = client(store)
        server.enqueue(json(401, """{"statusCode":401,"error":"Unauthorized","message":"x"}"""))
        server.enqueue(json(401, """{"statusCode":401,"error":"Unauthorized","message":"Token de refresco revocado"}"""))

        val expired = async { withTimeout(5_000) { api.sessionExpired.first() } }
        try {
            AppBusApi(api).me()
            fail("Debía fallar")
        } catch (e: ApiException) {
            assertEquals(401, e.statusCode)
        }
        expired.await()
        assertNull(store.read())
    }

    @Test
    fun `varias peticiones con el token vencido hacen una sola renovacion`() = runBlocking {
        val store = InMemoryTokenStore(StoredTokens("viejo", "refresco-1", now - 1))
        server.enqueue(json(200, """{"accessToken":"nuevo","refreshToken":"refresco-2","expiresIn":900}"""))
        repeat(3) { server.enqueue(json(200, profileJson)) }
        val api = AppBusApi(client(store))

        (1..3).map { async { api.me() } }.awaitAll()

        val paths = (1..4).map { server.takeRequest().url.encodedPath }
        assertEquals(1, paths.count { it == "/api/v1/auth/refresh" })
    }

    @Test
    fun `traduce los errores del contrato con mensajes en lista`() = runBlocking {
        server.enqueue(json(400, """{"statusCode":400,"error":"Bad Request","message":["email must be an email","name too short"]}"""))
        try {
            AppBusApi(client(InMemoryTokenStore())).login("x@ejemplo.invalid", "y")
            fail("Debía fallar")
        } catch (e: ApiException) {
            assertEquals(400, e.statusCode)
            assertEquals(listOf("email must be an email", "name too short"), e.messages)
        }
    }

    @Test
    fun `un 429 se reconoce como limite de peticiones`() = runBlocking {
        server.enqueue(json(429, """{"statusCode":429,"error":"Too Many Requests","message":"Límite"}"""))
        try {
            AppBusApi(client(InMemoryTokenStore(validTokens()))).qrToken()
            fail("Debía fallar")
        } catch (e: ApiException) {
            assertTrue(e.isRateLimited)
        }
    }

    @Test
    fun `sin servidor lanza NetworkException`() = runBlocking {
        val url = server.url("/").toString()
        server.close()
        try {
            AppBusApi(ApiClient(url, InMemoryTokenStore(validTokens()), clock = { now })).me()
            fail("Debía fallar")
        } catch (e: NetworkException) {
            // esperado
        }
    }

    @Test
    fun `el cierre de sesion envia el token de refresco y borra la sesion local`() = runBlocking {
        val store = InMemoryTokenStore(validTokens())
        server.enqueue(json(200, """{"revoked":true}"""))

        AppBusApi(client(store)).logout()

        assertTrue(server.takeRequest().body!!.utf8().contains("refresco-1"))
        assertNull(store.read())
    }

    @Test
    fun `interpreta los mensajes del WebSocket que usa la app`() {
        val position = LiveBusSocket.parse(
            """{"type":"bus.position.updated","data":{"tripId":"t1","busId":"b1","busCode":"BUS-01","routeId":"r1",""" +
                """"position":{"lat":7.1,"lng":-73.1},"lastPositionAt":"2026-11-30T12:00:00.000Z","offRoute":false}}""",
        )
        assertTrue(position is LiveEvent.Position)
        assertEquals("t1", (position as LiveEvent.Position).update.tripId)
        assertEquals(LiveEvent.Connected, LiveBusSocket.parse("""{"type":"auth.ok","data":{}}"""))
        assertEquals(LiveEvent.TripEnded("t1"), LiveBusSocket.parse("""{"type":"trip.ended","data":{"tripId":"t1"}}"""))
        assertNull(LiveBusSocket.parse("""{"type":"pong","data":{}}"""))
        assertNull(LiveBusSocket.parse("no es json"))
    }
}
