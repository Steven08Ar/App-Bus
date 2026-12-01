package co.appbus.usuario.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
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
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.appbus.usuario.BuildConfig
import co.appbus.usuario.R
import co.appbus.usuario.appViewModel

@Composable
fun WelcomeScreen(onRegister: () -> Unit, onLogin: () -> Unit) {
    Column(
        Modifier
            .fillMaxSize()
            .padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            stringResource(R.string.welcome_title),
            style = MaterialTheme.typography.headlineMedium,
            modifier = Modifier.semantics { heading() },
        )
        Text(
            stringResource(R.string.welcome_body),
            style = MaterialTheme.typography.bodyLarge,
            modifier = Modifier.padding(vertical = 16.dp),
        )
        Button(onClick = onRegister, modifier = Modifier.fillMaxWidth()) {
            Text(stringResource(R.string.go_to_register))
        }
        OutlinedButton(onClick = onLogin, modifier = Modifier.fillMaxWidth().padding(top = 8.dp)) {
            Text(stringResource(R.string.go_to_login))
        }
    }
}

@Composable
fun RegisterScreen(onDone: () -> Unit, onGoToLogin: () -> Unit) {
    val vm = appViewModel { AuthViewModel(it.api, BuildConfig.PRIVACY_POLICY_VERSION) }
    val state by vm.state.collectAsStateWithLifecycle()
    var name by rememberSaveable { mutableStateOf("") }
    var email by rememberSaveable { mutableStateOf("") }
    var password by rememberSaveable { mutableStateOf("") }
    var accepted by rememberSaveable { mutableStateOf(false) }
    var showPolicy by rememberSaveable { mutableStateOf(false) }
    var showAuthorization by rememberSaveable { mutableStateOf(false) }

    LaunchedEffect(state.authenticated) { if (state.authenticated) onDone() }

    FormColumn(title = stringResource(R.string.register_title)) {
        NameField(name, { name = it }, FieldError.NAME in state.fieldErrors)
        EmailField(email, { email = it }, FieldError.EMAIL in state.fieldErrors)
        PasswordField(stringResource(R.string.field_password), password, { password = it }, FieldError.PASSWORD in state.fieldErrors)

        Text(
            stringResource(R.string.privacy_title),
            style = MaterialTheme.typography.titleMedium,
            modifier = Modifier.padding(top = 16.dp).semantics { heading() },
        )
        Text(
            stringResource(R.string.draft_notice),
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.error,
        )
        TextButton(onClick = { showPolicy = true }) { Text(stringResource(R.string.privacy_read_full)) }
        TextButton(onClick = { showAuthorization = true }) { Text(stringResource(R.string.privacy_read_authorization)) }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(checked = accepted, onCheckedChange = { accepted = it })
            Text(stringResource(R.string.privacy_accept, BuildConfig.PRIVACY_POLICY_VERSION))
        }
        if (FieldError.ACCEPTANCE in state.fieldErrors) {
            Text(stringResource(R.string.privacy_must_accept), color = MaterialTheme.colorScheme.error)
        }

        ErrorBanner(state.error, Modifier.padding(top = 8.dp))
        SubmitButton(stringResource(R.string.action_register), state.loading) {
            vm.register(name, email, password, accepted)
        }
        TextButton(onClick = onGoToLogin) { Text(stringResource(R.string.go_to_login)) }
    }

    if (showPolicy) {
        LegalTextDialog("POLITICA_PRIVACIDAD.md", stringResource(R.string.privacy_title)) { showPolicy = false }
    }
    if (showAuthorization) {
        LegalTextDialog("AUTORIZACION_TRATAMIENTO_DATOS.md", stringResource(R.string.privacy_read_authorization)) {
            showAuthorization = false
        }
    }
}

@Composable
fun LoginScreen(onDone: () -> Unit, onGoToRegister: () -> Unit) {
    val vm = appViewModel { AuthViewModel(it.api, BuildConfig.PRIVACY_POLICY_VERSION) }
    val state by vm.state.collectAsStateWithLifecycle()
    var email by rememberSaveable { mutableStateOf("") }
    var password by rememberSaveable { mutableStateOf("") }

    LaunchedEffect(state.authenticated) { if (state.authenticated) onDone() }

    FormColumn(title = stringResource(R.string.login_title)) {
        EmailField(email, { email = it }, FieldError.EMAIL in state.fieldErrors)
        PasswordField(stringResource(R.string.field_password), password, { password = it }, FieldError.PASSWORD in state.fieldErrors)
        ErrorBanner(state.error, Modifier.padding(top = 8.dp))
        SubmitButton(stringResource(R.string.action_login), state.loading) { vm.login(email, password) }
        TextButton(onClick = onGoToRegister) { Text(stringResource(R.string.go_to_register)) }
    }
}

@Composable
private fun FormColumn(title: String, content: @Composable () -> Unit) {
    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(24.dp),
    ) {
        Text(
            title,
            style = MaterialTheme.typography.headlineSmall,
            modifier = Modifier.padding(bottom = 16.dp).semantics { heading() },
        )
        content()
    }
}

@Composable
private fun NameField(value: String, onChange: (String) -> Unit, isError: Boolean) {
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        label = { Text(stringResource(R.string.field_name)) },
        isError = isError,
        supportingText = if (isError) ({ Text(stringResource(R.string.error_name)) }) else null,
        singleLine = true,
        modifier = Modifier.fillMaxWidth(),
    )
}

@Composable
private fun EmailField(value: String, onChange: (String) -> Unit, isError: Boolean) {
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        label = { Text(stringResource(R.string.field_email)) },
        isError = isError,
        supportingText = if (isError) ({ Text(stringResource(R.string.error_email)) }) else null,
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
        modifier = Modifier.fillMaxWidth(),
    )
}

@Composable
fun PasswordField(label: String, value: String, onChange: (String) -> Unit, isError: Boolean) {
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        label = { Text(label) },
        isError = isError,
        supportingText = if (isError) ({ Text(stringResource(R.string.error_password)) }) else null,
        singleLine = true,
        visualTransformation = PasswordVisualTransformation(),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
        modifier = Modifier.fillMaxWidth(),
    )
}

@Composable
private fun SubmitButton(text: String, loading: Boolean, onClick: () -> Unit) {
    Button(onClick = onClick, enabled = !loading, modifier = Modifier.fillMaxWidth().padding(top = 16.dp)) {
        if (loading) CircularProgressIndicator(Modifier.padding(end = 8.dp)) else Text(text)
    }
}
