package co.appbus.bus

import co.appbus.bus.domain.BoardingGuard
import co.appbus.bus.domain.GuardState
import co.appbus.bus.domain.InMemoryTextStorage
import co.appbus.bus.domain.JsonValueStore
import co.appbus.bus.domain.KeyRing
import co.appbus.bus.domain.QrCheck
import co.appbus.bus.domain.QrRejection
import co.appbus.bus.domain.QrVerifier
import co.appbus.core.api.QrPublicKey
import co.appbus.core.api.QrPublicKeysResponse
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class QrVerifierTest {
    private val qr = TestQr()
    private val verifier = QrVerifier()
    private val iat = 1_795_651_200L
    private val nowMs = (iat + 10) * 1000

    private fun reason(check: QrCheck) = (check as QrCheck.Invalid).reason

    @Test
    fun `acepta un QR con firma valida y vigente`() {
        val check = verifier.verify(qr.token(iat = iat), qr.keyRing(), nowMs)
        assertTrue(check is QrCheck.Valid)
        assertEquals("99999999-9999-4999-8999-999999999999", (check as QrCheck.Valid).jti)
    }

    @Test
    fun `rechaza un payload alterado aunque la firma sea de otro QR valido`() {
        val good = qr.token(iat = iat).split('.')
        val other = qr.token(iat = iat, sub = "22222222-2222-4222-8222-222222222222").split('.')
        val forged = "ab1.${other[1]}.${good[2]}"
        assertEquals(QrRejection.SIGNATURE, reason(verifier.verify(forged, qr.keyRing(), nowMs)))
    }

    @Test
    fun `rechaza una firma alterada`() {
        val parts = qr.token(iat = iat).split('.')
        val sig = java.util.Base64.getUrlDecoder().decode(parts[2]).also { it[0] = (it[0].toInt() xor 1).toByte() }
        val tampered = "ab1.${parts[1]}.${TestQr.b64(sig)}"
        assertEquals(QrRejection.SIGNATURE, reason(verifier.verify(tampered, qr.keyRing(), nowMs)))
    }

    @Test
    fun `rechaza un QR firmado con otra clave del mismo kid`() {
        val impostor = TestQr(kid = qr.kid)
        assertEquals(QrRejection.SIGNATURE, reason(verifier.verify(impostor.token(iat = iat), qr.keyRing(), nowMs)))
    }

    @Test
    fun `rechaza un QR caducado fuera de la tolerancia y lo acepta dentro de ella`() {
        val token = qr.token(iat = iat, exp = iat + 60)
        assertTrue(verifier.verify(token, qr.keyRing(), (iat + 60 + 15) * 1000) is QrCheck.Valid)
        assertEquals(QrRejection.EXPIRED, reason(verifier.verify(token, qr.keyRing(), (iat + 60 + 16) * 1000)))
    }

    @Test
    fun `rechaza un QR emitido en el futuro mas alla de la tolerancia`() {
        val token = qr.token(iat = iat)
        assertEquals(QrRejection.EXPIRED, reason(verifier.verify(token, qr.keyRing(), (iat - 16) * 1000)))
    }

    @Test
    fun `usa el desfase con el reloj del servidor`() {
        // El reloj del teléfono va 10 minutos atrasado; el desfase medido lo corrige.
        val token = qr.token(iat = iat)
        val localNow = nowMs - 600_000
        assertEquals(QrRejection.EXPIRED, reason(verifier.verify(token, qr.keyRing(clockOffsetMs = 0), localNow)))
        assertTrue(verifier.verify(token, qr.keyRing(clockOffsetMs = 600_000), localNow) is QrCheck.Valid)
    }

    @Test
    fun `rechaza un kid desconocido o fuera de su ventana de verificacion`() {
        assertEquals(QrRejection.UNKNOWN_KEY, reason(verifier.verify(qr.token(iat = iat, kid = "k-otra"), qr.keyRing(), nowMs)))
        val retired = qr.keyRing(status = "VERIFY_ONLY", verifyUntilMs = nowMs - 1)
        assertEquals(QrRejection.UNKNOWN_KEY, reason(verifier.verify(qr.token(iat = iat), retired, nowMs)))
        val stillValid = qr.keyRing(status = "VERIFY_ONLY", verifyUntilMs = nowMs + 1)
        assertTrue(verifier.verify(qr.token(iat = iat), stillValid, nowMs) is QrCheck.Valid)
    }

    @Test
    fun `rechaza formatos que no son ab1`() {
        val ring = qr.keyRing()
        listOf(
            "",
            "hola",
            "https://ejemplo.invalid/qr",
            qr.token(iat = iat).replaceFirst("ab1", "ab2"),
            qr.token(iat = iat) + ".extra",
            "ab1.%%%.%%%",
            qr.token(iat = iat, v = 2),
            qr.token(iat = iat, exp = iat + 121),
            "ab1." + "A".repeat(2000) + ".B",
        ).forEach { assertEquals(it, QrRejection.FORMAT, reason(verifier.verify(it, ring, nowMs))) }
    }

    @Test
    fun `sin claves descargadas no se puede validar`() {
        assertEquals(QrRejection.NO_KEYS, reason(verifier.verify(qr.token(iat = iat), null, nowMs)))
    }

    @Test
    fun `las claves del servidor se guardan sin las revocadas y con el desfase`() {
        val response = QrPublicKeysResponse(
            serverTime = "2026-11-25T23:00:10.000Z",
            clockSkewToleranceSeconds = 15,
            offlineMaxSyncHours = 72,
            keys = listOf(
                QrPublicKey("k1", "Ed25519", TestQr.b64(qr.publicRaw), "ACTIVE"),
                QrPublicKey("k0", "Ed25519", TestQr.b64(qr.publicRaw), "VERIFY_ONLY", verifyUntil = "2026-12-01T00:00:00.000Z"),
                QrPublicKey("kx", "Ed25519", TestQr.b64(qr.publicRaw), "REVOKED"),
            ),
        )
        val local = co.appbus.bus.domain.IsoUtc.parseMs("2026-11-25T23:00:00.000Z")
        val ring = KeyRing.from(response, local)
        assertEquals(listOf("k1", "k0"), ring.keys.map { it.kid })
        assertEquals(10_000L, ring.clockOffsetMs)
        assertEquals(co.appbus.bus.domain.IsoUtc.parseMs("2026-12-01T00:00:00.000Z"), ring.keys[1].verifyUntilMs)
    }
}

class BoardingGuardTest {
    private val trip = "77777777-7777-4777-8777-777777777777"
    private val sub = "11111111-1111-4111-8111-111111111111"
    private val nowMs = 1_795_651_210_000L

    private fun valid(jti: String, sub: String = this.sub) = QrCheck.Valid(sub, jti, expEpochSeconds = nowMs / 1000 + 50)

    @Test
    fun `un mismo jti solo se acepta una vez`() = runTest {
        val guard = BoardingGuard(JsonValueStore(InMemoryTextStorage(), GuardState.serializer()))
        assertNull(guard.admit(trip, valid("j1"), nowMs, 15))
        assertEquals(QrRejection.REPLAY, guard.admit(trip, valid("j1"), nowMs + 1000, 15))
        // Tampoco en otro viaje.
        assertEquals(QrRejection.REPLAY, guard.admit("otro-viaje", valid("j1", "33333333-3333-4333-8333-333333333333"), nowMs, 15))
    }

    @Test
    fun `un estudiante aborda una sola vez por viaje aunque genere otro QR`() = runTest {
        val guard = BoardingGuard(JsonValueStore(InMemoryTextStorage(), GuardState.serializer()))
        assertNull(guard.admit(trip, valid("j1"), nowMs, 15))
        assertEquals(QrRejection.ALREADY_BOARDED, guard.admit(trip, valid("j2"), nowMs, 15))
        // En el viaje siguiente sí puede abordar.
        assertNull(guard.admit("88888888-8888-4888-8888-888888888888", valid("j3"), nowMs, 15))
    }

    @Test
    fun `el estado se conserva al reiniciar la app y no guarda el identificador del estudiante`() = runTest {
        val storage = InMemoryTextStorage()
        BoardingGuard(JsonValueStore(storage, GuardState.serializer())).admit(trip, valid("j1"), nowMs, 15)
        val reopened = BoardingGuard(JsonValueStore(storage, GuardState.serializer()))
        assertEquals(QrRejection.ALREADY_BOARDED, reopened.admit(trip, valid("j2"), nowMs, 15))
        assertFalse(storage.read()!!.contains(sub))
    }

    @Test
    fun `los jti caducados se olvidan`() = runTest {
        val storage = InMemoryTextStorage()
        val guard = BoardingGuard(JsonValueStore(storage, GuardState.serializer()))
        guard.admit(trip, valid("j1"), nowMs, 15)
        guard.admit("otro", valid("j2", "44444444-4444-4444-8444-444444444444"), nowMs + 3_600_000, 15)
        assertFalse(storage.read()!!.contains("\"j1\""))
    }
}
