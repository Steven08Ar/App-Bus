package co.appbus.bus.domain

import co.appbus.core.api.AppJson
import co.appbus.core.api.QrPublicKeysResponse
import java.security.MessageDigest
import java.util.Base64
import kotlinx.serialization.Serializable
import org.bouncycastle.crypto.params.Ed25519PublicKeyParameters
import org.bouncycastle.crypto.signers.Ed25519Signer

/**
 * Claves públicas del QR guardadas en el teléfono para verificar sin conexión
 * (02_Documentacion/API.md §5.6 y §8.4). Solo material público.
 */
@Serializable
data class KeyRing(
    val keys: List<StoredKey>,
    /** `serverTime - horaLocal` medido al descargar las claves. */
    val clockOffsetMs: Long,
    val skewSeconds: Int,
    val offlineMaxSyncHours: Int,
    val fetchedAtMs: Long,
) {
    @Serializable
    data class StoredKey(val kid: String, val rawB64Url: String, val status: String, val verifyUntilMs: Long? = null)

    fun serverNow(localNowMs: Long): Long = localNowMs + clockOffsetMs

    companion object {
        fun from(response: QrPublicKeysResponse, localNowMs: Long): KeyRing = KeyRing(
            keys = response.keys
                .filter { it.algorithm.equals("Ed25519", ignoreCase = true) && it.status in USABLE_STATUSES }
                .map { StoredKey(it.kid, it.publicKeyRawB64Url, it.status, it.verifyUntil?.let(IsoUtc::parseMs)) },
            clockOffsetMs = IsoUtc.parseMs(response.serverTime) - localNowMs,
            skewSeconds = response.clockSkewToleranceSeconds,
            offlineMaxSyncHours = response.offlineMaxSyncHours,
            fetchedAtMs = localNowMs,
        )

        val USABLE_STATUSES = setOf("ACTIVE", "VERIFY_ONLY")
    }
}

/** Motivos técnicos genéricos: la pantalla nunca muestra datos de la persona (decisión #15b). */
enum class QrRejection { NO_TRIP, NO_KEYS, FORMAT, UNKNOWN_KEY, SIGNATURE, EXPIRED, REPLAY, ALREADY_BOARDED }

sealed interface QrCheck {
    /** Firma y vigencia correctas. [sub] y [jti] solo se usan para las reglas locales; no se muestran. */
    data class Valid(val sub: String, val jti: String, val expEpochSeconds: Long) : QrCheck
    data class Invalid(val reason: QrRejection) : QrCheck
}

@Serializable
internal data class QrPayload(
    val v: Int,
    val kid: String,
    val sub: String,
    val jti: String,
    val iat: Long,
    val exp: Long,
)

/** Verificación de firmas Ed25519 con la clave cruda de 32 bytes (Bouncy Castle, válido desde Android 8). */
object Ed25519 {
    fun verify(publicKey: ByteArray, message: ByteArray, signature: ByteArray): Boolean {
        if (publicKey.size != 32 || signature.size != 64) return false
        return runCatching {
            Ed25519Signer().run {
                init(false, Ed25519PublicKeyParameters(publicKey, 0))
                update(message, 0, message.size)
                verifySignature(signature)
            }
        }.getOrDefault(false)
    }
}

/**
 * Comprueba el formato `ab1.<payload>.<firma>`, la clave, la firma y la vigencia,
 * en el orden de 02_Documentacion/API.md §8.4. No consulta al servidor.
 */
class QrVerifier(
    private val verifySignature: (ByteArray, ByteArray, ByteArray) -> Boolean = Ed25519::verify,
) {
    fun verify(token: String, keys: KeyRing?, localNowMs: Long): QrCheck {
        if (keys == null || keys.keys.isEmpty()) return QrCheck.Invalid(QrRejection.NO_KEYS)
        val text = token.trim()
        if (text.length > MAX_TOKEN_CHARS) return invalid(QrRejection.FORMAT)
        val parts = text.split('.')
        if (parts.size != 3 || parts[0] != PREFIX) return invalid(QrRejection.FORMAT)

        val payload = runCatching {
            AppJson.decodeFromString(QrPayload.serializer(), String(b64(parts[1]), Charsets.UTF_8))
        }.getOrNull() ?: return invalid(QrRejection.FORMAT)
        if (payload.v != 1 || payload.exp < payload.iat || payload.exp - payload.iat > MAX_TTL_SECONDS) {
            return invalid(QrRejection.FORMAT)
        }
        val signature = runCatching { b64(parts[2]) }.getOrNull() ?: return invalid(QrRejection.FORMAT)

        val now = keys.serverNow(localNowMs)
        val key = keys.keys.firstOrNull { it.kid == payload.kid }
            ?.takeIf { it.verifyUntilMs == null || now <= it.verifyUntilMs }
            ?: return invalid(QrRejection.UNKNOWN_KEY)
        val publicKey = runCatching { b64(key.rawB64Url) }.getOrNull() ?: return invalid(QrRejection.UNKNOWN_KEY)

        val signed = "$PREFIX.${parts[1]}".toByteArray(Charsets.US_ASCII)
        if (!verifySignature(publicKey, signed, signature)) return invalid(QrRejection.SIGNATURE)

        val skewMs = keys.skewSeconds * 1000L
        if (now < payload.iat * 1000 - skewMs || now > payload.exp * 1000 + skewMs) return invalid(QrRejection.EXPIRED)
        return QrCheck.Valid(payload.sub, payload.jti, payload.exp)
    }

    private fun invalid(reason: QrRejection) = QrCheck.Invalid(reason)

    private fun b64(value: String): ByteArray {
        require(value.isNotEmpty() && value.none { it == '=' || it == '+' || it == '/' })
        return Base64.getUrlDecoder().decode(value)
    }

    companion object {
        const val PREFIX = "ab1"
        const val MAX_TTL_SECONDS = 120
        const val MAX_TOKEN_CHARS = 1024
    }
}

/**
 * Reglas locales tras una firma válida: cada `jti` se acepta una sola vez en el teléfono y
 * cada estudiante aborda una sola vez por viaje (#15a). Del estudiante solo se guarda un
 * resumen SHA-256 de `viaje:sub`, no su identificador.
 */
@Serializable
data class GuardState(
    val tripId: String? = null,
    /** jti → instante (ms, hora del servidor) a partir del cual ya no hace falta recordarlo. */
    val usedJtis: Map<String, Long> = emptyMap(),
    val boardedInTrip: Set<String> = emptySet(),
)

class BoardingGuard(private val store: JsonValueStore<GuardState>) {

    /** Devuelve null si se admite (y lo registra), o el motivo del rechazo. */
    suspend fun admit(tripId: String, valid: QrCheck.Valid, serverNowMs: Long, skewSeconds: Int): QrRejection? {
        var rejection: QrRejection? = null
        store.update { current ->
            val base = current ?: GuardState()
            // Al cambiar de viaje se olvida quién abordó; los jti se conservan hasta caducar.
            val boarded = if (base.tripId == tripId) base.boardedInTrip else emptySet()
            val jtis = base.usedJtis.filterValues { it > serverNowMs }
            val person = boardedHash(tripId, valid.sub)
            rejection = when {
                valid.jti in jtis -> QrRejection.REPLAY
                person in boarded -> QrRejection.ALREADY_BOARDED
                else -> null
            }
            if (rejection != null) {
                base.copy(tripId = tripId, usedJtis = jtis, boardedInTrip = boarded)
            } else {
                val forgetAt = valid.expEpochSeconds * 1000 + skewSeconds * 1000L
                GuardState(tripId, jtis + (valid.jti to forgetAt), boarded + person)
            }
        }
        return rejection
    }

    suspend fun reset() = store.write(null)

    companion object {
        fun boardedHash(tripId: String, sub: String): String =
            MessageDigest.getInstance("SHA-256")
                .digest("$tripId:${sub.lowercase()}".toByteArray(Charsets.UTF_8))
                .joinToString("") { "%02x".format(it) }
    }
}
