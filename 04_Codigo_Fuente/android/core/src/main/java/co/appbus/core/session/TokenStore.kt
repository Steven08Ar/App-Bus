package co.appbus.core.session

import kotlinx.serialization.Serializable

@Serializable
data class StoredTokens(
    val accessToken: String,
    val refreshToken: String,
    /** Caducidad del token de acceso, en milisegundos desde la época Unix. */
    val accessExpiresAtMs: Long,
)

/** Dónde se guardan los tokens de la sesión. En Android se cifran con el Keystore. */
interface TokenStore {
    suspend fun read(): StoredTokens?
    suspend fun save(tokens: StoredTokens)
    suspend fun clear()
}

/** Implementación en memoria, para pruebas. */
class InMemoryTokenStore(private var tokens: StoredTokens? = null) : TokenStore {
    override suspend fun read() = tokens
    override suspend fun save(tokens: StoredTokens) {
        this.tokens = tokens
    }
    override suspend fun clear() {
        tokens = null
    }
}
