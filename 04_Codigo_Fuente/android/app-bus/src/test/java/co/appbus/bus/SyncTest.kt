package co.appbus.bus

import co.appbus.bus.domain.BoardingGuard
import co.appbus.bus.domain.BoardingUploader
import co.appbus.bus.domain.ConsentRules
import co.appbus.bus.domain.FlushResult
import co.appbus.bus.domain.GuardState
import co.appbus.bus.domain.IdGenerator
import co.appbus.bus.domain.InMemoryTextStorage
import co.appbus.bus.domain.IsoUtc
import co.appbus.bus.domain.JsonValueStore
import co.appbus.bus.domain.KeyRing
import co.appbus.bus.domain.PersistentQueue
import co.appbus.bus.domain.PositionSampler
import co.appbus.bus.domain.PositionUploader
import co.appbus.bus.domain.QrRejection
import co.appbus.bus.domain.QrVerifier
import co.appbus.bus.domain.QueuedPosition
import co.appbus.bus.domain.ScanDebouncer
import co.appbus.bus.domain.ScanOutcome
import co.appbus.bus.domain.ScanProcessor
import co.appbus.core.api.ApiClient
import co.appbus.core.api.AppJson
import co.appbus.core.api.BoardingEvent
import co.appbus.core.api.BusOperatorApi
import co.appbus.core.api.Consent
import co.appbus.core.api.PositionPoint
import co.appbus.core.session.InMemoryTokenStore
import co.appbus.core.session.StoredTokens
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

private fun point(id: String) = PositionPoint(clientPointId = id, lat = 7.118, lng = -73.116, recordedAt = "2026-11-25T23:04:57.000Z")

class StorageAndRulesTest {
    @Test
    fun `las fechas siempre llevan tres decimales como exige el backend`() {
        assertEquals("2026-11-25T23:04:57.000Z", IsoUtc.format(IsoUtc.parseMs("2026-11-25T23:04:57Z")))
        assertEquals("2026-11-25T23:04:57.120Z", IsoUtc.format(IsoUtc.parseMs("2026-11-25T23:04:57.12Z")))
    }

    @Test
    fun `la cola persistente sobrevive al reinicio y descarta lo mas antiguo al llenarse`() = runTest {
        val storage = InMemoryTextStorage()
        val queue = PersistentQueue(storage, QueuedPosition.serializer(), maxSize = 3)
        (1..3).forEach { queue.add(QueuedPosition("t", point("p$it"))) }
        assertEquals(1, queue.add(QueuedPosition("t", point("p4"))))
        val reopened = PersistentQueue(storage, QueuedPosition.serializer(), maxSize = 3)
        assertEquals(listOf("p2", "p3", "p4"), reopened.all().map { it.point.clientPointId })
        reopened.removeIf { it.point.clientPointId == "p3" }
        assertEquals(listOf("p2", "p4"), reopened.peek(10).map { it.point.clientPointId })
    }

    @Test
    fun `una cola con datos danados empieza vacia en lugar de fallar`() = runTest {
        val queue = PersistentQueue(InMemoryTextStorage("{no es json"), QueuedPosition.serializer(), 10)
        assertEquals(0, queue.size())
    }

    @Test
    fun `el GPS impreciso se descarta y la hora se ajusta al servidor`() {
        assertEquals(null, PositionSampler.toPoint("a", 7.1, -73.1, 151.0, null, null, 0, 0))
        val p = PositionSampler.toPoint("a", 7.1, -73.1, 12.0, 55.0, -90.0, IsoUtc.parseMs("2026-11-25T23:00:00.000Z"), 2_000)!!
        assertEquals("2026-11-25T23:00:02.000Z", p.recordedAt)
        assertEquals(40.0, p.speedMps!!, 0.0)
        assertEquals(270.0, p.headingDeg!!, 0.0)
        assertEquals(null, PositionSampler.toPoint("a", Double.NaN, -73.1, 5.0, null, null, 0, 0))
    }

    @Test
    fun `el consentimiento BUS_LOCATION debe estar vigente y en la version exigida`() {
        val items = listOf(
            Consent("1", "PRIVACY_POLICY", "v1", "2026-11-25T23:00:00.000Z"),
            Consent("2", "BUS_LOCATION", "v0", "2026-11-25T23:00:00.000Z"),
            Consent("3", "BUS_LOCATION", "v1", "2026-11-25T23:00:00.000Z", revokedAt = "2026-11-26T00:00:00.000Z"),
        )
        assertFalse(ConsentRules.hasBusLocation(items, "v1"))
        assertTrue(ConsentRules.hasBusLocation(items + Consent("4", "BUS_LOCATION", "v1", "2026-11-26T01:00:00.000Z"), "v1"))
    }

    @Test
    fun `el mismo QR no se procesa dos veces seguidas mientras se sigue mostrando`() {
        val debouncer = ScanDebouncer(windowMs = 10_000)
        assertTrue(debouncer.shouldProcess("qr1", 0))
        assertFalse(debouncer.shouldProcess("qr1", 5_000))
        assertTrue(debouncer.shouldProcess("qr2", 5_000))
        assertTrue(debouncer.shouldProcess("qr1", 10_001))
    }
}

class ScanProcessorTest {
    private val qr = TestQr()
    private val iat = 1_795_651_200L
    private val trip = "77777777-7777-4777-8777-777777777777"

    private fun processor(boardings: PersistentQueue<BoardingEvent>, ring: KeyRing? = qr.keyRing(clockOffsetMs = 1_000)) =
        ScanProcessor(
            verifier = QrVerifier(),
            keys = JsonValueStore(InMemoryTextStorage(ring?.let { AppJson.encodeToString(KeyRing.serializer(), it) }), KeyRing.serializer()),
            guard = BoardingGuard(JsonValueStore(InMemoryTextStorage(), GuardState.serializer())),
            boardings = boardings,
            ids = IdGenerator { "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" },
            clock = { (iat + 9) * 1000 },
        )

    @Test
    fun `un QR valido queda en la cola de abordajes con la hora del servidor`() = runTest {
        val queue = PersistentQueue(InMemoryTextStorage(), BoardingEvent.serializer(), 100)
        val outcome = processor(queue).process(qr.token(iat = iat), trip, online = false)
        assertEquals(ScanOutcome.Accepted, outcome)
        val event = queue.all().single()
        assertEquals("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", event.clientEventId)
        assertEquals(trip, event.tripId)
        assertEquals(IsoUtc.format((iat + 10) * 1000), event.scannedAt)
        assertTrue(event.wasOffline)
    }

    @Test
    fun `lo rechazado no se guarda y sin viaje no se valida`() = runTest {
        val queue = PersistentQueue(InMemoryTextStorage(), BoardingEvent.serializer(), 100)
        val p = processor(queue)
        assertEquals(ScanOutcome.Rejected(QrRejection.NO_TRIP), p.process(qr.token(iat = iat), null, true))
        assertEquals(ScanOutcome.Rejected(QrRejection.FORMAT), p.process("no-es-un-qr", trip, true))
        assertEquals(ScanOutcome.Accepted, p.process(qr.token(iat = iat), trip, true))
        assertEquals(ScanOutcome.Rejected(QrRejection.REPLAY), p.process(qr.token(iat = iat), trip, true))
        assertEquals(1, queue.size())
    }
}

class UploadersTest {
    private lateinit var server: MockWebServer
    private lateinit var api: BusOperatorApi

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        val tokens = InMemoryTokenStore(StoredTokens("acceso", "refresco", Long.MAX_VALUE))
        api = BusOperatorApi(ApiClient(server.url("/").toString(), tokens, OkHttpClient()))
    }

    @After
    fun tearDown() = server.close()

    private fun json(code: Int, body: String) =
        MockResponse.Builder().code(code).addHeader("Content-Type", "application/json").body(body).build()

    private fun sentIds(field: String, key: String): List<String> {
        val body = server.takeRequest().body!!.utf8()
        return AppJson.parseToJsonElement(body).jsonObject[field]!!.jsonArray.map { it.jsonObject[key]!!.jsonPrimitive.content }
    }

    @Test
    fun `las posiciones se envian en lotes de 200 agrupadas por viaje`() = runTest {
        val queue = PersistentQueue(InMemoryTextStorage(), QueuedPosition.serializer(), 1000)
        (1..250).forEach { queue.add(QueuedPosition("t1", point("p$it"))) }
        (1..3).forEach { queue.add(QueuedPosition("t2", point("q$it"))) }
        repeat(3) { server.enqueue(json(200, """{"tripId":"t","acceptedCount":1}""")) }

        assertEquals(FlushResult.Done(253), PositionUploader(api, queue).flush())
        val first = server.takeRequest()
        assertEquals("/api/v1/trips/t1/positions/batch", first.url.encodedPath)
        assertEquals("Bearer acceso", first.headers["Authorization"])
        assertEquals(200, AppJson.parseToJsonElement(first.body!!.utf8()).jsonObject["positions"]!!.jsonArray.size)
        assertEquals(50, sentIds("positions", "clientPointId").size)
        assertEquals("/api/v1/trips/t2/positions/batch", server.takeRequest().url.encodedPath)
        assertEquals(0, queue.size())
    }

    @Test
    fun `sin conexion las posiciones se conservan y se reenvian con el mismo id`() = runTest {
        val queue = PersistentQueue(InMemoryTextStorage(), QueuedPosition.serializer(), 1000)
        queue.add(QueuedPosition("t1", point("p1")))
        server.enqueue(json(503, """{"statusCode":503,"error":"Service Unavailable"}"""))
        assertEquals(FlushResult.RetryLater, PositionUploader(api, queue).flush())
        assertEquals(1, queue.size())
        server.enqueue(json(200, """{"tripId":"t1","acceptedCount":0,"duplicateCount":1}"""))
        assertEquals(FlushResult.Done(1), PositionUploader(api, queue).flush())
        server.takeRequest()
        assertEquals(listOf("p1"), sentIds("positions", "clientPointId"))
    }

    @Test
    fun `si el viaje se cerro se descartan sus posiciones`() = runTest {
        val queue = PersistentQueue(InMemoryTextStorage(), QueuedPosition.serializer(), 1000)
        queue.add(QueuedPosition("t1", point("p1")))
        queue.add(QueuedPosition("t1", point("p2")))
        server.enqueue(json(409, """{"statusCode":409,"error":"Conflict","message":"Viaje cerrado"}"""))
        assertEquals(FlushResult.TripClosed("t1"), PositionUploader(api, queue).flush())
        assertEquals(0, queue.size())
    }

    @Test
    fun `los abordajes salen de la cola solo cuando el servidor los proceso`() = runTest {
        val queue = PersistentQueue(InMemoryTextStorage(), BoardingEvent.serializer(), 1000)
        listOf("e1", "e2", "e3").forEach { queue.add(BoardingEvent(it, "t1", "ab1.x.y", "2026-11-25T23:00:22.000Z")) }
        // El servidor solo devuelve resultados de e1 y e2 (por ejemplo, respuesta parcial): e3 queda pendiente.
        server.enqueue(
            json(
                200,
                """{"processed":2,"accepted":1,"duplicates":1,"rejected":0,"results":[
                {"clientEventId":"e1","status":"ACCEPTED","boardingId":"b1","reason":null},
                {"clientEventId":"e2","status":"DUPLICATE_EVENT","boardingId":null,"reason":null}]}""",
            ),
        )
        server.enqueue(json(503, """{"statusCode":503}"""))
        val uploader = BoardingUploader(api, queue)
        assertEquals(FlushResult.RetryLater, uploader.flush())
        assertEquals(listOf("e3"), queue.all().map { it.clientEventId })
        assertEquals(1, uploader.lastSummary.accepted)
        assertEquals(1, uploader.lastSummary.duplicates)
    }

    @Test
    fun `reenviar un lote tras un corte usa los mismos clientEventId (idempotente)`() = runTest {
        val queue = PersistentQueue(InMemoryTextStorage(), BoardingEvent.serializer(), 1000)
        listOf("e1", "e2").forEach { queue.add(BoardingEvent(it, "t1", "ab1.x.y", "2026-11-25T23:00:22.000Z", wasOffline = true)) }
        server.enqueue(json(500, """{"statusCode":500}"""))
        server.enqueue(
            json(
                200,
                """{"processed":2,"accepted":0,"duplicates":2,"rejected":0,"results":[
                {"clientEventId":"e1","status":"DUPLICATE_EVENT"},{"clientEventId":"e2","status":"DUPLICATE_EVENT"}]}""",
            ),
        )
        val uploader = BoardingUploader(api, queue)
        assertEquals(FlushResult.RetryLater, uploader.flush())
        assertEquals(FlushResult.Done(2), uploader.flush())
        assertEquals(sentIds("items", "clientEventId"), sentIds("items", "clientEventId"))
        assertEquals(0, queue.size())
    }

    @Test
    fun `un lote rechazado por estructura se reparte para aislar el evento problematico`() = runTest {
        val queue = PersistentQueue(InMemoryTextStorage(), BoardingEvent.serializer(), 1000)
        listOf("e1", "malo").forEach { queue.add(BoardingEvent(it, "t1", "ab1.x.y", "2026-11-25T23:00:22.000Z")) }
        server.enqueue(json(400, """{"statusCode":400,"message":["items.1.clientEventId must be a UUID"]}"""))
        server.enqueue(json(200, """{"processed":1,"accepted":0,"duplicates":0,"rejected":1,"results":[{"clientEventId":"e1","status":"REJECTED_EXPIRED"}]}"""))
        server.enqueue(json(400, """{"statusCode":400}"""))
        val uploader = BoardingUploader(api, queue)
        assertEquals(FlushResult.Done(1), uploader.flush())
        assertEquals(0, queue.size())
        assertEquals(2, uploader.lastSummary.rejected)
        val requests = (1..3).map { server.takeRequest().body!!.utf8() }
        assertEquals(1, AppJson.parseToJsonElement(requests[1]).jsonObject["items"]!!.jsonArray.size)
    }

    @Test
    fun `la respuesta de claves publicas se interpreta segun el contrato`() = runTest {
        server.enqueue(
            json(
                200,
                """{"serverTime":"2026-11-25T23:00:00.000Z","clockSkewToleranceSeconds":15,"offlineMaxSyncHours":72,
                "keys":[{"kid":"k-202611-01","algorithm":"Ed25519","publicKeyPem":"-----BEGIN PUBLIC KEY-----","publicKeyRawB64Url":"abc",
                "status":"ACTIVE","activatedAt":"2026-11-25T00:00:00.000Z","verifyUntil":null}]}""",
            ),
        )
        val keys = api.qrPublicKeys()
        assertEquals("k-202611-01", keys.keys.single().kid)
        assertEquals(15, keys.clockSkewToleranceSeconds)
    }
}
