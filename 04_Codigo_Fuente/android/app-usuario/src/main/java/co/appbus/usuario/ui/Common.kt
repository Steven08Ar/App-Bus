package co.appbus.usuario.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import co.appbus.usuario.R

@Composable
fun UiError.text(): String = when (this) {
    UiError.NoConnection -> stringResource(R.string.error_no_connection)
    UiError.RateLimited -> stringResource(R.string.error_rate_limited)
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

/**
 * Muestra un texto legal empaquetado desde 08_Legal (Markdown simplificado a texto).
 * Son borradores pendientes de revisión legal y así se indica.
 */
@Composable
fun LegalTextDialog(assetName: String, title: String, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val text = remember(assetName) {
        runCatching {
            context.assets.open("legal/$assetName").bufferedReader().use { it.readText() }
        }.getOrDefault("")
            .lineSequence()
            .map { it.replace(Regex("^#+\\s*"), "").replace("**", "").replace(Regex("^>\\s?"), "") }
            .joinToString("\n")
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                Text(
                    stringResource(R.string.draft_notice),
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.error,
                )
                Text(text, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(top = 8.dp))
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.back)) } },
    )
}
