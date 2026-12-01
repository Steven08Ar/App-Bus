# Apps Android de App Bus

Proyecto Gradle con el código común y las apps nativas de Android (Kotlin + Jetpack Compose, Material Design 3).
Consumen el backend único según su contrato (`02_Documentacion/API.md`).

| Módulo | Contenido |
| --- | --- |
| `core` | Cliente del API v1 (con renovación del token), sesión cifrada con el Android Keystore, WebSocket `/ws` y cálculos sobre el trazado de la ruta (sin Android: se prueban en la JVM) |
| `core-map` | Mapa MapLibre compartido con el seguimiento animado. Solo lo usan las apps que muestran mapa |
| `app-usuario` | App de estudiantes y comunidad universitaria (usa `core-map`) |
| `app-bus` | App del conductor (perfil BUS): viaje, envío de la ubicación y lectura del QR de abordaje (sin mapa: no carga MapLibre) |

**Tamaño de los APK release:** al separar el mapa en `core-map`, el del conductor pasó de 53,5 MB a 3,4 MB (MapLibre trae
unos 50 MB de librerías nativas para 4 arquitecturas). El de usuarios sigue en ~52 MB; publicar como App Bundle lo
reduce por arquitectura.

## App de usuarios: pantallas
- **Bienvenida, registro e inicio de sesión.** El registro exige aceptar la política de privacidad; los textos se
  empaquetan desde `08_Legal/` y se muestran como **borrador**.
- **Mapa:** rutas, paradas y buses en tiempo real (WebSocket), con selector de ruta, indicador de posición
  desactualizada, lista accesible con la próxima parada de cada bus y atribución de OpenStreetMap en un botón «i».
- **Parada:** llegada estimada de cada bus y cómo se calculó (posición actual o horario).
- **Mi QR:** código para abordar con cuenta regresiva y renovación automática; pantalla a máximo brillo.
- **Perfil:** nombre, contraseña, autorizaciones aceptadas, descarga de mis datos (JSON) y eliminación de la cuenta.

## Seguimiento animado (mapa de la app de usuarios)
- **Ruta seleccionada:** completa y atenuada; las demás rutas, desvanecidas.
- **Tramo actual del bus seguido** (parada anterior → siguiente), resaltado como un subrayado:
  - borde claro u oscuro según el tema;
  - la parte ya recorrida, tenue;
  - la parte pendiente, del color de la ruta y más brillante.
- **Flechas de sentido** que avanzan por la parte pendiente. Se separan según el zoom, así que se ven igual de densas.
- **Movimiento del bus:** se desliza por la calle entre posiciones reales; interpola el progreso sobre el trazado,
  en vez de cortar en línea recta. Gira según el rumbo de la calle, con un cono por delante, y queda gris y quieto si
  su posición está desactualizada.
- **Siguiente parada:** más grande y con un pulso suave.
- **Seguir bus:** se activa con el botón o tocando el bus; la cámara lo acompaña y se suelta al mover el mapa.
- **Reducir movimiento:** si la escala de animaciones del sistema es 0, no hay animaciones (saltos directos, flechas
  quietas, halo fijo). TalkBack lee «BUS-01 · próxima parada: X» en la lista.
- **Rendimiento:** un único bucle a ~30 cuadros por segundo solo cambia los datos de cinco fuentes GeoJSON y dos
  propiedades; las capas se crean una vez por estilo.
- **Datos del backend:** usa `progress` de las paradas y `previousStopId` / `nextStopId` del bus si el backend los
  envía, y los comprueba contra el trazado. Si faltan, el teléfono proyecta el bus y las paradas sobre la geometría
  (`core/route`).

## App del conductor (`app-bus`)
- **Inicio de sesión solo para el perfil BUS.** Con otro rol se muestra un aviso y se cierra la sesión.
- **Consentimiento `BUS_LOCATION`.** Si falta, se explica qué se envía y para qué antes de aceptarlo; quien no
  acepta sale de la sesión. La versión está en `BUS_LOCATION_CONSENT_VERSION` (BuildConfig) y debe coincidir con la
  del backend (`BUS_LOCATION_CONSENT_VERSION` o, si está vacía, `PRIVACY_POLICY_VERSION`).
- **Viaje.** Elige bus y ruta de `GET /trips/active`, inicia y termina el viaje (con confirmación).
- **Ubicación.** Un servicio en primer plano de tipo `location`, con notificación permanente, toma la posición del
  GPS cada 5 s solo mientras hay un viaje en curso. Las posiciones van a una cola persistente (máximo 2000, unas 2,8 h
  sin señal; si se llena se descartan las más antiguas) y se envían en lotes de hasta 200 por
  `POST /trips/:tripId/positions/batch`, idempotentes por `clientPointId`. Se descartan lecturas con precisión peor
  que 150 m y la hora se ajusta al reloj del servidor. Si el viaje se cierra desde la administración, el servicio se
  detiene solo.
- **Permisos, en este orden y con explicación previa:** ubicación precisa («mientras se usa la app»), notificaciones
  (Android 13+) y cámara al abrir el escáner. **No se pide ubicación en segundo plano**
  (`ACCESS_BACKGROUND_LOCATION`): el servicio en primer plano, iniciado por el conductor desde la app, sigue recibiendo
  la ubicación con la pantalla apagada. No se usan los servicios de Google Play (se usa `LocationManager`).
- **Escáner del QR** con CameraX y ZXing. La verificación es **sin conexión**, con las claves de
  `GET /qr/public-keys` (clave cruda Ed25519 de 32 bytes) guardadas en el teléfono y renovadas cada hora. Comprueba,
  según `02_Documentacion/API.md` §8.4:
  - formato `ab1`, `v = 1` y validez máxima de 120 s;
  - `kid` en estado `ACTIVE` o `VERIFY_ONLY` dentro de `verifyUntil`;
  - firma Ed25519;
  - vigencia con la tolerancia de reloj y el desfase medido con el servidor;
  - `jti` no usado antes en este teléfono;
  - un solo abordaje por estudiante y viaje.
- **Resultado:** pantalla completa **solo verde o roja**, con icono, texto, sonido y vibración distintos, y anuncio de
  TalkBack. Nunca muestra nombre ni correo (decisión #15b). El mismo QR no se vuelve a leer durante 10 s, para no
  marcar en rojo al estudiante que sigue mostrándolo.
- **Abordajes:** van a una cola persistente y se sincronizan con `POST /boardings/batch` y su `clientEventId`.
  Reenviar tras un corte no duplica nada, y un evento solo sale de la cola cuando el servidor lo ha procesado. Si un
  lote es rechazado por estructura (400), se envía de uno en uno para aislar el evento problemático.
- **Datos en el teléfono** (almacenamiento privado, sin copias de seguridad):
  - claves públicas del QR;
  - viaje en curso;
  - colas de posiciones y abordajes;
  - `jti` usados hasta que caducan;
  - un resumen SHA-256 de `viaje:estudiante` (no el identificador) para la regla de un abordaje por viaje.

  Todo se borra al cerrar sesión. No se registran en el log tokens, coordenadas ni QR.

## Requisitos
- Android Studio con el SDK de Android (plataforma 36). Gradle 8.13 se descarga con el wrapper.
- JDK 17 o superior para Gradle (sirve el que trae Android Studio en `jbr`).

## Compilar y probar
```powershell
cd 04_Codigo_Fuente/android
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
.\gradlew assembleDebug        # APK en app-usuario/ y app-bus/build/outputs/apk/debug/
.\gradlew testDebugUnitTest    # pruebas unitarias de core, app-usuario y app-bus
.\gradlew lintDebug            # lint de Android
```
La primera vez, Android Studio crea `local.properties` con la ruta del SDK (no se sube a git).

### Prueba de punta a punta de la app del conductor
`app-bus/src/test/.../RealBackendTest.kt` recorre el flujo completo contra un backend real con datos inventados:
registro de un estudiante, su QR, inicio de sesión del conductor, consentimiento, inicio de viaje, verificación sin
conexión del QR real, repetición y segundo QR rechazados, sincronización del abordaje, posiciones, bus visible en vivo
y fin del viaje. Se omite salvo que existan las variables `APPBUS_E2E_URL`, `APPBUS_E2E_BUS_EMAIL`,
`APPBUS_E2E_BUS_PASSWORD` (cuenta BUS de prueba) y `APPBUS_E2E_POLICY` (versión de la política). Nunca uses
credenciales reales.

## Ejecutar contra el backend local
- **Emulador:** en debug la app usa `http://10.0.2.2:3002` (el equipo anfitrión visto desde el emulador). Arranca el
  backend con `PORT=3002` o cambia `API_BASE_URL` en `app-usuario/build.gradle.kts`.
- **Celular físico por USB:** con la depuración USB activada, redirige los puertos y compila apuntando a `localhost`,
  sin editar código:
  ```powershell
  adb reverse tcp:3000 tcp:3000; adb reverse tcp:8080 tcp:8080
  .\gradlew installDebug "-Pappbus.api=http://localhost:3000" "-Pappbus.mapas=http://localhost:8080"
  ```
  (`appbus.api` y `appbus.mapas` solo cambian la compilación debug; por defecto son las direcciones del emulador.)
- El tráfico HTTP sin cifrar solo está permitido en debug y solo hacia `10.0.2.2` y `localhost`. En release, solo HTTPS.
- Datos de prueba: `npm run sembrar` en `04_Codigo_Fuente/simulador` (con `--simular` para ver buses moviéndose).

## Mapa
- El estilo es configurable por tipo de compilación (`MAP_STYLE_URL_CLARO`, `MAP_STYLE_URL_OSCURO`,
  `MAP_STYLE_ENABLED`). En debug usa el mapa propio servido por `04_Codigo_Fuente/mapas` (`npm run servir`, puerto
  8080). Si ese servidor no responde, o con `MAP_STYLE_ENABLED=false`, la app dibuja un fondo neutro sin teselas de
  terceros, y encima las rutas, paradas y buses.
- **PMTiles:** MapLibre Android admite fuentes PMTiles desde la versión 11.8.0 (la 13.8.0 que usa la app las
  soporta) con el esquema `pmtiles://` y una URL completa, por ejemplo `pmtiles://https://servidor/mapa.pmtiles`.
  Las fuentes PMTiles no admiten descargas sin conexión ni caché de MapLibre.

## Privacidad y seguridad
- Tokens cifrados con AES-256-GCM; la clave vive en el Android Keystore y no sale del dispositivo. No se copian en las
  copias de seguridad (`allowBackup=false` y reglas de extracción).
- La ubicación del propio usuario no se usa ni se envía al backend. Las paradas se piden sin coordenadas.
- La app no escribe en el registro del sistema tokens, coordenadas ni datos personales.
- El código QR solo contiene el identificador firmado por el backend; no incluye nombre ni correo.

## Dependencias y licencias
Versiones comprobadas en Google Maven y Maven Central (30-nov-2026). Algunas no son las más recientes: las últimas
versiones de Compose, Core, Navigation, Lifecycle y OkHttp exigen compilar con Android 37 y AGP 9.1+, y se eligieron
las últimas compatibles con la plataforma 36 y AGP 8.13. Lint avisa de que hay versiones nuevas; es intencionado.

| Dependencia | Versión | Licencia | Uso |
| --- | --- | --- | --- |
| Android Gradle Plugin | 8.13.2 | Apache-2.0 | Compilación |
| Kotlin (plugins Android, Compose y serialización) | 2.4.21 | Apache-2.0 | Compilación |
| androidx.core:core-ktx | 1.17.0 | Apache-2.0 | App |
| androidx.activity:activity-compose | 1.13.0 | Apache-2.0 | App |
| androidx.compose (BOM: ui, material3, iconos) | 2026.03.01 | Apache-2.0 | App |
| androidx.navigation:navigation-compose | 2.9.8 | Apache-2.0 | App |
| androidx.lifecycle (viewmodel y runtime compose) | 2.10.0 | Apache-2.0 | App |
| androidx.datastore:datastore-preferences | 1.3.0 | Apache-2.0 | Sesión cifrada |
| kotlinx-coroutines-android / -test | 1.11.0 | Apache-2.0 | App / pruebas |
| kotlinx-serialization-json | 1.13.0 | Apache-2.0 | JSON del API |
| com.squareup.okhttp3:okhttp / mockwebserver | 5.3.2 | Apache-2.0 | HTTP y WebSocket / pruebas |
| org.maplibre.gl:android-sdk | 13.8.0 | BSD-2-Clause | Mapa |
| com.google.zxing:core | 3.5.4 | Apache-2.0 | Imagen del código QR (usuario) y lectura del QR (conductor) |
| androidx.camera (core, camera2, lifecycle, view) | 1.7.0 | Apache-2.0 | Cámara del escáner (conductor) |
| org.bouncycastle:bcprov-jdk18on | 1.87 | Bouncy Castle Licence (tipo MIT) | Verificación Ed25519 del QR (conductor) |
| junit:junit | 4.13.2 | EPL-1.0 | Solo pruebas |

**Por qué Bouncy Castle:** la app admite desde Android 8 (API 26), cuyo `java.security` no incluye Ed25519; con
Bouncy Castle la verificación es la misma en todas las versiones. Se usa únicamente su verificador `Ed25519Signer`; en release, R8 elimina el resto de la
librería. Su licencia exige conservar el aviso de copyright en la app publicada.

MapLibre exige conservar su aviso de licencia (BSD-2-Clause) en la app publicada; los datos de OpenStreetMap exigen la
atribución visible (ODbL). Ver `08_Legal/LICENCIAS_Y_ATRIBUCIONES.md`.
