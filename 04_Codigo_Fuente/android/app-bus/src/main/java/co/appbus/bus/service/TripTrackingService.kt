package co.appbus.bus.service

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import co.appbus.bus.BuildConfig
import co.appbus.bus.MainActivity
import co.appbus.bus.R
import co.appbus.bus.container
import co.appbus.bus.domain.CurrentTrip
import co.appbus.bus.domain.FlushResult
import co.appbus.bus.domain.IdGenerator
import co.appbus.bus.domain.PositionSampler
import co.appbus.bus.domain.QueuedPosition
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/** Estado visible del envío de la ubicación (sin coordenadas). */
data class TrackingStatus(
    val running: Boolean = false,
    val lastSentAtMs: Long? = null,
    val pendingPositions: Int = 0,
    val offline: Boolean = false,
    val tripClosedRemotely: Boolean = false,
    /** Última posición válida del GPS, solo en memoria, para mostrar al conductor su tramo. */
    val lastPosition: co.appbus.core.api.LatLng? = null,
)

/**
 * Servicio en primer plano (tipo `location`) que, solo mientras hay un viaje en curso,
 * toma la posición del GPS, la guarda en una cola persistente y la envía por lotes.
 * También sincroniza los abordajes pendientes y renueva las claves del QR.
 * Lo inicia el conductor desde la app; la notificación permanece mientras se envía.
 */
class TripTrackingService : Service() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var syncJob: Job? = null
    private var trip: CurrentTrip? = null
    private var locationManager: LocationManager? = null
    private var clockOffsetMs = 0L

    private val listener = LocationListener { location -> onLocation(location) }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (!hasLocationPermission()) {
            stopTracking()
            return START_NOT_STICKY
        }
        // Se llama a startForeground de inmediato, como exige Android, con un texto genérico.
        if (!enterForeground(null)) return START_NOT_STICKY

        scope.launch {
            val current = container.currentTrip.read()
            if (current == null) {
                stopTracking()
                return@launch
            }
            trip = current
            clockOffsetMs = container.keys.read()?.clockOffsetMs ?: 0L
            launch(Dispatchers.Main) {
                enterForeground(current)
                startLocationUpdates()
            }
            startSyncLoop()
        }
        return START_STICKY
    }

    private fun enterForeground(current: CurrentTrip?): Boolean = try {
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION else 0
        ServiceCompat.startForeground(this, NOTIFICATION_ID, notification(current), type)
        _status.value = _status.value.copy(running = true, tripClosedRemotely = false)
        true
    } catch (e: Exception) {
        // Android no permite iniciarlo desde segundo plano (por ejemplo, al reiniciarlo el sistema).
        stopSelf()
        false
    }

    private fun startLocationUpdates() {
        if (!hasLocationPermission()) return
        val manager = getSystemService(Context.LOCATION_SERVICE) as LocationManager
        locationManager = manager
        val provider = when {
            manager.isProviderEnabled(LocationManager.GPS_PROVIDER) -> LocationManager.GPS_PROVIDER
            manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER) -> LocationManager.NETWORK_PROVIDER
            else -> LocationManager.GPS_PROVIDER
        }
        try {
            manager.requestLocationUpdates(provider, BuildConfig.LOCATION_INTERVAL_MS, 0f, listener, Looper.getMainLooper())
        } catch (e: SecurityException) {
            stopTracking()
        } catch (e: IllegalArgumentException) {
            // Proveedor no disponible en este teléfono.
            stopTracking()
        }
    }

    private fun onLocation(location: Location) {
        val current = trip ?: return
        val point = PositionSampler.toPoint(
            id = IdGenerator.Random.next(),
            lat = location.latitude,
            lng = location.longitude,
            accuracyMeters = if (location.hasAccuracy()) location.accuracy.toDouble() else null,
            speedMps = if (location.hasSpeed()) location.speed.toDouble() else null,
            headingDeg = if (location.hasBearing()) location.bearing.toDouble() else null,
            recordedAtLocalMs = location.time,
            clockOffsetMs = clockOffsetMs,
        ) ?: return
        _status.value = _status.value.copy(lastPosition = co.appbus.core.api.LatLng(point.lat, point.lng))
        scope.launch { container.positions.add(QueuedPosition(current.tripId, point)) }
    }

    private fun startSyncLoop() {
        if (syncJob?.isActive == true) return
        syncJob = scope.launch {
            var lastKeysRefresh = 0L
            while (isActive) {
                val c = container
                val online = c.isOnline()
                if (online && System.currentTimeMillis() - lastKeysRefresh > BuildConfig.KEYS_REFRESH_MS) {
                    runCatching { c.refreshKeys() }.onSuccess {
                        lastKeysRefresh = System.currentTimeMillis()
                        clockOffsetMs = it.clockOffsetMs
                    }
                }
                val result = c.positionUploader.flush()
                c.boardingUploader.flush()
                val pending = c.positions.size()
                _status.value = _status.value.copy(
                    pendingPositions = pending,
                    offline = result == FlushResult.RetryLater,
                    lastSentAtMs = if (result is FlushResult.Done && result.sent > 0) System.currentTimeMillis() else _status.value.lastSentAtMs,
                )
                when (result) {
                    is FlushResult.TripClosed -> if (result.tripId == trip?.tripId) {
                        // El viaje se cerró desde otro lugar (por ejemplo, un administrador).
                        c.currentTrip.write(null)
                        _status.value = _status.value.copy(tripClosedRemotely = true)
                        launch(Dispatchers.Main) { stopTracking() }
                        return@launch
                    }
                    FlushResult.SessionLost -> {
                        launch(Dispatchers.Main) { stopTracking() }
                        return@launch
                    }
                    else -> Unit
                }
                delay(BuildConfig.SYNC_INTERVAL_MS)
            }
        }
    }

    private fun stopTracking() {
        locationManager?.removeUpdates(listener)
        locationManager = null
        syncJob?.cancel()
        _status.value = _status.value.copy(running = false, lastPosition = null)
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        locationManager?.removeUpdates(listener)
        _status.value = _status.value.copy(running = false)
        scope.cancel()
        super.onDestroy()
    }

    private fun hasLocationPermission() =
        ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

    private fun notification(current: CurrentTrip?): Notification {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL_ID, getString(R.string.notification_channel), NotificationManager.IMPORTANCE_LOW),
        )
        val open = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val text = current?.let { getString(R.string.notification_text, it.busCode, it.routeCode ?: "") }
            ?: getString(R.string.notification_text_generic)
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setContentTitle(getString(R.string.notification_title))
            .setContentText(text)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setContentIntent(open)
            .build()
    }

    companion object {
        private const val CHANNEL_ID = "viaje"
        private const val NOTIFICATION_ID = 1

        private val _status = MutableStateFlow(TrackingStatus())
        val status: StateFlow<TrackingStatus> = _status.asStateFlow()

        /** Debe llamarse con la app en primer plano y el permiso de ubicación concedido. */
        fun start(context: Context) {
            ContextCompat.startForegroundService(context, Intent(context, TripTrackingService::class.java))
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, TripTrackingService::class.java))
        }
    }
}
