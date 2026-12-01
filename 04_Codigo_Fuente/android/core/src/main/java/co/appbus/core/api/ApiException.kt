package co.appbus.core.api

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive

/** Error devuelto por el API con el formato del contrato. */
class ApiException(
    val statusCode: Int,
    val error: String?,
    val messages: List<String>,
) : Exception(messages.joinToString(". ").ifBlank { error ?: "Error $statusCode" }) {

    val isUnauthorized get() = statusCode == 401
    val isForbidden get() = statusCode == 403
    val isConflict get() = statusCode == 409
    val isRateLimited get() = statusCode == 429

    companion object {
        fun from(statusCode: Int, rawBody: String?): ApiException {
            val body = runCatching {
                rawBody?.let { AppJson.decodeFromString(ApiErrorBody.serializer(), it) }
            }.getOrNull()
            val messages = when (val m = body?.message) {
                is JsonArray -> m.mapNotNull { it.jsonPrimitive.contentOrNull }
                is JsonPrimitive -> listOfNotNull(m.contentOrNull)
                else -> emptyList()
            }
            return ApiException(statusCode, body?.error, messages)
        }
    }
}

/** Sin conexión, tiempo agotado u otro fallo de red. */
class NetworkException(cause: Throwable) : Exception("Sin conexión con el servidor", cause)
