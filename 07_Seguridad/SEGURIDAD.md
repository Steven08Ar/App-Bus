# Seguridad y modelo de amenazas · App Bus

Documento contractual de seguridad para la arquitectura, el API (`/api/v1` y `/ws`), el esquema de datos y la operación de **App Bus**.

---

## 1. Activos críticos y fronteras de confianza

### 1.1 Activos a proteger
1. **Credenciales y secretos del sistema:** secreto de firma JWT (`JWT_ACCESS_SECRET`), clave maestra de cifrado de claves Ed25519 (`QR_KEY_ENCRYPTION_SECRET`), clave privada Ed25519 `ACTIVE`, secreto HMAC de privacidad (`PRIVACY_HMAC_SECRET`), hashes Argon2 y credenciales de PostgreSQL.
2. **Datos personales de estudiantes y conductores (`#10`):** identidad de cuentas (`users`), relación temporal entre una cuenta `USUARIO` y su abordaje (`boardings`), y vínculo entre un operador `BUS` y un vehículo en ruta (`trips`).
3. **Integridad operativa del servicio:** veracidad de las posiciones en tiempo real (`trips`, `bus_positions`), estado único de viajes `EN_CURSO`, catálogo oficial de rutas/paradas y validez criptográfica de los códigos QR `ab1`.

### 1.2 Fronteras de confianza

```mermaid
flowchart LR
    subgraph F0["Frontera 0 · No confiable (Internet / Red Móvil)"]
        C_U["Clientes USUARIO (Web / Android / iOS)"]
        C_B["App BUS (Celular en ruta + Cola Offline)"]
        C_A["Panel ADMIN (Web)"]
        ATAC["Actor externo / Red pública"]
    end

    subgraph F1["Frontera 1 · Borde TLS"]
        PROXY["Proxy Inverso HTTPS / WSS<br/>Terminación TLS 1.2/1.3 + Límite de cuerpo"]
    end

    subgraph F2["Frontera 2 · Aplicación Backend"]
        API["NestJS 12 (/api/v1 y /ws)<br/>Guards JWT + RBAC + Rate Limit + ValidationPipe"]
    end

    subgraph F3["Frontera 3 · Datos y Secretos"]
        DB[("PostgreSQL + PostGIS<br/>Red privada interna")]
        ENV["Gestor de Secretos / Variables de entorno"]
    end

    C_U & C_B & C_A & ATAC -->|HTTPS / WSS| PROXY
    PROXY -->|HTTP interno verificado| API
    API -->|TLS / red privada| DB
    ENV -.->|Lectura al arranque| API
```

---

## 2. Controles transversales de autenticación y autorización (RBAC)

1. **Almacenamiento de contraseñas:** exclusivamente **Argon2id** (`argon2`), con sal aleatoria por usuario y parámetros explícitos de memoria/iteraciones adecuados al entorno de despliegue. Prohibido almacenar o registrar contraseñas en texto claro.
2. **Tokens de acceso (`JWT`):**
   - Vida corta (`JWT_ACCESS_TTL_SECONDS=900`, 15 min).
   - Claims estrictamente mínimos (`sub`, `role`, `jti`, `iat`, `exp`); nunca incluye `email`, `name`, teléfono ni datos personales.
   - `JwtAuthGuard` verifica firma, expiración y consulta (o cachea con invalidación corta) que `users.is_active === true` y el rol coincida antes de conceder acciones sensibles (`ADMIN`, `BUS`, `qr/token`).
3. **Tokens de refresco (`refresh_tokens`):**
   - Cadenas opacas de al menos 256 bits de entropía (`crypto.randomBytes(32)`), almacenadas en BD únicamente como **hash SHA-256** (`token_hash`).
   - **Rotación estricta en un solo uso:** cada `POST /auth/refresh` invalida el token previo, emite uno nuevo y enlaza `replaced_by_token_id`. Si un token ya revocado vuelve a presentarse, se revocan de inmediato **todas** las sesiones activas de ese `user_id` y se registra `REFRESH_REUSE_DETECTED` en `security_audit_logs`.
4. **Semilla segura del primer `ADMIN`:**
   - La creación inicial del administrador lee `SEED_ADMIN_EMAIL` y `SEED_ADMIN_PASSWORD` desde variables de entorno solo si aún no existe ningún `ADMIN` en `users`. Nunca se incluyen contraseñas por defecto en el código fuente ni en `compose.yaml` de producción.
5. **Segregación de privilegios por rol (`@Roles(...)`):**
   - `POST /auth/register` asigna de forma inmutable `role = 'USUARIO'`.
   - Solo `ADMIN` puede crear o promover cuentas a `BUS` o `ADMIN`.
   - Ningún operador `BUS` puede emitir QR (`POST /qr/token` es exclusivo de `USUARIO`), ni un `USUARIO` puede iniciar viajes o consultar `/admin/boardings`.

---

## 3. Modelo de amenazas (STRIDE) por componente y perfil

### 3.1 Autenticación, cuentas y gestión de sesiones (`USUARIO`, `BUS`, `ADMIN`)

| Categoría STRIDE | Amenaza concreta | Perfil afectado | Mitigación obligatoria |
| --- | --- | --- | --- |
| **S**poofing | Fuerza bruta o relleno de credenciales sobre `/auth/login`. | Todos | Rate limiting estricto por IP y por cuenta (ej. 10 intentos / 5 min), respuestas uniformes `401` sin revelar si el correo existe, Argon2id costoso en CPU/RAM. |
| **T**ampering | Auto-escalamiento enviando `"role": "ADMIN"` o `"isActive": true` en `/auth/register` o `PATCH /me`. | `USUARIO`, `BUS` | `ValidationPipe` con `forbidNonWhitelisted: true` + DTOs separados sin campo `role` en registro/perfil + asignación fija `'USUARIO'` en backend. |
| **R**epudiation | Cambios administrativos de rol o desactivación sin rastro. | `ADMIN` | Registro obligatorio en `security_audit_logs` (`ROLE_CHANGED`, `USER_STATUS_CHANGED`) con `actor_user_id`, `target_id` y fecha UTC. |
| **I**nformation Disclosure | Exposición de `password_hash`, `token_hash` o correos en mensajes de error o logs. | Todos | Proyección explícita de columnas en Drizzle (nunca `SELECT *` sin filtrar en respuestas), filtro global de excepciones que oculta trazas internas en producción y redacción de campos `password`/`token` en logs. |
| **D**enial of Service | Creación masiva de cuentas falsas en `/auth/register` o desactivación del último `ADMIN`. | Público / `ADMIN` | Límite estricto por IP en `/auth/register` (ej. 5 registros/hora) y bloqueo `409 Conflict` al intentar desactivar o degradar al último `ADMIN` activo. |
| **E**levation of Privilege | Uso de JWT aún no expirado de un usuario recién desactivado o degradado de rol. | `BUS`, `ADMIN` | Al cambiar rol, contraseña o `is_active = false`, revocación inmediata de `refresh_tokens` y verificación en BD (o lista de revocación en memoria con TTL <= 15 min) en rutas críticas `BUS` y `ADMIN`. |

---

### 3.2 Emisión y uso del código QR dinámico (`USUARIO`)

| Categoría STRIDE | Amenaza concreta | Mitigación obligatoria |
| --- | --- | --- |
| **S**poofing / Falsificación | Un atacante fabrica un QR falso imitando el formato `ab1.<payload>.<sig>` con el UUID de otro estudiante. | Firma digital asimétrica **Ed25519** cuya clave privada nunca sale del backend. El escáner `BUS` solo conoce las claves públicas y rechaza cualquier firma inválida (`REJECTED_SIGNATURE`). |
| **S**poofing / Captura de pantalla | Un estudiante toma captura del QR y la reenvía por chat a un tercero para abordar sin estar presente. | Ventana de validez muy corta (`QR_TTL_SECONDS = 60` s) con cuenta regresiva visible y renovación automática en pantalla + restricción `UNIQUE(qr_jti)` que impide usar la misma captura tras un primer escaneo. *Limitación residual conocida:* el préstamo presencial de la cuenta activa en vivo o la captura reenviada y escaneada en menos de 60 s no se evita solo con criptografía; ver opción `#15` de unicidad por viaje y control visual en puerta. |
| **T**ampering | Modificación de `sub`, `iat` o `exp` en el payload Base64URL antes de mostrar el QR. | La firma Ed25519 cubre exactamente la cadena completa `ab1.<payloadB64Url>`. Cualquier alteración de un solo bit invalida la firma. |
| **I**nformation Disclosure | Exposición de datos sensibles si alguien fotografía el QR de otro pasajero en la fila. | El payload `ab1` contiene únicamente UUIDs (`sub`, `jti`), `kid` e instantes Unix (`iat`, `exp`); no contiene nombre, documento, correo ni número telefónico. |
| **D**enial of Service | Solicitud abusiva en bucle a `POST /api/v1/qr/token` para agotar entropía o CPU. | Rate limit por usuario autenticado (ej. máx. 6 tokens/minuto por `sub`). |

---

### 3.3 Verificación sin conexión y sincronización de abordajes (`BUS`)

| Categoría STRIDE | Amenaza concreta | Mitigación obligatoria |
| --- | --- | --- |
| **S**poofing / Repetición | Un estudiante usa el mismo QR válido en dos buses sin conexión dentro de la ventana de 60 s. | Cada bus mantiene caché local de `jti` recientes (mín. 10 min) para bloquear repetición inmediata en el mismo vehículo; al sincronizar, el servidor aplica `UNIQUE(qr_jti)`: el segundo bus recibe `REJECTED_REPLAY` y se registra `QR_REPLAY_DETECTED` en `security_audit_logs`. |
| **T**ampering / Reloj local | El operador o sistema manipula la hora del teléfono `BUS` para aceptar QRs vencidos de horas anteriores. | Al iniciar turno (`GET /qr/public-keys`), la app calcula el desfase `serverTime - localTime` y valida con tiempo ajustado. Al sincronizar (`POST /boardings/batch`), el servidor **revalida** independientemente que `iat - skew <= scannedAt <= exp + skew` y rechaza eventos con antigüedad > `QR_OFFLINE_MAX_SYNC_HOURS` (72 h) o `scannedAt` posterior al reloj del servidor. |
| **T**ampering / Lote manipulado | Un cliente `BUS` comprometido intenta inyectar `clientEventId` repetidos o asignar abordajes a un viaje de otro conductor. | Idempotencia por `UNIQUE(client_event_id)` (`DUPLICATE_EVENT` sin duplicar filas) y verificación estricta de que `trip.operator_user_id === req.user.sub` y `scannedAt` caiga dentro del intervalo `[trip.started_at - 5m, trip.ended_at + 15m]`. |
| **I**nformation Disclosure | Robo o extravío del celular del bus con cola offline de QRs pendientes de sincronizar. | Almacenamiento local cifrado en el dispositivo (Keystore/Keychain), cola purged inmediatamente tras `ACCEPTED` o rechazo definitivo, y ausencia de nombres/correos dentro del string `ab1`. Además, el `ADMIN` puede desactivar la cuenta `BUS` comprometida para impedir nuevas sincronizaciones. |
| **R**epudiation | Disputa sobre si un abordaje se verificó en línea o sin conexión. | Los campos `was_offline`, `scanned_at` y `synced_at` quedan persistidos e inmutables en `boardings`. |

---

### 3.4 Telemetría GPS, viajes y privacidad del conductor (`BUS` y `WS /ws`)

| Categoría STRIDE | Amenaza concreta | Mitigación obligatoria |
| --- | --- | --- |
| **S**poofing / Posición falsa | Un `USUARIO` o atacante externo intenta enviar `bus.position` o `POST /trips/:tripId/positions` para mover un bus falso en el mapa. | Guardia `RolesGuard('BUS')` + verificación de propiedad (`trip.operator_user_id === sub` y `trip.status === 'EN_CURSO'`) tanto en HTTP como en el gateway `/ws`. |
| **T**ampering / GPS falso | Salto coordinado imposible o envío de coordenadas fuera del área metropolitana de Bucaramanga. | Validación de envolvente geográfica (`lat` `[6.85, 7.35]`, `lng` `[-73.35, -72.95]`), rechazo cinemático si velocidad implícita respecto al punto previo supera `40 m/s` (`144 km/h`), y descarte de precisión `accuracyMeters > 150` m. |
| **I**nformation Disclosure | Exposición de la identidad del conductor o rastreo fuera de turno en `/buses/live` o WebSocket. | El contrato de `/buses/live` y `bus.position.updated` omite por diseño `operatorUserId`, nombre y correo del operador. La app `BUS` solo transmite GPS mientras existe un viaje `EN_CURSO` iniciado explícitamente por el operador y nunca en segundo plano fuera de turno. |
| **I**nformation Disclosure | Ubicación del usuario pasajero enviada para buscar paradas cercanas (`/stops?lat=...&lng=...`). | Coordenadas procesadas exclusivamente en memoria para la consulta PostGIS `ST_DWithin` y nunca persistidas en BD ni escritas en logs HTTP. |
| **D**enial of Service | Inundación de mensajes `bus.position` o suscripciones `route.subscribe` en `/ws`. | Límite de trama WS a `16 KB`, máximo `10` suscripciones activas por socket, rate limit por socket (máx. 2 mensajes `bus.position`/segundo) y desconexión automática de sockets lentos o sin `auth` tras 5 segundos. |
| **I**nformation Disclosure (WebSocket) | Fuga del `accessToken` JWT en logs de navegador, historial o proxy al pasarlo en `?token=...`. | Prohibido pasar JWT por query string en `/ws`: clientes nativos usan cabecera `Authorization: Bearer` y navegadores web usan el primer mensaje JSON `auth` por el canal ya cifrado `wss://`. |

---

### 3.5 Administración y ciclo de vida de claves QR (`ADMIN`)

| Categoría STRIDE | Amenaza concreta | Mitigación obligatoria |
| --- | --- | --- |
| **I**nformation Disclosure | Compromiso de la clave privada Ed25519 usada para firmar QRs. | La clave privada se cifra en reposo en `qr_signing_keys.private_key_encrypted` usando AES-256-GCM con clave maestra del entorno (`QR_KEY_ENCRYPTION_SECRET`, fuera de la BD). Nunca se expone en ninguna respuesta API ni en logs. |
| **E**levation / Respuesta a incidente | Fuga sospechada de una clave firmante o abuso de cuenta `ADMIN`. | Endpoint `POST /admin/qr/keys/rotate` con opción `emergencyRevokePrevious: true` que pasa inmediatamente la clave comprometida a `REVOKED` (rechazada tanto en online como al sincronizar) y emite una clave nueva en segundos. |
| **I**nformation Disclosure | Consulta masiva o injustificada del historial de abordajes de estudiantes por parte de un `ADMIN`. | Principio de mínimo privilegio, paginación acotada (`limit <= 100`), registro obligatorio de cada lectura en `security_audit_logs` (`ADMIN_BOARDINGS_READ`), y retención limitada según decisión `#15` y revisión legal. |

---

### 3.6 Persistencia, privacidad y despliegue

| Categoría STRIDE | Amenaza concreta | Mitigación obligatoria |
| --- | --- | --- |
| **T**ampering (SQL Injection) | Inyección en filtros de búsqueda o parámetros geográficos. | Uso exclusivo de consultas parametrizadas en Drizzle ORM (`sql` con placeholders vinculados); prohibida la concatenación de cadenas en SQL. |
| **I**nformation Disclosure (Logs y respaldos) | Datos personales o secretos filtrados en logs de aplicación o copias en git. | Logger estructurado que enmascara `authorization`, `password`, `refreshToken`, `qrToken`, `lat`/`lng` de query params; `.env` excluido de git; copias de respaldo cifradas (`12_Mantenimiento/`). |
| **D**enial of Service (Crecimiento de tabla) | Crecimiento sin límite de `bus_positions` o `boardings`. | Purga/anonimización automática diaria según `RETENTION_*_DAYS` y límites de tamaño de lote (`<= 200` ítems). |

---

## 4. Requisitos técnicos verificables (lista de control para implementación y pruebas)

Antes de dar por listo cualquier módulo del backend o desplegar una versión, deben comprobarse de forma automatizada (pruebas unitarias / e2e) o por revisión:

1. **Cabeceras y red:** `helmet` habilitado, CORS restringido a orígenes explícitos de `CORS_ORIGINS` (sin `*` con credenciales), límite de cuerpo HTTP JSON (`<= 256 KB` para rutas generales y lotes de hasta 200 elementos) y límite de trama WS `<= 16 KB`.
2. **Validación de entrada:** `ValidationPipe` global activo con `whitelist: true`, `forbidNonWhitelisted: true` y `transform: true`. Ningún DTO acepta campos extra ni permite modificar `role` desde `/auth/register` o `/me`.
3. **Límites de tasa (`@nestjs/throttler` o equivalente verificado):**
   - `/auth/login`, `/auth/register`, `/auth/refresh`: límite estricto por IP (ej. `10` req/min en login/refresh; `5` req/hora en register).
   - `/qr/token`: máx. `6` req/min por usuario.
   - API general autenticada: ej. `120` req/min por usuario/IP.
4. **Criptografía:**
   - Contraseñas con `argon2`; ningún hash o secreto aparece en respuestas HTTP ni logs.
   - Firma/verificación Ed25519 con `node:crypto` (`null` como algoritmo) y comparación en tiempo constante donde aplique.
   - `refresh_tokens` guardados solo como hash SHA-256; prueba e2e obligatoria que verifique que reutilizar un `refreshToken` rotado devuelve `401` y revoca toda la sesión del usuario.
5. **Aislamiento de roles y propiedad:** pruebas e2e verificando `403` para cada combinación cruzada (`USUARIO` → `/trips/start`, `/admin/*`; `BUS` → `/qr/token`, `/admin/*`, viaje de otro operador; `ADMIN` desactivando último `ADMIN` → `409`).
6. **Privacidad verificable:**
   - `/buses/live` y `bus.position.updated` verificados por prueba para asegurar ausencia de `operatorUserId`, `email` o `name` del conductor.
   - Flujo `GET /me/privacy/export` y `POST /me/privacy/delete` cubiertos por pruebas e2e (incluyendo bloqueo `409` para `BUS` con viaje abierto o último `ADMIN`).
7. **Higiene del repositorio y datos:** `0` datos reales de personas/buses, `0` secretos reales en el código o `.env.example`, y auditoría de dependencias (`npm audit` / inventario SBOM antes de publicar).

---

## 5. Puntos abiertos que requieren decisión del dueño o revisión legal

1. **Acceso a ubicación en vivo (`#6`):** confirmar si se mantiene sesión obligatoria para `USUARIO` (supuesto actual) o si se restringe por ruta / se abre lectura pública.
2. **QR en v1 y reglas anti-abuso en puerta (`#2`, `#15`):**
   - Decidir si el módulo QR entra en v1 (`FEATURE_QR_BOARDING_ENABLED`).
   - Decidir si un estudiante puede registrar un solo abordaje por viaje (**Opción A**) o múltiples con QRs distintos (**Opción B**).
   - Decidir qué dato mínimo se muestra en la pantalla del perfil `BUS` tras validar un QR (solo estado verde/rojo vs. nombre parcial).
3. **Plazos de retención (`#10`, `#15`):** definir junto con asesoría legal los días exactos de `RETENTION_BUS_POSITIONS_DAYS`, `RETENTION_BOARDINGS_DAYS` y `RETENTION_AUDIT_LOGS_DAYS` conforme a la normativa colombiana de protección de datos personales.
