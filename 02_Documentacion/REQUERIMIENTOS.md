# Requerimientos del sistema y trazabilidad · App Bus

Documento de requerimientos alineado con las decisiones del proyecto, el contrato del API (`02_Documentacion/API.md`), la arquitectura (`02_Documentacion/ARQUITECTURA.md`), el modelo de datos (`05_Base_de_Datos/README.md`) y los lineamientos de privacidad y seguridad (`07_Seguridad/`, `08_Legal/`).

> **Convenciones de estado:**
> - **Decidido:** definido por el dueño o derivado directamente de las decisiones de arquitectura y contrato ya aprobadas.
> - **Supuesto, por confirmar:** asumido en el diseño actual de v1 y sujeto a ratificación final del dueño.
> - **Pendiente del dueño:** requiere una decisión explícita antes de considerarse cerrado.

---

## 1. Perfiles del sistema (`Decidido`)

| Perfil | Quién lo usa | Alcance principal |
| --- | --- | --- |
| **`USUARIO`** | Estudiantes y comunidad universitaria | Consulta rutas, paradas, ubicación de buses en vivo y llegadas estimadas; gestiona su perfil, consentimientos y derechos de privacidad; muestra su código QR dinámico al abordar. |
| **`BUS`** | Conductores y personal operativo del vehículo | Acepta la autorización de ubicación durante el turno, inicia y finaliza viajes, envía la posición del bus en curso (online u offline por lotes), descarga claves públicas QR y escanea códigos QR (en línea o sin conexión) para sincronizar abordajes. |
| **`ADMIN`** | Administradores del servicio | Gestiona usuarios, roles, flota de buses, rutas, paradas, claves Ed25519 del QR y consulta listados operativos de viajes, abordajes y solicitudes de privacidad bajo auditoría. |

---

## 2. Requerimientos funcionales (`RF`)

Se conservan los identificadores `RF-01` a `RF-11` originales y se incorporan `RF-12` a `RF-19` para cubrir todo el contrato del API v1, WebSocket y privacidad.

| Id | Requerimiento | Perfil | Prioridad | Estado |
| --- | --- | --- | --- | --- |
| `RF-01` | **Consultar mapa, rutas, paradas y cercanía:** listar rutas activas con trazado GeoJSON (`LineString`), consultar su secuencia ordenada de paradas (`{ lat, lng }`) y buscar paradas por texto (`q`) o por radio geográfico transitorio (`lat`, `lng`, `radiusMeters`, recomendado calcular localmente en el dispositivo). | `USUARIO`, `BUS`, `ADMIN` | Alta | **Decidido** *(visualización con mapa propio vs. proveedor comercial: Pendiente del dueño `#1`)* |
| `RF-02` | **Mostrar ubicación de buses en vivo:** consultar buses con viaje `EN_CURSO` (`GET /api/v1/buses/live`) y recibir actualizaciones en tiempo real por sala `routeId` en `/ws` (`bus.position.updated`), mostrando posición proyectada (`snappedPosition`), desvíos (`offRoute`) y telemetría obsoleta (`stale`), sin exponer jamás datos personales del conductor. | `USUARIO`, `ADMIN` *(y `BUS`)* | Alta | **Decidido** *(acceso autenticado obligatorio en v1: **Supuesto, por confirmar** `#6`)* |
| `RF-03` | **Calcular y mostrar llegada estimada (ETA):** calcular la distancia restante y el tiempo estimado de llegada a cada parada mediante proyección geométrica en PostGIS sobre `path_geom` y velocidad media suavizada (EMA), con respaldo por horario (`POSTGIS_EMA`, `SCHEDULE_FALLBACK`, `DEGRADED_OFF_ROUTE`). | `USUARIO`, `ADMIN` | Alta | **Decidido** |
| `RF-04` | **Registro, autenticación y perfil propio:** permitir el registro exclusivo como `USUARIO`, inicio de sesión verificando contraseña (`Argon2id`) y estado activo, renovación mediante `refreshToken` rotativo de un solo uso (revocando todas las sesiones y cerrando `/ws` ante reutilización), cierre de sesión individual o global (`allSessions`), y consulta/edición de nombre o contraseña propia. | Todos | Alta | **Decidido** |
| `RF-05` | **Avisos cuando el bus esté cerca de una parada elegida:** permitir al usuario elegir una parada/ruta y recibir notificaciones cuando un bus se aproxime. | `USUARIO` | Media | **Pendiente del dueño** *(no incluido aún en endpoints de `API.md` v1; requiere definir alcance y canal de push)* |
| `RF-06` | **Enviar posición del bus (online y por lote offline):** permitir al perfil `BUS` autenticado transmitir posiciones sobre su propio viaje `EN_CURSO` desde el celular (`source = "PHONE"`, esquema preparado para `"GPS_DEVICE"`) por `/ws` (`bus.position`) o REST, y vaciar cola tras pérdida de señal por lotes (`1..200`), validando envolvente del área metropolitana, precisión y límite cinemático. | `BUS` | Alta | **Decidido** |
| `RF-07` | **Panel de administración de flota, rutas, paradas y usuarios:** crear/listar/editar usuarios y roles (bloqueando la degradación o desactivación del último `ADMIN` activo), buses (código, placa, capacidad, operador `BUS` asignado, bloqueo si tiene viaje `EN_CURSO`), rutas (`LineString` con longitud PostGIS), paradas y reemplazo atómico de secuencia `route_stops` (revocando tokens y cerrando `/ws` al cambiar rol/estado/clave). | `ADMIN` | Alta | **Decidido** |
| `RF-08` | **Historial operativo de recorridos:** consultar viajes filtrados por estado (`EN_CURSO`, `FINALIZADO`, `CANCELADO`), ruta, bus o fechas de forma paginada dentro de la ventana de retención activa. | `ADMIN` | Baja | **Decidido** *(plazo de retención: Pendiente del dueño `#15c`)* |
| `RF-09` | **Emitir y mostrar QR dinámico personal:** generar bajo demanda un token `ab1.<payloadB64Url>.<sigB64Url>` firmado con `Ed25519` (`v`, `kid`, `sub`, `jti`, `iat`, `exp`, sin nombre ni correo), con caducidad corta en segundos para invalidar capturas y gobernado por `FEATURE_QR_BOARDING_ENABLED`. | `USUARIO` | Alta | **Decidido** *(entra en v1 con interruptor `#2`)* |
| `RF-10` | **Verificar QR (online/offline) y sincronizar abordajes:** descargar claves públicas `Ed25519` (`ACTIVE` y `VERIFY_ONLY`) con referencia de reloj del servidor, validar el código QR en el dispositivo `BUS` mostrando **únicamente verde o rojo sin nombre** (`#15b`), impedir repetición local de `jti` y sincronizar en lote idempotente (`1..200` ítems) aplicando unicidad global por `qr_jti` y un solo abordaje por usuario y viaje (`#15a`). | `BUS` | Alta | **Decidido** *(`#2`, `#15a`, `#15b`)* |
| `RF-11` | **Consultar registros de abordaje:** listar de forma paginada y filtrada (`tripId`, `routeId`, `busId`, `from`, `to`) los abordajes dentro de la ventana de retención activa, exclusivamente para `ADMIN` y sin exponer `qrToken`, `qrJti`, nombre ni correo en el DTO. | `ADMIN` | Media | **Decidido** *(retención de abordajes: Pendiente del dueño `#15c`)* |
| `RF-12` | **Gestión de consentimientos de privacidad:** exigir `acceptedPrivacyVersion` vigente al registrarse (`PRIVACY_POLICY`), permitir consultar y registrar consentimientos (`PRIVACY_POLICY` y `BUS_LOCATION`) en `user_consents` y exigir consentimiento `BUS_LOCATION` vigente al perfil `BUS` antes de iniciar un viaje (`403` si falta). | Todos / `BUS` | Alta | **Decidido** |
| `RF-13` | **Ciclo de vida de viajes del bus:** consultar viaje activo o disponibles para iniciar (`GET /api/v1/trips/active`), iniciar viaje (`EN_CURSO`) validando asignación y unicidad por bus y operador, y finalizar o cancelar viaje (`FINALIZADO` / `CANCELADO`), difundiendo `trip.started` y `trip.ended` en `/ws`. | `BUS`, `ADMIN` | Alta | **Decidido** |
| `RF-14` | **Exportación portable de datos personales:** permitir al titular descargar en formato JSON sus datos de cuenta, consentimientos, sesiones activas, buses asignados y viajes operados (para `BUS`, sin datos de pasajeros), abordajes propios (para `USUARIO`, sin `operatorUserId`) y solicitudes de privacidad vigentes (`GET /api/v1/me/privacy/export`). | Todos | Alta | **Decidido** |
| `RF-15` | **Supresión y anonimización de cuenta:** permitir al titular suprimir su cuenta verificando contraseña (`POST /api/v1/me/privacy/delete`, bloqueando con `409` si es último `ADMIN` o `BUS` con viaje `EN_CURSO`), revocando `refresh_tokens` y `user_consents`, cerrando sockets `/ws`, poniendo a `NULL` las referencias personales en `boardings`, `trips`, `buses`, `privacy_requests` y `security_audit_logs`, anonimizando `users` y redactando `reason = NULL` tras guardar `subject_ref_hash`. | Todos | Alta | **Decidido** |
| `RF-16` | **Gestión y rotación de claves Ed25519 del QR:** listar metadatos de claves sin exponer clave privada y rotar la clave firmante activa pasando la anterior a `VERIFY_ONLY` (`graceHours`) o `REVOKED` de emergencia, borrando de inmediato `private_key_encrypted = NULL` en la clave saliente. | `ADMIN` | Alta | **Decidido** |
| `RF-17` | **Auditoría de seguridad y consultas administrativas:** registrar eventos de seguridad en `security_audit_logs` sin PII en texto libre (incluidos `LOGIN_FAILED`, `REFRESH_REUSE_DETECTED`, `QR_KEY_ROTATED`, `QR_REPLAY_DETECTED`, `ROLE_CHANGED`, `USER_STATUS_CHANGED`, `PRIVACY_EXPORTED`, `PRIVACY_DELETED`, `ADMIN_TRIPS_READ`, `ADMIN_BOARDINGS_READ`, `ADMIN_PRIVACY_READ`) y permitir a `ADMIN` consultar el listado disociado de solicitudes de privacidad. | `ADMIN` / Sistema | Alta | **Decidido** |
| `RF-18` | **Retención limitada y purga/anonimización automática:** ejecutar tarea programada diaria gobernada por variables `RETENTION_*_DAYS` para purgar tokens vencidos, logs antiguos, `bus_positions`, desvincular `trips.operator_user_id` y coordenadas finales en viajes cerrados, anonimizar/purgar `boardings` y depurar `privacy_requests`. | Sistema | Alta | **Decidido** en mecanismo; plazos definitivos **Pendiente del dueño** (`#15c`) |
| `RF-19` | **Verificación de salud operativa:** exponer endpoint público que informe estado del proceso, conectividad con PostgreSQL y disponibilidad de la extensión PostGIS (`200` / `503`). | Sistema / Público | Media | **Decidido** |

---

## 3. Requerimientos no funcionales (`RNF`)

| Id | Requerimiento | Meta verificable | Estado |
| --- | --- | --- | --- |
| `RNF-01` | **Diseño nativo en Android e iOS** | Cumplir guías nativas de Android (Material) y de iOS (guías de Apple). Enfoque de implementación (dos apps nativas Kotlin/Swift vs. multiplataforma adaptado) **por definir** (`#4c`). | **Decidido** `#4a`; `#4c` **Pendiente del dueño** |
| `RNF-02` | **Un solo backend para todas las plataformas** | API REST única `/api/v1` (JSON `camelCase`, `uuid`, fechas ISO 8601 UTC), OpenAPI en `/api/docs` y `02_Documentacion/openapi.yaml`, WebSocket estándar RFC 6455 en `/ws` (`@nestjs/platform-ws`, sin Socket.IO), NestJS 12 + PostgreSQL 16+ / PostGIS + Drizzle ORM. | **Decidido** `#4`, `#4b` |
| `RNF-03` | **Frescura y latencia de ubicación** | Procesamiento interno del backend `< 10` ms por mensaje en instancia única; bandera `stale = true` cuando `serverTime - lastPositionAt > TELEMETRY_STALE_SECONDS` (por defecto `120` s). Meta máxima de latencia extremo a extremo en pantalla del usuario: **por definir**. | Meta en pantalla **Pendiente del dueño** |
| `RNF-04` | **Capacidad y concurrencia** | Dimensionamiento de partida (hipótesis a confirmar `#8`): 3 a 10 buses enviando cada 3–5 s, 2.000–5.000 cuentas registradas y hasta **500 conexiones WebSocket simultáneas**; límite por socket de `10` salas `routeId`, trama máxima `16 KB` y heartbeat sugerido de `25` s. | **Pendiente del dueño** (`#8`) |
| `RNF-05` | **Disponibilidad del servicio** | Proyecto no comercial sin SLA contractual (`#9`). Meta operativa de disponibilidad y recuperación: **por definir** (cuando se decida `#5` alojamiento). | **Decidido** sin SLA (`#9`); meta técnica **Pendiente del dueño** (`#5`) |
| `RNF-06` | **Operación con mala conexión o sin cobertura** | El cliente `USUARIO` mantiene la última posición conocida con hora `UTC` y aviso visual. El perfil `BUS` almacena en cola local cifrada y sincroniza lotes de `1` a `200` posiciones y `1` a `200` abordajes verificados offline con claves públicas `Ed25519` cacheadas hasta `QR_OFFLINE_MAX_SYNC_HOURS = 72` h. | **Decidido** |
| `RNF-07` | **Protección de datos y privacidad desde el diseño** | JWT solo con `sub`, `role`, `jti`, `iat`, `exp` (sin email ni nombre); respuestas públicas/usuario sin `operatorUserId`; `GET /stops?lat&lng` solo en memoria sin BD ni logs (y query string omitido en proxy); `ip_hash` HMAC-SHA256 con sal diaria rotativa; pantalla `BUS` sin nombre del estudiante (`#15b`); retención gobernada por `RETENTION_REFRESH_TOKENS_DAYS` (`7`), `RETENTION_BUS_POSITIONS_DAYS` (`30`), `RETENTION_TRIP_OPERATOR_DAYS` (`30`), `RETENTION_BOARDINGS_DAYS` (`30`), `RETENTION_AUDIT_LOGS_DAYS` (`90`), `RETENTION_PRIVACY_REQUESTS_DAYS` (`365`) mientras se cierran los plazos definitivos. | **Decidido** `#10`; plazos definitivos **Pendiente del dueño** (`#15c`, revisión legal) |
| `RNF-08` | **Accesibilidad** | Soporte de lector de pantalla (TalkBack en Android, VoiceOver en iOS, teclado/ARIA en web), textos grandes, contraste en estilos claro y oscuro y alternativa textual de paradas/ETA. Nivel/criterio formal de conformidad: **por definir**. | Criterio formal **Pendiente del dueño** |
| `RNF-09` | **Seguridad criptográfica y de sesiones** | Contraseñas con `Argon2id`; JWT de acceso con vida `JWT_ACCESS_TTL_SECONDS = 900` s (`15` min); `refresh_tokens` opacos de 32 bytes guardados únicamente como hash `SHA-256` y rotación estricta en un solo uso; firmas QR `Ed25519` (`node:crypto` con parámetro algoritmo `null`); claves privadas `qr_signing_keys` cifradas con `AES-256-GCM` y destruidas (`NULL`) al rotar. | **Decidido** |
| `RNF-10` | **Vigencia y anti-repetición del QR dinámico** | `QR_TTL_SECONDS = 60` s por defecto (configurable `30` a `90` s), renovación automática cada ~45 s en app, tolerancia `QR_CLOCK_SKEW_SECONDS = 15` s, caché local de `jti` en `BUS` `>= 10` min, `UNIQUE(qr_jti)` global y `UNIQUE(trip_id, passenger_user_id)` (un abordaje por viaje `#15a`). | **Decidido** (`#15`, `#15a`) |
| `RNF-11` | **Límites de tasa y tamaños de carga** | Cuerpo JSON `<= 256 KB` (lotes `1..200` ítems); paginación `limit` `1..100` (default `20`); `/auth/register` máx. `5` req/h por IP; `/auth/login` y `/auth/refresh` máx. `10` req/min (o ventana estricta configurada) por IP; `/qr/token` máx. `6` req/min por usuario; `/ws` `bus.position` máx. `2` msg/s por socket y timeout de `auth` web en `5` s. | **Decidido** |
| `RNF-12` | **Validación espacial y cinemática** | Coordenadas WGS84 (`SRID 4326`), distancias en `::geography`; envolvente operativa del área metropolitana (`lat` `[6.85, 7.35]`, `lng` `[-73.35, -72.95]`); precisión `accuracyMeters <= 150` m; velocidad máxima `40` m/s (`144` km/h); desvío `offRoute = true` si supera `120` m de la ruta. | **Decidido** |
| `RNF-13` | **Licencias y atribución cartográfica** | Atribución visible `"© OpenStreetMap contributors"` (`ODbL 1.0`) si se usa cartografía de OpenStreetMap; inventario actualizado de dependencias y licencias en `08_Legal/LICENCIAS_Y_ATRIBUCIONES.md` y SBOM antes de publicar. | **Decidido** (`#1` decide si usa OSM o proveedor) |
| `RNF-14` | **Higiene de datos y repositorio** | `0` posiciones reales de personas o buses y `0` secretos reales en el código, semillas, pruebas o simulador. | **Decidido** |

---

## 4. Matriz de trazabilidad (`Requerimiento` → `API.md` → `06_Pruebas_QA/PLAN_PRUEBAS.md`)

| Req. | Endpoints HTTP (`/api/v1/...`) o mensajes WS (`/ws`) en `API.md` | Casos en `PLAN_PRUEBAS.md` | Estado de cobertura |
| --- | --- | --- | --- |
| `RF-01` | `GET /routes`, `GET /routes/:routeId`, `GET /routes/:routeId/stops`, `GET /stops` | `CP-POS-01`, `CP-PRI-02` | Cubierto *(ver nota en §4.2 sobre `CP-PRI-02` y `?lat&lng`)* |
| `RF-02` | `GET /buses/live`; WS: `route.subscribe`, `route.unsubscribe`, `bus.position.updated` | `CP-POS-01`, `CP-POS-04`, `CP-PRI-01` | Cubierto |
| `RF-03` | `GET /stops/:stopId/eta` (`POSTGIS_EMA`, `SCHEDULE_FALLBACK`, `DEGRADED_OFF_ROUTE`) | `CP-POS-01`, `CP-POS-04` | Cubierto |
| `RF-04` | `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /me`, `PATCH /me`; WS: `auth`, `auth.refresh`, `auth.ok`, `ping`, `pong` | `CP-AUT-01` a `CP-AUT-04`, `CP-AUT-09` | Cubierto |
| `RF-05` | *(Sin endpoint aún en `API.md` v1 — pendiente de decisión)* | `CP-POS-05` | Caso de prueba sin endpoint en contrato *(ver §4.2)* |
| `RF-06` | `POST /trips/:tripId/positions`, `POST /trips/:tripId/positions/batch`; WS: `bus.position`, `bus.position.ack` | `CP-POS-02`, `CP-POS-03`, `CP-POS-07`, `CP-POS-08`, `CP-RNF-06` | Parcial *(falta caso específico para `/positions/batch`; ver §4.1)* |
| `RF-07` | `GET/POST /admin/users`, `GET/PATCH /admin/users/:userId`, `GET/POST /admin/buses`, `GET/PATCH/DELETE /admin/buses/:busId`, `GET/POST /admin/routes`, `PATCH /admin/routes/:routeId`, `PUT /admin/routes/:routeId/stops`, `GET/POST /admin/stops`, `PATCH /admin/stops/:stopId` | `CP-AUT-05`, `CP-AUT-06`, `CP-AUT-08`, `CP-AUT-09` | Parcial *(falta caso `409` último `ADMIN` y cierre de bus en curso; ver §4.1)* |
| `RF-08` | `GET /admin/trips` | `CP-AUT-08`, `CP-PRI-03` | Parcial *(falta caso directo sobre filtro/DTO de `/admin/trips`; ver §4.1)* |
| `RF-09` | `POST /qr/token` | `CP-QR-01`, `CP-RNF-05` | Cubierto |
| `RF-10` | `GET /qr/public-keys`, `POST /boardings/batch` | `CP-AUT-06`, `CP-QR-01` a `CP-QR-07` | Cubierto |
| `RF-11` | `GET /admin/boardings` | `CP-AUT-05`, `CP-AUT-06`, `CP-AUT-08`, `CP-QR-07` | Cubierto |
| `RF-12` | `POST /auth/register` (`acceptedPrivacyVersion`), `GET /me/consents`, `POST /me/consents`, `POST /trips/start` (validación `BUS_LOCATION`) | `CP-AUT-01`, `CP-AUT-07` | Parcial *(falta caso `e2e` directo de `/me/consents` y `403` en `trips/start`; ver §4.1)* |
| `RF-13` | `GET /trips/active`, `POST /trips/start`, `POST /trips/:tripId/end`; WS: `trip.started`, `trip.ended` | `CP-AUT-06`, `CP-POS-02`, `CP-POS-03` | Cubierto |
| `RF-14` | `GET /me/privacy/export` | `CP-PRI-05` | Cubierto |
| `RF-15` | `POST /me/privacy/delete` | `CP-PRI-05` | Parcial *(falta caso `e2e` de bloqueo `409` y cierre WS; ver §4.1)* |
| `RF-16` | `GET /admin/qr/keys`, `POST /admin/qr/keys/rotate` | *(Ninguno aún)* | **Sin caso de prueba** *(ver §4.1)* |
| `RF-17` | `GET /admin/privacy-requests` y eventos en `security_audit_logs` (`ADMIN_TRIPS_READ`, `ADMIN_BOARDINGS_READ`, `ADMIN_PRIVACY_READ`, `PRIVACY_EXPORTED`, `PRIVACY_DELETED`, `QR_REPLAY_DETECTED`) | `CP-QR-03` *(parcial solo auditoría QR)* | **Sin caso de prueba específico** para `/admin/privacy-requests` y logs administrativos *(ver §4.1)* |
| `RF-18` | Tarea programada diaria (`RETENTION_*_DAYS` sobre `refresh_tokens`, `bus_positions`, `trips`, `boardings`, `privacy_requests`, `security_audit_logs`) | `CP-PRI-03`, `CP-PRI-04` | Cubierto |
| `RF-19` | `GET /health` | *(Ninguno aún)* | **Sin caso de prueba** *(ver §4.1)* |
| `RNF-01` | Clientes Android (Material) e iOS (Apple HIG) sobre mismo contrato | `CP-RNF-04` | Cubierto |
| `RNF-02` | Contrato único `/api/v1`, `/ws`, `/api/docs` | `CP-AUT-01`..`09`, `CP-POS-01`..`08`, `CP-RNF-04` | Cubierto |
| `RNF-03` | `bus.position.updated`, `GET /buses/live` (`stale`) | `CP-POS-04`, `CP-RNF-01` | Cubierto |
| `RNF-04` | Gateway `/ws` (`16 KB`, `10` salas, `500` conexiones hipótesis) | `CP-RNF-01` | Cubierto |
| `RNF-05` | Estabilidad bajo carga y campo | `CP-RNF-01`, `CP-RNF-06` | Cubierto |
| `RNF-06` | `POST /trips/:tripId/positions/batch`, `POST /boardings/batch`, `GET /qr/public-keys` | `CP-POS-06`, `CP-QR-05`, `CP-QR-06`, `CP-RNF-06` | Cubierto |
| `RNF-07` | Claims JWT mínimos, `/buses/live`, `/stops`, `/me/privacy/*`, `RETENTION_*_DAYS` | `CP-PRI-01` a `CP-PRI-06` | Cubierto |
| `RNF-08` | Interfaces web, Android e iOS accesibles | `CP-RNF-03` | Cubierto |
| `RNF-09` | `Argon2id`, `SHA-256` en `refresh_tokens`, `Ed25519`, `AES-256-GCM` | `CP-AUT-01`, `CP-AUT-02`, `CP-AUT-03`, `CP-QR-01`, `CP-QR-03` | Cubierto |
| `RNF-10` | `POST /qr/token`, `POST /boardings/batch` (`REJECTED_EXPIRED`, `REJECTED_REPLAY`, `REJECTED_DUPLICATE_IN_TRIP`) | `CP-QR-02`, `CP-QR-04`, `CP-RNF-05` | Cubierto |
| `RNF-11` | Rate limit global y por endpoint (`429`), tamaño de trama WS/HTTP y timeout `5` s | `CP-RNF-02`, `CP-POS-04` | Cubierto |
| `RNF-12` | Validación en `POST /trips/:tripId/positions`, `/positions/batch`, `bus.position` | `CP-POS-07`, `CP-POS-08` | Cubierto |
| `RNF-13` | Atribución OpenStreetMap (`ODbL 1.0`) e inventario de licencias | `CP-RNF-04` | Cubierto |
| `RNF-14` | Semillas, simulador y pruebas sin datos reales | `CP-PRI-07` | Cubierto |

### 4.1. Requerimientos o flujos sin caso de prueba específico en `PLAN_PRUEBAS.md`
Al cruzar el contrato definitivo de `API.md` con `06_Pruebas_QA/PLAN_PRUEBAS.md` se detectan estas brechas para cubrir en una próxima actualización de pruebas:
1. **`RF-16` (Rotación de claves QR):** no existe caso de prueba para `GET /api/v1/admin/qr/keys` ni `POST /api/v1/admin/qr/keys/rotate` (transición a `VERIFY_ONLY` con `graceHours`, revocación de emergencia `emergencyRevokePrevious: true` y verificación de borrado `private_key_encrypted = NULL`).
2. **`RF-12` (Endpoints de consentimientos):** `CP-AUT-01` y `CP-AUT-07` prueban la aceptación al registrarse y en UI móvil, pero falta un caso `e2e` directo sobre `GET/POST /api/v1/me/consents` (idempotencia, revocación de versión previa al actualizar y rechazo `403` en `POST /api/v1/trips/start` si falta `BUS_LOCATION`).
3. **`RF-06` (Lotes de telemetría offline):** existe `CP-QR-06` para lotes de abordajes (`/boardings/batch`), pero falta un caso `e2e` específico para `POST /api/v1/trips/:tripId/positions/batch` (ordenamiento cronológico, idempotencia por `clientPointId` y actualización condicional de `trips.last_*`).
4. **`RF-17` (Listado de solicitudes de privacidad y eventos de auditoría):** no hay caso dedicado para `GET /api/v1/admin/privacy-requests` (sin `reason` ni correo) ni para verificar la escritura en `security_audit_logs` de `ADMIN_TRIPS_READ`, `ADMIN_BOARDINGS_READ`, `ADMIN_PRIVACY_READ`, `PRIVACY_EXPORTED` y `PRIVACY_DELETED`.
5. **`RF-19` (Salud del servicio):** falta caso `e2e` para `GET /api/v1/health` (`200` con PostgreSQL + PostGIS operativos y `503` cuando falla la base de datos).
6. **`RF-07` / `RF-15` (Bloqueos `409 Conflict` y cierre inmediato de `/ws`):** faltan casos explícitos en `PLAN_PRUEBAS.md` para verificar `409` al intentar desactivar/suprimir al último `ADMIN` o a un `BUS` con viaje `EN_CURSO`, así como la desconexión WS (`4001`) inmediata tras `logout(allSessions)`, `privacy/delete` o cambio de rol/estado.

### 4.2. Casos de `PLAN_PRUEBAS.md` sin endpoint en contrato o con supuesto diferente
Todos los 37 casos actuales de `PLAN_PRUEBAS.md` corresponden a un `RF` o `RNF`, con dos desajustes a tener presentes:
1. **`CP-POS-05` ↔ `RF-05` (Avisos de cercanía):** `RF-05` figura en `PLAN_PRUEBAS.md` como `CP-POS-05`, pero el contrato `API.md` v1 aún **no incluye endpoints ni eventos de notificaciones push** (su alcance e implementación dependen de decisión pendiente del dueño).
2. **`CP-PRI-02` ↔ `RF-01` (Paradas cercanas):** `CP-PRI-02` asume que ninguna petición HTTP envía las coordenadas del pasajero; `API.md` §4.4 recomienda calcularlas en el dispositivo a partir de `GET /api/v1/stops`, pero admite opcionalmente `GET /api/v1/stops?lat=...&lng=...` de uso estrictamente transitorio en memoria (sin BD ni logs). El caso `CP-PRI-02` debe validarse contra la opción de cálculo local o comprobar que, si se llama con `?lat&lng`, no haya persistencia ni registro en logs.

---

## 5. Decisiones pendientes del dueño que bloquean o afectan requerimientos

| Tema / Id | Qué falta decidir | Requerimientos afectados |
| --- | --- | --- |
| **`#1` Proveedor de mapa** | Mapa propio con OpenStreetMap (`PMTiles` + MapLibre, licencia `ODbL`) vs. proveedor comercial externo. | `RF-01`, `RNF-13` |
| **`#4c` Clientes móviles y web** | Dos apps nativas puras (Kotlin + Swift) vs. framework multiplataforma con diseño adaptado por sistema, y framework de la web. | `RNF-01`, `RNF-08` |
| **`#5` Alojamiento e infraestructura** | VPS propio con Docker Compose vs. plataforma PaaS y base de datos gestionada (incluye región/país para revisión legal de transferencias). | `RNF-05`, `RNF-07` |
| **`#6` Acceso público vs. cuenta obligatoria** | Confirmar el supuesto activo de exigir sesión iniciada para ver la ubicación en vivo (`/buses/live`, `/stops/:stopId/eta`, `/ws`) o permitir consulta pública/por ruta. | `RF-02`, `RF-03` |
| **`#8` Dimensionamiento inicial** | Número real de buses, rutas, paradas y usuarios concurrentes de partida (validando o ajustando la hipótesis de 3 buses y 500 conexiones WS). | `RNF-04` |
| **`#11` Canales de publicación** | Publicación pública en Google Play y App Store o distribución web (PWA) / interna. | `RNF-01`, `RNF-07` |
| **`#12` Licencia del código propio** | Elegir licencia abierta para este repositorio o mantenerlo propietario/sin licencia abierta. | `RNF-13` |
| **`#13` Nombre definitivo del producto** | Definir el nombre comercial/oficial definitivo que sustituirá a "App Bus". | Identidad y textos de interfaz / legales |
| **`#15c` Plazos de retención (con asesoría legal)** | Fijar los días definitivos de `RETENTION_BUS_POSITIONS_DAYS`, `RETENTION_TRIP_OPERATOR_DAYS`, `RETENTION_BOARDINGS_DAYS`, `RETENTION_AUDIT_LOGS_DAYS` y `RETENTION_PRIVACY_REQUESTS_DAYS`. | `RF-08`, `RF-11`, `RF-17`, `RF-18`, `RNF-07` |
| **Avisos de cercanía (`RF-05`) y metas de `RNF-03`, `RNF-05`, `RNF-08`** | Confirmar si las alertas de bus cercano entran en v1 y cómo se entregan (push móvil/web), así como la latencia máxima en pantalla, disponibilidad objetivo y nivel de accesibilidad. | `RF-05`, `RNF-03`, `RNF-05`, `RNF-08` |
