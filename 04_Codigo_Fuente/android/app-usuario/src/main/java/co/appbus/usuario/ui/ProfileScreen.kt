package co.appbus.usuario.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.appbus.usuario.R
import co.appbus.usuario.appViewModel

@Composable
fun ProfileScreen(onSignedOut: () -> Unit, snackbar: SnackbarHostState, modifier: Modifier = Modifier) {
    val vm = appViewModel { ProfileViewModel(it.api) }
    val state by vm.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    var name by rememberSaveable(state.profile?.name) { mutableStateOf(state.profile?.name.orEmpty()) }
    var currentPassword by rememberSaveable { mutableStateOf("") }
    var newPassword by rememberSaveable { mutableStateOf("") }
    var confirmDelete by rememberSaveable { mutableStateOf(false) }
    var deletePassword by rememberSaveable { mutableStateOf("") }

    // Guardar la exportación donde la persona elija (no queda copia en la app).
    val saveExport = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
        val json = state.exportJson
        val saved = if (uri != null && json != null) {
            runCatching {
                context.contentResolver.openOutputStream(uri)?.use { it.write(json.toByteArray(Charsets.UTF_8)) }
            }.isSuccess
        } else {
            false
        }
        vm.exportHandled(saved)
    }
    LaunchedEffect(state.exportJson) { if (state.exportJson != null) saveExport.launch("mis-datos-app-bus.json") }
    val deletedText = stringResource(R.string.profile_deleted)
    LaunchedEffect(state.accountDeleted, state.loggedOut) {
        if (state.accountDeleted) snackbar.showSnackbar(deletedText)
        if (state.accountDeleted || state.loggedOut) onSignedOut()
    }

    val messageText = state.message?.let {
        stringResource(
            when (it) {
                ProfileMessage.NAME_SAVED -> R.string.profile_name_saved
                ProfileMessage.PASSWORD_CHANGED -> R.string.profile_password_changed
                ProfileMessage.EXPORT_SAVED -> R.string.profile_export_saved
                ProfileMessage.INVALID_NAME -> R.string.error_name
                ProfileMessage.INVALID_PASSWORD -> R.string.error_password
            },
        )
    }
    LaunchedEffect(messageText) {
        if (messageText != null) {
            snackbar.showSnackbar(messageText)
            vm.messageShown()
        }
    }

    Column(modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp)) {
        Text(stringResource(R.string.profile_title), style = MaterialTheme.typography.headlineSmall,
            modifier = Modifier.semantics { heading() })
        ErrorBanner(state.error, Modifier.padding(vertical = 8.dp))
        state.profile?.let { Text(it.email, style = MaterialTheme.typography.bodyMedium) }

        OutlinedTextField(
            value = name,
            onValueChange = { name = it },
            label = { Text(stringResource(R.string.field_name)) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().padding(top = 16.dp),
        )
        OutlinedButton(onClick = { vm.saveName(name) }, modifier = Modifier.padding(top = 8.dp)) {
            Text(stringResource(R.string.profile_save_name))
        }

        SectionDivider()
        Text(stringResource(R.string.profile_change_password), style = MaterialTheme.typography.titleMedium,
            modifier = Modifier.semantics { heading() })
        PasswordField(stringResource(R.string.field_current_password), currentPassword, { currentPassword = it }, false)
        PasswordField(stringResource(R.string.field_new_password), newPassword, { newPassword = it }, false)
        OutlinedButton(
            onClick = {
                vm.changePassword(currentPassword, newPassword)
                currentPassword = ""
                newPassword = ""
            },
            modifier = Modifier.padding(top = 8.dp),
        ) { Text(stringResource(R.string.profile_change_password)) }

        SectionDivider()
        Text(stringResource(R.string.profile_consents), style = MaterialTheme.typography.titleMedium,
            modifier = Modifier.semantics { heading() })
        state.consents.forEach { consent ->
            Text(
                stringResource(R.string.profile_consent_item, consent.consentType, consent.version) +
                    if (consent.revokedAt != null) " " + stringResource(R.string.profile_consent_revoked) else "",
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.padding(vertical = 2.dp),
            )
        }

        SectionDivider()
        Text(stringResource(R.string.profile_privacy), style = MaterialTheme.typography.titleMedium,
            modifier = Modifier.semantics { heading() })
        OutlinedButton(onClick = vm::requestExport, modifier = Modifier.padding(top = 8.dp)) {
            Text(stringResource(R.string.profile_export))
        }
        Button(
            onClick = { confirmDelete = true },
            colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
            modifier = Modifier.padding(top = 8.dp),
        ) { Text(stringResource(R.string.profile_delete)) }

        SectionDivider()
        TextButton(onClick = vm::logout) { Text(stringResource(R.string.profile_logout)) }
    }

    if (confirmDelete) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            title = { Text(stringResource(R.string.profile_delete_title)) },
            text = {
                Column {
                    Text(stringResource(R.string.profile_delete_body))
                    PasswordField(stringResource(R.string.field_current_password), deletePassword, { deletePassword = it }, false)
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        vm.deleteAccount(deletePassword)
                        confirmDelete = false
                        deletePassword = ""
                    },
                    enabled = deletePassword.isNotEmpty(),
                ) { Text(stringResource(R.string.profile_delete_confirm), color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { confirmDelete = false }) { Text(stringResource(R.string.cancel)) } },
        )
    }
}
