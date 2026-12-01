package co.appbus.bus.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.appbus.bus.BuildConfig
import co.appbus.bus.R
import co.appbus.bus.appViewModel

@Composable
fun LoginScreen(onDone: () -> Unit) {
    val vm = appViewModel { c, _ -> LoginViewModel(c) }
    val state by vm.state.collectAsStateWithLifecycle()
    var email by rememberSaveable { mutableStateOf("") }
    var password by rememberSaveable { mutableStateOf("") }
    LaunchedEffect(state.done) { if (state.done) onDone() }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(stringResource(R.string.login_title), style = MaterialTheme.typography.headlineMedium,
            modifier = Modifier.semantics { heading() })
        Text(stringResource(R.string.login_subtitle), style = MaterialTheme.typography.bodyMedium)
        ErrorBanner(state.error)
        OutlinedTextField(
            value = email,
            onValueChange = { email = it },
            label = { Text(stringResource(R.string.field_email)) },
            singleLine = true,
            isError = state.invalidEmail,
            supportingText = if (state.invalidEmail) {
                { Text(stringResource(R.string.error_login_fields)) }
            } else {
                null
            },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedTextField(
            value = password,
            onValueChange = { password = it },
            label = { Text(stringResource(R.string.field_password)) },
            singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
            modifier = Modifier.fillMaxWidth(),
        )
        Button(
            onClick = { vm.login(email, password) },
            enabled = !state.busy,
            modifier = Modifier.fillMaxWidth(),
        ) { Text(stringResource(R.string.login_action)) }
        if (state.busy) CircularProgressIndicator()
    }
}

@Composable
fun ConsentScreen(onAccepted: () -> Unit, onSignedOut: () -> Unit) {
    val vm = appViewModel { c, _ -> ConsentViewModel(c) }
    val state by vm.state.collectAsStateWithLifecycle()
    var showPolicy by remember { mutableStateOf(false) }
    LaunchedEffect(state.accepted) { if (state.accepted) onAccepted() }
    LaunchedEffect(state.signedOut) { if (state.signedOut) onSignedOut() }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(stringResource(R.string.consent_title), style = MaterialTheme.typography.headlineSmall,
            modifier = Modifier.semantics { heading() })
        Text(stringResource(R.string.draft_notice), style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.error)
        Text(stringResource(R.string.consent_body), style = MaterialTheme.typography.bodyMedium)
        Text(
            stringResource(R.string.consent_version, BuildConfig.BUS_LOCATION_CONSENT_VERSION),
            style = MaterialTheme.typography.bodySmall,
        )
        TextButton(onClick = { showPolicy = true }) { Text(stringResource(R.string.consent_read_policy)) }
        ErrorBanner(state.error)
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            OutlinedButton(onClick = vm::decline, enabled = !state.busy) { Text(stringResource(R.string.consent_decline)) }
            Button(onClick = vm::accept, enabled = !state.busy) { Text(stringResource(R.string.consent_accept)) }
        }
    }

    if (showPolicy) LegalTextDialog("POLITICA_PRIVACIDAD.md", stringResource(R.string.consent_read_policy)) { showPolicy = false }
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
                Text(stringResource(R.string.draft_notice), style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.error)
                Text(text, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(top = 8.dp))
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.back)) } },
    )
}
