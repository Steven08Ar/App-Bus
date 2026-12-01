package co.appbus.bus

import android.app.Application
import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import co.appbus.bus.domain.BoardingGuard
import co.appbus.bus.domain.BoardingUploader
import co.appbus.bus.domain.CurrentTrip
import co.appbus.bus.domain.FileTextStorage
import co.appbus.bus.domain.GuardState
import co.appbus.bus.domain.JsonValueStore
import co.appbus.bus.domain.KeyRing
import co.appbus.bus.domain.PersistentQueue
import co.appbus.bus.domain.PositionUploader
import co.appbus.bus.domain.QrVerifier
import co.appbus.bus.domain.QueuedPosition
import co.appbus.bus.domain.ScanProcessor
import co.appbus.core.api.ApiClient
import co.appbus.core.api.AppBusApi
import co.appbus.core.api.BoardingEvent
import co.appbus.core.api.BusOperatorApi
import co.appbus.core.session.KeystoreTokenStore
import java.io.File

/** Dependencias de la app, creadas una sola vez. Los datos locales viven en el almacenamiento privado. */
class ConductorContainer(private val application: Application) {
    val client = ApiClient(BuildConfig.API_BASE_URL, KeystoreTokenStore(application))
    val api = AppBusApi(client)
    val busApi = BusOperatorApi(client)

    private val dir = File(application.filesDir, "conductor")
    private fun storage(name: String) = FileTextStorage(File(dir, name))

    val keys = JsonValueStore(storage("claves-qr.json"), KeyRing.serializer())
    val currentTrip = JsonValueStore(storage("viaje.json"), CurrentTrip.serializer())
    val guard = BoardingGuard(JsonValueStore(storage("reglas-abordaje.json"), GuardState.serializer()))
    val positions = PersistentQueue(storage("posiciones.json"), QueuedPosition.serializer(), MAX_QUEUED_POSITIONS)
    val boardings = PersistentQueue(storage("abordajes.json"), BoardingEvent.serializer(), MAX_QUEUED_BOARDINGS)

    val positionUploader = PositionUploader(busApi, positions)
    val boardingUploader = BoardingUploader(busApi, boardings)
    val scanner = ScanProcessor(QrVerifier(), keys, guard, boardings)
    val consentVersion = co.appbus.bus.domain.ConsentVersionProvider(
        fetch = { api.policyVersions().busLocationConsentVersion },
        fallback = BuildConfig.BUS_LOCATION_CONSENT_VERSION,
    )

    /** Descarga las claves públicas del QR y mide el desfase con el reloj del servidor. */
    suspend fun refreshKeys(): KeyRing {
        val ring = KeyRing.from(busApi.qrPublicKeys(), System.currentTimeMillis())
        keys.write(ring)
        return ring
    }

    fun isOnline(): Boolean {
        val cm = application.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val caps = cm.getNetworkCapabilities(cm.activeNetwork) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
    }

    /** Al cerrar sesión no queda nada del conductor ni de los QR leídos en el teléfono. */
    suspend fun clearLocalData() {
        positions.clear()
        boardings.clear()
        guard.reset()
        currentTrip.write(null)
        keys.write(null)
    }

    companion object {
        /** Unas 2,8 horas de recorrido sin señal a una posición cada 5 s. */
        const val MAX_QUEUED_POSITIONS = 2000
        const val MAX_QUEUED_BOARDINGS = 5000
    }
}

class AppConductor : Application() {
    lateinit var container: ConductorContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = ConductorContainer(this)
    }
}

val Context.container: ConductorContainer get() = (applicationContext as AppConductor).container
