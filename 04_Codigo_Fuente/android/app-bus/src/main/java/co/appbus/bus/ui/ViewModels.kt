package co.appbus.bus.ui

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.appbus.bus.BuildConfig
import co.appbus.bus.ConductorContainer
import co.appbus.bus.domain.BoardingSyncSummary
import co.appbus.bus.domain.ConsentRules
import co.appbus.bus.domain.CurrentTrip
import co.appbus.bus.domain.ScanDebouncer
import co.appbus.bus.domain.ScanOutcome
import co.appbus.bus.domain.Validation
import co.appbus.core.api.ApiException
import co.appbus.core.api.AvailableBus
import co.appbus.core.api.AvailableRoute
import co.appbus.core.api.NetworkException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/** Inicia o detiene el servicio de ubicación (en pruebas se sustituye). */
interface TrackingController {
    fun start()
    fun stop()
}

// ===================================================================== inicio de sesión

data class LoginState(
    val busy: Boolean = false,
    val error: UiError? = null,
    val invalidEmail: Boolean = false,
    val done: Boolean = false,
)

class LoginViewModel(private val c: ConductorContainer) : ViewModel() {
    private val _state = MutableStateFlow(LoginState())
    val state: StateFlow<LoginState> = _state.asStateFlow()

    fun login(email: String, password: String) {
        if (!Validation.email(email) || !Validation.password(password)) {
            _state.update { it.copy(invalidEmail = true) }
            return
        }
        _state.update { it.copy(busy = true, error = null, invalidEmail = false) }
        viewModelScope.launch {
            try {
                c.api.login(email.trim(), password)
                if (c.api.me().role != ROLE_BUS) {
                    c.api.logout()
                    _state.update { it.copy(busy = false, error = UiError.WrongRole) }
                } else {
                    _state.update { it.copy(busy = false, done = true) }
                }
            } catch (e: Exception) {
                _state.update { it.copy(busy = false, error = e.toUiError()) }
            }
        }
    }
}

// ===================================================================== consentimiento

data class ConsentState(
    val busy: Boolean = false,
    val error: UiError? = null,
    val accepted: Boolean = false,
    val signedOut: Boolean = false,
    val version: String = BuildConfig.BUS_LOCATION_CONSENT_VERSION,
)

class ConsentViewModel(private val c: ConductorContainer) : ViewModel() {
    private val _state = MutableStateFlow(ConsentState())
    val state: StateFlow<ConsentState> = _state.asStateFlow()

    init {
        viewModelScope.launch { _state.update { it.copy(version = c.consentVersion.busLocation()) } }
    }

    fun accept() {
        _state.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            try {
                c.busApi.acceptConsent(ConsentRules.BUS_LOCATION, c.consentVersion.busLocation())
                _state.update { it.copy(busy = false, accepted = true) }
            } catch (e: Exception) {
                _state.update { it.copy(busy = false, error = e.toUiError()) }
            }
        }
    }

    /** Sin el consentimiento no se puede operar como conductor: se cierra la sesión. */
    fun decline() {
        viewModelScope.launch {
            c.api.logout()
            c.clearLocalData()
            _state.update { it.copy(signedOut = true) }
        }
    }
}

// ===================================================================== viaje

data class TripState(
    val loading: Boolean = true,
    val busy: Boolean = false,
    val trip: CurrentTrip? = null,
    val buses: List<AvailableBus> = emptyList(),
    val routes: List<AvailableRoute> = emptyList(),
    val selectedBusId: String? = null,
    val selectedRouteId: String? = null,
    val keysReady: Boolean = false,
    val pendingBoardings: Int = 0,
    val lastSync: BoardingSyncSummary? = null,
    /** Sin conexión: se muestra el viaje guardado en el teléfono y se puede seguir escaneando. */
    val offline: Boolean = false,
    val error: UiError? = null,
    val needsConsent: Boolean = false,
    val signedOut: Boolean = false,
    /** Trazado de la ruta del viaje, para calcular el tramo actual. */
    val route: co.appbus.bus.domain.DriverRoute? = null,
) {
    val canStart get() = trip == null && selectedBusId != null && selectedRouteId != null && !busy
}

class TripViewModel(private val c: ConductorContainer, private val tracking: TrackingController) : ViewModel() {
    private val _state = MutableStateFlow(TripState())
    val state: StateFlow<TripState> = _state.asStateFlow()

    init {
        load()
        viewModelScope.launch {
            while (isActive) {
                _state.update { it.copy(pendingBoardings = c.boardings.size()) }
                delay(PENDING_REFRESH_MS)
            }
        }
    }

    fun load() {
        _state.update { it.copy(loading = true, error = null) }
        viewModelScope.launch {
            try {
                if (c.api.me().role != ROLE_BUS) {
                    signOut(UiError.WrongRole)
                    return@launch
                }
                if (!ConsentRules.hasBusLocation(c.api.consents().items, c.consentVersion.busLocation())) {
                    _state.update { it.copy(loading = false, needsConsent = true) }
                    return@launch
                }
                val response = c.busApi.activeTrip()
                val trip = response.activeTrip?.let { CurrentTrip(it.id, it.busCode, it.routeId, it.routeCode) }
                val local = c.currentTrip.read()
                if (trip == null && local != null) {
                    // El servidor ya no tiene el viaje abierto (lo cerró un administrador, por ejemplo).
                    tracking.stop()
                    c.positions.removeIf { it.tripId == local.tripId }
                }
                c.currentTrip.write(trip)
                val keysReady = runCatching { c.refreshKeys() }.isSuccess || c.keys.read() != null
                val route = trip?.let { runCatching { co.appbus.bus.domain.DriverRoute(c.api.route(it.routeId)) }.getOrNull() }
                _state.update {
                    it.copy(
                        loading = false,
                        offline = false,
                        trip = trip,
                        buses = response.availableBuses,
                        routes = response.availableRoutes,
                        selectedBusId = it.selectedBusId?.takeIf { id -> response.availableBuses.any { b -> b.id == id } }
                            ?: response.availableBuses.singleOrNull()?.id,
                        selectedRouteId = it.selectedRouteId?.takeIf { id -> response.availableRoutes.any { r -> r.id == id } },
                        keysReady = keysReady,
                        route = route,
                    )
                }
                syncBoardings()
            } catch (e: NetworkException) {
                // Sin conexión se puede seguir con el viaje guardado (escanear y acumular posiciones).
                _state.update {
                    it.copy(
                        loading = false,
                        offline = true,
                        trip = c.currentTrip.read(),
                        keysReady = c.keys.read() != null,
                        error = UiError.NoConnection,
                    )
                }
            } catch (e: Exception) {
                _state.update { it.copy(loading = false, error = e.toUiError()) }
            }
        }
    }

    fun selectBus(id: String) = _state.update { it.copy(selectedBusId = id) }
    fun selectRoute(id: String) = _state.update { it.copy(selectedRouteId = id) }

    /** La pantalla llama a esto después de obtener el permiso de ubicación. */
    fun startTrip() {
        val s = _state.value
        val busId = s.selectedBusId ?: return
        val routeId = s.selectedRouteId ?: return
        if (!s.canStart) return
        _state.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            try {
                val started = c.busApi.startTrip(busId, routeId)
                val trip = CurrentTrip(
                    tripId = started.id,
                    busCode = s.buses.firstOrNull { it.id == busId }?.code.orEmpty(),
                    routeId = routeId,
                    routeCode = s.routes.firstOrNull { it.id == routeId }?.code,
                )
                c.currentTrip.write(trip)
                if (c.keys.read() == null) runCatching { c.refreshKeys() }
                tracking.start()
                val route = runCatching { co.appbus.bus.domain.DriverRoute(c.api.route(routeId)) }.getOrNull()
                _state.update { it.copy(busy = false, trip = trip, keysReady = c.keys.read() != null, route = route) }
            } catch (e: ApiException) {
                _state.update { it.copy(busy = false, error = e.toUiError()) }
                if (e.isConflict) load()
            } catch (e: Exception) {
                _state.update { it.copy(busy = false, error = e.toUiError()) }
            }
        }
    }

    /** Reanuda el envío si hay un viaje abierto y el servicio no está activo (por ejemplo, tras reiniciar el teléfono). */
    fun resumeTrackingIfNeeded(running: Boolean) {
        if (_state.value.trip != null && !running) tracking.start()
    }

    fun endTrip() {
        val trip = _state.value.trip ?: return
        _state.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            // Antes de cerrar se intenta enviar lo pendiente; lo que no salga se descarta con el viaje.
            c.positionUploader.flush()
            try {
                c.busApi.endTrip(trip.tripId)
            } catch (e: ApiException) {
                // 404/409: el viaje ya estaba cerrado; para el conductor el resultado es el mismo.
                if (e.statusCode != 404 && e.statusCode != 409) {
                    _state.update { it.copy(busy = false, error = e.toUiError()) }
                    return@launch
                }
            } catch (e: Exception) {
                _state.update { it.copy(busy = false, error = e.toUiError()) }
                return@launch
            }
            tracking.stop()
            c.positions.removeIf { it.tripId == trip.tripId }
            c.currentTrip.write(null)
            _state.update { it.copy(busy = false, trip = null, selectedRouteId = null, route = null) }
            load()
        }
    }

    fun syncNow() {
        viewModelScope.launch { syncBoardings() }
    }

    private suspend fun syncBoardings() {
        c.boardingUploader.flush()
        _state.update { it.copy(pendingBoardings = c.boardings.size(), lastSync = c.boardingUploader.lastSummary) }
    }

    fun logout() {
        if (_state.value.trip != null) return
        viewModelScope.launch {
            _state.update { it.copy(busy = true) }
            c.api.logout()
            signOut(null)
        }
    }

    private suspend fun signOut(error: UiError?) {
        tracking.stop()
        if (error != null) c.api.logout()
        c.clearLocalData()
        _state.update { it.copy(loading = false, busy = false, signedOut = true, error = error) }
    }

    private companion object {
        const val PENDING_REFRESH_MS = 3_000L
    }
}

// ===================================================================== escáner

data class ScanState(
    val result: ScanOutcome? = null,
    val keysReady: Boolean = true,
    val tripId: String? = null,
)

class ScanViewModel(private val c: ConductorContainer, private val clock: () -> Long = System::currentTimeMillis) : ViewModel() {
    private val _state = MutableStateFlow(ScanState())
    val state: StateFlow<ScanState> = _state.asStateFlow()
    private val debouncer = ScanDebouncer()
    private var processing = false

    init {
        viewModelScope.launch {
            _state.update { it.copy(keysReady = c.keys.read() != null, tripId = c.currentTrip.read()?.tripId) }
        }
    }

    /** Texto leído por la cámara. Mientras se muestra un resultado no se procesa otro. */
    fun onCode(text: String) {
        if (processing || _state.value.result != null) return
        if (!debouncer.shouldProcess(text, clock())) return
        processing = true
        viewModelScope.launch {
            val online = c.isOnline()
            val outcome = c.scanner.process(text, c.currentTrip.read()?.tripId, online)
            _state.update { it.copy(result = outcome) }
            processing = false
            if (outcome == ScanOutcome.Accepted && online) launch { c.boardingUploader.flush() }
            delay(RESULT_VISIBLE_MS)
            _state.update { it.copy(result = null) }
        }
    }

    private companion object {
        const val RESULT_VISIBLE_MS = 2_500L
    }
}

const val ROLE_BUS = "BUS"
