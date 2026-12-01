package co.appbus.usuario

import co.appbus.core.api.ApiClient
import co.appbus.core.api.AppBusApi
import co.appbus.core.session.InMemoryTokenStore
import co.appbus.core.session.StoredTokens
import co.appbus.usuario.ui.AuthViewModel
import co.appbus.usuario.ui.FieldError
import co.appbus.usuario.ui.QrViewModel
import co.appbus.usuario.ui.UiError
import java.time.Instant
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import kotlinx.coroutines.withTimeout
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import okhttp3.Headers
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class ViewModelsTest {
    private lateinit var server: MockWebServer
    private var nowMs = Instant.parse("2026-11-30T12:00:00Z").toEpochMilli()

    @Before
    fun setUp() {
        Dispatchers.setMain(UnconfinedTestDispatcher())
        server = MockWebServer()
        server.start()
    }

    @After
    fun tearDown() {
        server.close()
        Dispatchers.resetMain()
    }

    private fun json(code: Int, body: String) =
        MockResponse.Builder().code(code).headers(Headers.headersOf("Content-Type", "application/json")).body(body).build()

    private fun api(tokens: StoredTokens? = StoredTokens("a", "r", nowMs + 600_000)) =
        AppBusApi(ApiClient(server.url("/").toString(), InMemoryTokenStore(tokens), clock = { nowMs }))

    private fun qrJson(jti: String, issued: String, expires: String) =
        """{"qrToken":"ab1.payload.$jti","jti":"$jti","kid":"k1","issuedAt":"$issued","expiresAt":"$expires","ttlSeconds":60}"""

    // ------------------------------------------------------------------ registro

    @Test
    fun `el registro no llama al servidor si faltan datos o la aceptacion`() {
        val vm = AuthViewModel(api(null), "0.1.0-borrador")
        vm.register("A", "no-es-correo", "corta", accepted = false)
        assertEquals(
            setOf(FieldError.NAME, FieldError.EMAIL, FieldError.PASSWORD, FieldError.ACCEPTANCE),
            vm.state.value.fieldErrors,
        )
        assertEquals(0, server.requestCount)
    }

    @Test
    fun `el registro envia la version de la politica aceptada`() = runBlocking {
        server.enqueue(json(201, """{"accessToken":"a","refreshToken":"r","expiresIn":900}"""))
        val vm = AuthViewModel(api(null), "0.1.0-borrador")

        vm.register("Persona Prueba", " Persona@Ejemplo.INVALID ", "ClaveDePrueba1", accepted = true)
        withTimeout(5_000) { vm.state.first { it.authenticated } }

        val body = server.takeRequest().body!!.utf8()
        assertTrue(body.contains("\"acceptedPrivacyVersion\":\"0.1.0-borrador\""))
        assertTrue(body.contains("\"email\":\"persona@ejemplo.invalid\""))
    }

    @Test
    fun `muestra el mensaje del servidor si el correo ya existe`() = runBlocking {
        server.enqueue(json(409, """{"statusCode":409,"error":"Conflict","message":"El correo electrónico ya está registrado"}"""))
        val vm = AuthViewModel(api(null), "0.1.0-borrador")

        vm.register("Persona Prueba", "persona@ejemplo.invalid", "ClaveDePrueba1", accepted = true)
        val state = withTimeout(5_000) { vm.state.first { it.error != null } }

        assertEquals(UiError.Server("El correo electrónico ya está registrado"), state.error)
        assertFalse(state.authenticated)
    }

    // ------------------------------------------------------------------ QR

    @Test
    fun `pide un QR, cuenta hacia atras y lo renueva antes de caducar`() = runBlocking {
        server.enqueue(json(201, qrJson("j1", "2026-11-30T12:00:00Z", "2026-11-30T12:01:00Z")))
        server.enqueue(json(201, qrJson("j2", "2026-11-30T12:00:56Z", "2026-11-30T12:01:56Z")))
        val vm = QrViewModel(api(), clock = { nowMs }, autoTick = false)

        vm.tick()
        assertEquals("j1", vm.state.value.token?.jti)
        assertEquals(60, vm.state.value.secondsLeft)

        nowMs += 30_000
        vm.tick()
        assertEquals("j1", vm.state.value.token?.jti)
        assertEquals(30, vm.state.value.secondsLeft)
        assertEquals(1, server.requestCount)

        nowMs += 26_000 // quedan 4 s: toca renovar
        vm.tick()
        assertEquals("j2", vm.state.value.token?.jti)
        assertEquals(2, server.requestCount)
    }

    @Test
    fun `tras un 429 espera antes de volver a pedir el QR`() = runBlocking {
        server.enqueue(json(429, """{"statusCode":429,"error":"Too Many Requests","message":"Límite"}"""))
        server.enqueue(json(201, qrJson("j1", "2026-11-30T12:00:20Z", "2026-11-30T12:01:20Z")))
        val vm = QrViewModel(api(), clock = { nowMs }, autoTick = false)

        vm.tick()
        assertEquals(UiError.RateLimited, vm.state.value.error)

        nowMs += 5_000
        vm.tick()
        assertEquals(1, server.requestCount) // todavía esperando

        nowMs += 11_000
        vm.tick()
        assertEquals(2, server.requestCount)
        assertEquals("j1", vm.state.value.token?.jti)
    }
}
