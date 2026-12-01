package co.appbus.usuario.ui

import co.appbus.core.api.ApiException
import co.appbus.core.api.NetworkException

/** Mensaje para mostrar a la persona. Los mensajes del backend ya vienen en español. */
sealed interface UiError {
    data object NoConnection : UiError
    data object RateLimited : UiError
    data class Server(val message: String) : UiError
    data object Unknown : UiError
}

fun Throwable.toUiError(): UiError = when (this) {
    is NetworkException -> UiError.NoConnection
    is ApiException -> when {
        isRateLimited -> UiError.RateLimited
        message.isNullOrBlank() -> UiError.Unknown
        else -> UiError.Server(message!!)
    }
    else -> UiError.Unknown
}
