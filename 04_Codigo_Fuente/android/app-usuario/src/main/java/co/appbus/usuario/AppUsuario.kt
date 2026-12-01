package co.appbus.usuario

import android.app.Application
import co.appbus.core.api.ApiClient
import co.appbus.core.api.AppBusApi
import co.appbus.core.realtime.LiveBusSocket
import co.appbus.core.session.KeystoreTokenStore

/** Dependencias de la app, creadas una sola vez. */
class AppContainer(application: Application) {
    val client = ApiClient(BuildConfig.API_BASE_URL, KeystoreTokenStore(application))
    val api = AppBusApi(client)
    val socket = LiveBusSocket(BuildConfig.API_BASE_URL, client.http)
}

class AppUsuario : Application() {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
    }
}
