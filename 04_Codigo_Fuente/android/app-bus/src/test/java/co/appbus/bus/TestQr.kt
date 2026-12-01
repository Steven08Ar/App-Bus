package co.appbus.bus

import co.appbus.bus.domain.KeyRing
import java.security.SecureRandom
import java.util.Base64
import org.bouncycastle.crypto.params.Ed25519PrivateKeyParameters
import org.bouncycastle.crypto.signers.Ed25519Signer

/** Emite QR `ab1` como el backend (API.md §8), con una clave de prueba generada al vuelo. */
class TestQr(val kid: String = "k-prueba-01") {
    private val privateKey = Ed25519PrivateKeyParameters(SecureRandom())
    val publicRaw: ByteArray = privateKey.generatePublicKey().encoded

    fun token(
        sub: String = "11111111-1111-4111-8111-111111111111",
        jti: String = "99999999-9999-4999-8999-999999999999",
        iat: Long,
        exp: Long = iat + 60,
        v: Int = 1,
        kid: String = this.kid,
    ): String {
        val payload = """{"v":$v,"kid":"$kid","sub":"$sub","jti":"$jti","iat":$iat,"exp":$exp}"""
        val signingInput = "ab1." + b64(payload.toByteArray(Charsets.UTF_8))
        return signingInput + "." + b64(sign(signingInput.toByteArray(Charsets.US_ASCII)))
    }

    fun sign(message: ByteArray): ByteArray = Ed25519Signer().run {
        init(true, privateKey)
        update(message, 0, message.size)
        generateSignature()
    }

    fun keyRing(
        clockOffsetMs: Long = 0,
        status: String = "ACTIVE",
        verifyUntilMs: Long? = null,
        skewSeconds: Int = 15,
    ) = KeyRing(
        keys = listOf(KeyRing.StoredKey(kid, b64(publicRaw), status, verifyUntilMs)),
        clockOffsetMs = clockOffsetMs,
        skewSeconds = skewSeconds,
        offlineMaxSyncHours = 72,
        fetchedAtMs = 0,
    )

    companion object {
        fun b64(bytes: ByteArray): String = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)
    }
}
