package co.appbus.usuario.ui

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.appbus.core.api.ApiException
import co.appbus.core.api.AppBusApi
import co.appbus.core.api.Consent
import co.appbus.core.api.QrTokenResponse
import co.appbus.core.api.RegisterRequest
import co.appbus.core.api.RouteDetail
import co.appbus.core.api.StopEtaResponse
import co.appbus.core.api.UpdateMeRequest
import co.appbus.core.api.UserProfile
import co.appbus.core.realtime.LiveBusSocket
import co.appbus.core.realtime.LiveEvent
import co.appbus.usuario.domain.BusState
import co.appbus.usuario.domain.LiveBuses
import co.appbus.usuario.domain.QrSchedule
import co.appbus.usuario.domain.Validation
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

// ===================================================================== sesión

enum class FieldError { NAME, EMAIL, PASSWORD, ACCEPTANCE }

data class AuthState(
    val loading: Boolean = false,
    val error: UiError? = null,
    val fieldErrors: Set<FieldError> = emptySet(),
    val authenticated: Boolean = false,
)

class AuthViewModel(
    private val api: AppBusApi,
    private val privacyPolicyVersion: String,
) : ViewModel() {
    private val _state = MutableStateFlow(AuthState())
    val state: StateFlow<AuthState> = _state.asStateFlow()

    fun register(name: String, email: String, password: String, accepted: Boolean) {
        val errors = buildSet {
            if (!Validation.isValidName(name)) add(FieldError.NAME)
            if (!Validation.isValidEmail(email)) add(FieldError.EMAIL)
            if (!Validation.isValidPassword(password)) add(FieldError.PASSWORD)
            if (!accepted) add(FieldError.ACCEPTANCE)
        }
        if (errors.isNotEmpty()) {
            _state.update { it.copy(fieldErrors = errors, error = null) }
            return
        }
        run {
            api.register(RegisterRequest(name.trim(), email.trim().lowercase(), password, privacyPolicyVersion))
        }
    }

    fun login(email: String, password: String) {
        val errors = buildSet {
            if (!Validation.isValidEmail(email)) add(FieldError.EMAIL)
            if (password.isEmpty()) add(FieldError.PASSWORD)
        }
        if (errors.isNotEmpty()) {
            _state.update { it.copy(fieldErrors = errors, error = null) }
            return
        }
        run { api.login(email.trim().lowercase(), password) }
    }

    private fun run(block: suspend () -> Unit) {
        _state.update { it.copy(loading = true, error = null, fieldErrors = emptySet()) }
        viewModelScope.launch {
            try {
                block()
                _state.update { it.copy(loading = false, authenticated = true) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(loading = false, error = e.toUiError()) }
            }
        }
    }
}

// ===================================================================== mapa

data class MapState(
    val loading: Boolean = true,
    val routes: List<RouteDetail> = emptyList(),
    val buses: Map<String, BusState> = emptyMap(),
    val nowMs: Long = 0,
    val live: Boolean = false,
    val error: UiError? = null,
)

class MapViewModel(
    private val api: AppBusApi,
    private val socket: LiveBusSocket,
    private val clock: () -> Long = System::currentTimeMillis,
) : ViewModel() {
    private val _state = MutableStateFlow(MapState(nowMs = clock()))
    val state: StateFlow<MapState> = _state.asStateFlow()
    private var liveJob: Job? = null

    init {
        load()
        // Recalcula cada 10 s qué buses están desactualizados.
        viewModelScope.launch {
            while (isActive) {
                delay(10_000)
                _state.update { it.copy(nowMs = clock()) }
            }
        }
    }

    fun load() {
        _state.update { it.copy(loading = true, error = null) }
        viewModelScope.launch {
            try {
                val routes = api.routes().filter { it.isActive }.map { api.route(it.id) }
                val snapshot = api.liveBuses()
                _state.update {
                    it.copy(
                        loading = false,
                        routes = routes,
                        buses = LiveBuses.fromSnapshot(snapshot.items),
                        nowMs = clock(),
                    )
                }
                startLive(routes.map { it.id })
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                // Si falla la red, se conserva lo último conocido y se informa.
                _state.update { it.copy(loading = false, error = e.toUiError()) }
            }
        }
    }

    private fun startLive(routeIds: List<String>) {
        liveJob?.cancel()
        liveJob = viewModelScope.launch {
            var backoffMs = 2_000L
            while (isActive) {
                // Token vigente (se renueva si está por caducar o si el servidor cerró con 4001).
                val token = try {
                    api.client.validAccessToken()
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Exception) {
                    null
                }
                if (token != null) {
                    connectOnce(token, routeIds) { backoffMs = 2_000L }
                }
                _state.update { it.copy(live = false) }
                delay(backoffMs)
                backoffMs = (backoffMs * 2).coerceAtMost(30_000)
            }
        }
    }

    private suspend fun connectOnce(token: String, routeIds: List<String>, onConnected: () -> Unit) {
        socket.connect(token, routeIds).collect { event ->
            when (event) {
                LiveEvent.Connected -> {
                    onConnected()
                    _state.update { it.copy(live = true) }
                }
                is LiveEvent.Position -> _state.update {
                    it.copy(buses = LiveBuses.apply(it.buses, event.update), nowMs = clock(), live = true)
                }
                is LiveEvent.TripEnded -> _state.update {
                    it.copy(buses = LiveBuses.remove(it.buses, event.tripId))
                }
                LiveEvent.Unauthorized -> Unit // el token se renueva en la siguiente vuelta
            }
        }
    }
}

// ===================================================================== parada

data class StopState(
    val loading: Boolean = true,
    val data: StopEtaResponse? = null,
    val error: UiError? = null,
)

class StopViewModel(private val api: AppBusApi, private val stopId: String) : ViewModel() {
    private val _state = MutableStateFlow(StopState())
    val state: StateFlow<StopState> = _state.asStateFlow()

    init {
        viewModelScope.launch {
            while (isActive) {
                refresh()
                delay(15_000)
            }
        }
    }

    suspend fun refresh() {
        try {
            val data = api.stopEta(stopId)
            _state.update { StopState(loading = false, data = data) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _state.update { it.copy(loading = false, error = e.toUiError()) }
        }
    }
}

// ===================================================================== QR

data class QrState(
    val token: QrTokenResponse? = null,
    val secondsLeft: Long = 0,
    val loading: Boolean = true,
    val error: UiError? = null,
)

class QrViewModel(
    private val api: AppBusApi,
    private val clock: () -> Long = System::currentTimeMillis,
    autoTick: Boolean = true,
) : ViewModel() {
    private val _state = MutableStateFlow(QrState())
    val state: StateFlow<QrState> = _state.asStateFlow()
    private var waitUntilMs = 0L

    init {
        if (autoTick) viewModelScope.launch {
            while (isActive) {
                tick()
                delay(1_000)
            }
        }
    }

    /** Un paso del reloj: actualiza la cuenta atrás y renueva el código si toca. */
    suspend fun tick() {
        val now = clock()
        val current = _state.value.token
        if (current != null) {
            _state.update { it.copy(secondsLeft = QrSchedule.secondsLeft(current.expiresAt, now)) }
        }
        val needsToken = current == null || QrSchedule.shouldRenew(current.expiresAt, now)
        if (!needsToken || now < waitUntilMs) return
        try {
            val token = api.qrToken()
            _state.update {
                QrState(token = token, secondsLeft = QrSchedule.secondsLeft(token.expiresAt, clock()), loading = false)
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (e is ApiException && e.isRateLimited) {
                waitUntilMs = now + QrSchedule.RATE_LIMIT_WAIT_SECONDS * 1000
            } else {
                waitUntilMs = now + 5_000
            }
            _state.update { it.copy(loading = false, error = e.toUiError()) }
        }
    }
}

// ===================================================================== perfil y privacidad

data class ProfileState(
    val loading: Boolean = true,
    val profile: UserProfile? = null,
    val consents: List<Consent> = emptyList(),
    val message: ProfileMessage? = null,
    val error: UiError? = null,
    val exportJson: String? = null,
    val accountDeleted: Boolean = false,
    val loggedOut: Boolean = false,
)

enum class ProfileMessage { NAME_SAVED, PASSWORD_CHANGED, EXPORT_SAVED, INVALID_NAME, INVALID_PASSWORD }

class ProfileViewModel(private val api: AppBusApi) : ViewModel() {
    private val _state = MutableStateFlow(ProfileState())
    val state: StateFlow<ProfileState> = _state.asStateFlow()

    init {
        load()
    }

    fun load() = launchSafe {
        val profile = api.me()
        val consents = api.consents().items
        _state.update { it.copy(loading = false, profile = profile, consents = consents) }
    }

    fun saveName(name: String) {
        if (!Validation.isValidName(name)) return _state.update { it.copy(message = ProfileMessage.INVALID_NAME) }
        launchSafe {
            val profile = api.updateMe(UpdateMeRequest(name = name.trim()))
            _state.update { it.copy(profile = profile, message = ProfileMessage.NAME_SAVED) }
        }
    }

    /** Al cambiar la contraseña el backend cierra las demás sesiones; esta se vuelve a abrir. */
    fun changePassword(current: String, new: String) {
        if (!Validation.isValidPassword(new)) {
            return _state.update { it.copy(message = ProfileMessage.INVALID_PASSWORD) }
        }
        launchSafe {
            val email = _state.value.profile?.email ?: api.me().email
            api.updateMe(UpdateMeRequest(currentPassword = current, newPassword = new))
            api.login(email, new)
            _state.update { it.copy(message = ProfileMessage.PASSWORD_CHANGED) }
        }
    }

    fun requestExport() = launchSafe {
        val json = api.exportMyData()
        _state.update { it.copy(exportJson = json) }
    }

    fun exportHandled(saved: Boolean) =
        _state.update { it.copy(exportJson = null, message = if (saved) ProfileMessage.EXPORT_SAVED else null) }

    fun deleteAccount(password: String) = launchSafe {
        api.deleteMyAccount(password)
        _state.update { it.copy(accountDeleted = true) }
    }

    fun logout() = launchSafe {
        api.logout()
        _state.update { it.copy(loggedOut = true) }
    }

    fun messageShown() = _state.update { it.copy(message = null, error = null) }

    private fun launchSafe(block: suspend () -> Unit) {
        viewModelScope.launch {
            try {
                block()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(loading = false, error = e.toUiError()) }
            }
        }
    }
}
