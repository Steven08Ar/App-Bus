# Registro de cambios

Formato: una sección por versión, con lo nuevo, lo corregido y lo cambiado.

## Sin publicar

Todavía no hay versiones publicadas. Lo construido hasta ahora:

### Backend (`04_Codigo_Fuente/backend`)
- **Base:** NestJS 12 con PostgreSQL + PostGIS y Drizzle ORM, salud del servicio, documentación OpenAPI y WebSocket estándar en `/ws`.
- **Cuentas y perfiles:** registro con aceptación de la política de privacidad, inicio y cierre de sesión, refresco rotativo con detección de reutilización y perfiles Usuario, Administrador y Bus.
- **Administración de usuarios y roles**, con protección del último administrador.
- **Flota, rutas y paradas:** buses, trazados con PostGIS, paradas y su secuencia; consulta para los usuarios.
- **Viajes y posiciones en tiempo real:** el perfil Bus inicia y termina viajes (con consentimiento de ubicación) y envía posiciones por HTTP o WebSocket; los usuarios las reciben por ruta, sin datos del conductor.
- **Llegada estimada** por parada con PostGIS y velocidad suavizada.
- **Código QR firmado** (Ed25519) con claves públicas para verificar sin conexión y rotación de claves.
- **Abordajes por QR:** el Bus sincroniza escaneos (en línea o sin conexión) con anti-repetición, un abordaje por estudiante y viaje e idempotencia; el Administrador consulta abordajes y viajes con datos mínimos y auditoría.
- **Versión de privacidad:** consulta pública con límite de peticiones y campo de versión vigente en `GET /me/consents`.
- **Límite de emisión QR:** espera indicada mediante `Retry-After` y disponible para los clientes web por CORS.
- **Privacidad:** exportar y eliminar los datos propios, solicitudes para el Administrador y retención automática.
- **Seguridad:** revisión completa aplicada (Argon2id, HS256 fijado, caducidad del token en el WebSocket, límites de peticiones, `TRUST_PROXY`, límite de cuerpo, secretos de ejemplo prohibidos en producción y registros sin datos sensibles).

### Front
- **App Android de usuarios** (`04_Codigo_Fuente/android`, Kotlin + Jetpack Compose): registro con aceptación de la política, mapa en vivo, llegada estimada, código QR, perfil, descarga y eliminación de datos. Sesión cifrada con el Android Keystore.
- **Web** (`04_Codigo_Fuente/web`, React + Vite + TypeScript): área de pasajeros y panel de administración completo.
- **Privacidad web:** el registro consulta la versión vigente y el perfil avisa cuando la aceptación requiere actualización.
- **Mapa propio** (`04_Codigo_Fuente/mapas`): teselas PMTiles del área metropolitana generadas desde OpenStreetMap (≈5 MB), estilos claro y oscuro y servidor local. La app y la web lo usan y vuelven a un fondo neutro si no está disponible.
- **App Android del conductor** (`app-bus`): inicio de sesión del perfil Bus, consentimiento de ubicación, inicio y fin del viaje, envío de la ubicación en segundo plano con cola sin conexión y escáner del QR con verificación Ed25519 sin conexión (pantalla solo verde o roja, sin datos del estudiante) y sincronización idempotente de abordajes.
- Pendiente: app de iOS.

### Integración continua y contenedores
- Flujos de GitHub Actions por área (backend con PostGIS, web, simulador, mapas y Android) con permisos mínimos.
- Dockerfiles sin usuario root para backend, web, mapas y simulador, y `compose.yaml` en la raíz para levantar todo en local con un comando. Solo desarrollo: el alojamiento aún no está decidido.

### Simulador (`04_Codigo_Fuente/simulador`)
- Datos inventados del área metropolitana, simulador por consola, HTTP y WebSocket, cliente de carga y carga de datos por el API.

### Documentación
- Arquitectura, contrato del API, modelo de datos, modelo de amenazas, requerimientos con trazabilidad, plan de pruebas, manual técnico y borradores legales con sus pendientes (`08_Legal/PENDIENTES_LEGALES.md`).

### Calidad
- Backend: 158 pruebas unitarias y 38 de punta a punta contra PostgreSQL + PostGIS real.
- Web: 12 pruebas unitarias y 7 en navegador real (Playwright) con revisión de accesibilidad (axe).
- Android: 51 pruebas unitarias y una prueba de punta a punta de la app del conductor contra el backend real.
- Prueba de carga (`06_Pruebas_QA/INFORME_RENDIMIENTO.md`): 500 clientes WebSocket simultáneos sin conexiones fallidas y latencia p99 de 37 ms.
- Revisión de seguridad completa y 0 vulnerabilidades conocidas en las dependencias de producción.

### Pendiente antes de publicar
- Decisiones legales y de privacidad (`08_Legal/PENDIENTES_LEGALES.md`).
- Alojamiento y configuración del proxy inverso (no registrar el query string de `/api/v1/stops`).
