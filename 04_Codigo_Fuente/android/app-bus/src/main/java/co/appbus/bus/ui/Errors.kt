package co.appbus.bus.ui

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import co.appbus.bus.R
import co.appbus.core.api.ApiException
import co.appbus.core.api.NetworkException

/** Mensaje para mostrar al conductor. Los mensajes del backend ya vienen en español. */
sealed interface UiError {
    data object NoConnection : UiError
    data object RateLimited : UiError
    data object WrongRole : UiError
    data object QrDisabled : UiError
    data class Server(val message: String) : UiError
    data object Unknown : UiError
}

fun Throwable.toUiError(): UiError = when (this) {
    is NetworkException -> UiError.NoConnection
    is ApiException -> when {
        isRateLimited -> UiError.RateLimited
        statusCode == 503 -> UiError.QrDisabled
        message.isNullOrBlank() -> UiError.Unknown
        else -> UiError.Server(message!!)
    }
    else -> UiError.Unknown
}

@Composable
fun UiError.text(): String = when (this) {
    UiError.NoConnection -> stringResource(R.string.error_no_connection)
    UiError.RateLimited -> stringResource(R.string.error_rate_limited)
    UiError.WrongRole -> stringResource(R.string.error_wrong_role)
    UiError.QrDisabled -> stringResource(R.string.error_qr_disabled)
    UiError.Unknown -> stringResource(R.string.error_unknown)
    is UiError.Server -> message
}

/** Aviso de error anunciado por TalkBack en cuanto aparece. */
@Composable
fun ErrorBanner(error: UiError?, modifier: Modifier = Modifier) {
    if (error == null) return
    Surface(
        color = MaterialTheme.colorScheme.errorContainer,
        modifier = modifier
            .fillMaxWidth()
            .semantics { liveRegion = LiveRegionMode.Polite },
    ) {
        Text(
            text = error.text(),
            color = MaterialTheme.colorScheme.onErrorContainer,
            modifier = Modifier.padding(12.dp),
        )
    }
}
