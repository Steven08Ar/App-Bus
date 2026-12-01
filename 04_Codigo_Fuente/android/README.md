# Apps Android de App Bus

Proyecto Gradle con el código común y las apps nativas de Android (Kotlin + Jetpack Compose, Material Design 3).
Consumen el backend único según su contrato (`02_Documentacion/API.md`).

| Módulo | Contenido |
| --- | --- |
| `core` | Cliente del API v1 (con renovación del token), sesión cifrada con el Android Keystore, WebSocket `/ws` y componente de mapa MapLibre |
| `app-usuario` | App de estudiantes y comunidad universitaria |
| `app-bus` | App del conductor: **pendiente** (próxima entrega; usará `core`) |

## App de usuarios: pantallas
- **Bienvenida, registro e inicio de sesión.** El registro exige aceptar la política de privacidad; los textos se
  empaquetan desde `08_Legal/` y se muestran como **borrador**.
- **Mapa:** rutas, paradas y buses en tiempo real (WebSocket), con indicador de posición desactualizada, lista
  accesible equivalente al mapa y atribución "© OpenStreetMap contributors".
- **Parada:** llegada estimada de cada bus y cómo se calculó (posición actual o horario).
- **Mi QR:** código para abordar con cuenta regresiva y renovación automática; pantalla a máximo brillo.
- **Perfil:** nombre, contraseña, autorizaciones aceptadas, descarga de mis datos (JSON) y eliminación de la cuenta.

## Requisitos
- Android Studio con el SDK de Android (plataforma 36). Gradle 8.13 se descarga con el wrapper.
- JDK 17 o superior para Gradle (sirve el que trae Android Studio en `jbr`).

## Compilar y probar
```powershell
cd 04_Codigo_Fuente/android
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
.\gradlew assembleDebug        # APK en app-usuario/build/outputs/apk/debug/
.\gradlew testDebugUnitTest    # pruebas unitarias de core y app-usuario
.\gradlew lintDebug            # lint de Android
```
La primera vez, Android Studio crea `local.properties` con la ruta del SDK (no se sube a git).

## Ejecutar contra el backend local
- **Emulador:** en debug la app usa `http://10.0.2.2:3002` (el equipo anfitrión visto desde el emulador). Arranca el
  backend con `PORT=3002` o cambia `API_BASE_URL` en `app-usuario/build.gradle.kts`.
- **Celular físico por USB:** `adb reverse tcp:3002 tcp:3002` y cambia `API_BASE_URL` a `http://localhost:3002`.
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
| com.google.zxing:core | 3.5.4 | Apache-2.0 | Imagen del código QR |
| junit:junit | 4.13.2 | EPL-1.0 | Solo pruebas |

MapLibre exige conservar su aviso de licencia (BSD-2-Clause) en la app publicada; los datos de OpenStreetMap exigen la
atribución visible (ODbL). Ver `08_Legal/LICENCIAS_Y_ATRIBUCIONES.md`.
