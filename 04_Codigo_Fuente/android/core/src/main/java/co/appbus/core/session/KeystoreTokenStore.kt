package co.appbus.core.session

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import co.appbus.core.api.AppJson
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlinx.coroutines.flow.first

private val Context.sessionStore by preferencesDataStore(name = "sesion")

/**
 * Guarda los tokens cifrados con AES-256-GCM. La clave vive en el Android Keystore y
 * nunca sale del dispositivo; DataStore solo contiene el texto cifrado. Si la clave deja
 * de ser válida (por ejemplo, tras restaurar el dispositivo), la sesión se descarta.
 */
class KeystoreTokenStore(private val context: Context) : TokenStore {

    override suspend fun read(): StoredTokens? {
        val encrypted = context.sessionStore.data.first()[KEY] ?: return null
        return runCatching {
            AppJson.decodeFromString(StoredTokens.serializer(), decrypt(encrypted))
        }.getOrElse {
            clear()
            null
        }
    }

    override suspend fun save(tokens: StoredTokens) {
        val encrypted = encrypt(AppJson.encodeToString(StoredTokens.serializer(), tokens))
        context.sessionStore.edit { it[KEY] = encrypted }
    }

    override suspend fun clear() {
        context.sessionStore.edit { it.remove(KEY) }
    }

    private fun secretKey(): SecretKey {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        (keyStore.getEntry(ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        generator.init(
            KeyGenParameterSpec.Builder(
                ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return generator.generateKey()
    }

    private fun encrypt(plain: String): String {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, secretKey())
        val data = cipher.doFinal(plain.toByteArray(Charsets.UTF_8))
        return Base64.encodeToString(cipher.iv + data, Base64.NO_WRAP)
    }

    private fun decrypt(encoded: String): String {
        val bytes = Base64.decode(encoded, Base64.NO_WRAP)
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(
            Cipher.DECRYPT_MODE,
            secretKey(),
            GCMParameterSpec(TAG_BITS, bytes.copyOfRange(0, IV_BYTES)),
        )
        return String(cipher.doFinal(bytes.copyOfRange(IV_BYTES, bytes.size)), Charsets.UTF_8)
    }

    private companion object {
        val KEY = stringPreferencesKey("tokens_cifrados")
        const val ANDROID_KEYSTORE = "AndroidKeyStore"
        const val ALIAS = "appbus_sesion"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
        const val IV_BYTES = 12
        const val TAG_BITS = 128
    }
}
