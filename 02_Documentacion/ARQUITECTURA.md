# Arquitectura del sistema · App Bus

Documento contractual de arquitectura para la versión v1 de **App Bus**, aplicación web y móvil para el seguimiento de buses universitarios y registro de abordajes en el área metropolitana de Bucaramanga (Bucaramanga, Floridablanca, Girón y Piedecuesta).

---

## 1. Principios rectores

1. **Un solo backend para todas las plataformas** (Registro de decisiones `#4b`): Android, iOS y web consumen exactamente la misma API REST (`/api/v1`), el mismo contrato OpenAPI (`/api/docs`, exportado en `02_Documentacion/openapi.yaml`), la misma base de datos PostgreSQL + PostGIS y el mismo canal WebSocket estándar (`/ws`).
2. **Diseño nativo por plataforma** (Registro de decisiones `#4a`): las aplicaciones móviles respetan los lineamientos nativos de Android (Material) y de iOS (guías de interfaz de Apple).
3. **Separación estricta de los tres perfiles** (Registro de decisiones `#14`):
   - `USUARIO`: consulta rutas, paradas, posiciones en vivo y llegada estimada; genera su código QR dinámico de abordaje y ejerce sus derechos de privacidad.
   - `ADMIN`: administra usuarios, roles, flota de buses, rutas, paradas, claves de firma QR y consultas operativas y de abordajes.
   - `BUS`: cuenta asignada al celular del bus (conductor u operador); inicia y finaliza viajes, transmite la ubicación del vehículo, verifica códigos QR (incluso sin conexión) y sincroniza los registros de abordaje.
4. **Proyecto no comercial y privacidad desde el diseño** (Registro de decisiones `#9` y `#10`): minimización de datos personales, retención acotada configurable por variables de entorno, ningún dato real de personas o buses reales en el repositorio ni en pruebas, y separación entre la identidad del conductor y los datos públicos/de usuario del bus en vivo.
5. **Preparación para evolución sin romper contratos**: la arquitectura y los esquemas de entrada soportan hoy el envío de posición desde el celular del perfil `BUS` (`source = "PHONE"`) y dejan listo el campo `source = "GPS_DEVICE"` para futuros dispositivos dedicados (Registro de decisiones `#3`).

---

## 2. Estado de decisiones, supuestos y opciones pendientes del dueño

En la tabla siguiente se consolida lo ya decidido frente a lo que permanece abierto para decisión del dueño del proyecto. **Ningún módulo debe asumir como definitiva una opción marcada como pendiente.**

| # | Tema | Estado | Definición actual u opciones abiertas |
| --- | --- | --- | --- |
| `#1` | Mapa propio con datos abiertos o proveedor comercial | **Pendiente del dueño** | **Opción A (mapa propio):** datos OpenStreetMap recortados al área metropolitana, teselas vectoriales (`PMTiles` generadas con Planetiler) alojadas por el proyecto y renderizado con MapLibre GL en web y móvil, con atribución ODbL obligatoria.<br>**Opción B (proveedor externo):** SDK/teselas de un proveedor comercial con cuota gratuita o de pago. *Implicación en arquitectura:* la API del backend entrega geometrías GeoJSON y coordenadas WGS84 independientemente del proveedor visual elegido. |
| `#2` | Alcance de la primera versión (v1) | **Pendiente del dueño** | **Opción A:** v1 solo incluye visualización en vivo del bus, rutas, paradas y llegada estimada (módulos de QR y abordajes deshabilitados mediante bandera de configuración `FEATURE_QR_BOARDING_ENABLED=false`).<br>**Opción B:** v1 incluye también emisión, escaneo offline y registro de abordajes por QR (`FEATURE_QR_BOARDING_ENABLED=true`). *Este contrato especifica ambos bloques desacoplados para soportar cualquiera de las dos decisiones.* |
| `#3` | Fuente de posición del bus | **Decidido** | Celular del conductor u operador (perfil `BUS`) vía WebSocket o REST. El contrato incluye `source: "PHONE" \| "GPS_DEVICE"` para incorporar rastreadores dedicados más adelante sin cambiar la API base. |
| `#4` | Stack del backend | **Decidido** | Node.js ≥ 22, TypeScript estricto, NestJS 12 (`@nestjs/core` 12.6.2), PostgreSQL + PostGIS, Drizzle ORM (`0.45.4` + `drizzle-kit` `0.31.11`, driver `pg`), `@nestjs/platform-ws` (WebSocket estándar, sin Socket.IO), `class-validator`, `@nestjs/swagger`, `argon2`, JWT de acceso + refresh rotativo, firma QR Ed25519 con `node:crypto`, pruebas Jest + supertest. |
| `#4a` | Diseño nativo Android e iOS | **Decidido** | Experiencia y componentes propios de cada sistema operativo. |
| `#4b` | Backend único | **Decidido** | API, base de datos y canal en tiempo real compartidos por Android, iOS y web. |
| `#4c` | Construcción de clientes móviles y web | **Pendiente del dueño** | **Opción A (nativo puro):** Android con Kotlin + Jetpack Compose y iOS con Swift + SwiftUI (máxima fidelidad nativa, doble código cliente).<br>**Opción B (multiplataforma adaptado):** único código base adaptado por plataforma (menor esfuerzo inicial, menor fidelidad o mayor fricción con APIs de sistema). Web: pendiente definir framework específico. |
| `#5` | Alojamiento e infraestructura | **Pendiente del dueño** | **Opción A:** VPS único gestionado por el proyecto con Docker Compose (Nginx/Caddy TLS + NestJS + PostgreSQL/PostGIS + servidor estático de mapa).<br>**Opción B:** plataforma PaaS y base de datos gestionada en la nube. |
| `#6` | Quién puede ver la ubicación en vivo | **Supuesto, por confirmar** | **Supuesto activo en v1:** toda consulta de buses en vivo, ETA y suscripción WebSocket exige **sesión iniciada** (`USUARIO` o `ADMIN`).<br>**Opciones pendientes del dueño:** **Opción A:** mantener sesión obligatoria para cualquier usuario registrado; **Opción B:** restringir visibilidad por ruta asignada al estudiante; **Opción C:** permitir lectura pública sin cuenta (requeriría retirar autenticación en endpoints de lectura y `/ws` público, bajo revisión de privacidad). |
| `#7` | Reutilización de proyectos previos | **Decidido** | No se reutilizan; el backend y sus contratos se construyen desde cero. |
| `#8` | Cantidad inicial de buses y rutas | **Pendiente del dueño** | Pendiente de confirmación (dimensionamiento base previsto: ~3 buses iniciales, 2.000–5.000 usuarios registrados y hasta ~500 conexiones simultáneas). |
| `#9` | Proyecto no comercial | **Decidido** | Sin contratos comerciales, SLA comercial ni facturación. |
| `#10` | Privacidad desde el diseño | **Decidido** | Recolección mínima, separación de identidad del conductor respecto al mapa público, retención acotada y borradores legales sujetos a revisión profesional. |
| `#11` | Canales de publicación móvil | **Supuesto, por confirmar** | **Supuesto:** Google Play (Android), App Store (iOS) y Web.<br>**Alternativa pendiente del dueño:** distribución web (PWA) o distribución interna sin tiendas públicas. |
| `#12` | Licencia del código fuente | **Pendiente del dueño** | Pendiente elegir licencia abierta (por ejemplo MIT o Apache-2.0) o repositorio sin licencia abierta. |
| `#13` | Nombre definitivo del producto | **Pendiente del dueño** | "App Bus" se utiliza como nombre provisional en rutas técnicas, encabezados y prefijos de tokens (`ab1`). |
| `#14` | Tres perfiles de acceso | **Decidido** | `USUARIO`, `ADMIN` y `BUS`. |
| `#15` | Detalles operativos del QR de abordaje | **Parcialmente decidido** | **Decidido:** QR dinámico firmado por el backend con caducidad corta en segundos (invalida capturas de pantalla), verificación offline por el perfil `BUS` y sincronización diferida.<br>**Pendiente del dueño (requiere revisión legal):** **Opción A / B / C de retención** de abordajes y posiciones (ver `05_Base_de_Datos/README.md`), política ante **doble escaneo de un mismo estudiante en el mismo viaje** (**Opción A:** permitir un único abordaje por usuario y viaje; **Opción B:** permitir múltiples escaneos si son QR distintos), y qué dato mínimo se muestra en la pantalla del perfil `BUS` al validar (solo OK/Error vs. nombre de pila del estudiante). |
| `ETA` | Motor de cálculo de llegada estimada | **Pendiente del dueño** | **Opción A (integrada en PostGIS):** proyección geométrica del bus sobre la `LineString` de la ruta + velocidad reciente suavizada y tiempos base entre paradas, sin servicios externos.<br>**Opción B (motor vial externo):** instancia dedicada de Valhalla (o OSRM) con malla vial de OpenStreetMap para ajuste de ruta (*map matching*) y enrutamiento dinámico.<br>*La v1 define la interfaz de servicio de ETA de modo que pueda usar Opción A de salida y sustituirse por Opción B sin alterar la API.* |

---

## 3. Vista de componentes

El sistema sigue una **arquitectura monolítica modular** en NestJS 12 respaldada por PostgreSQL + PostGIS. Para el volumen objetivo (3 a 10 buses activos, 2.000–5.000 cuentas y ~500 clientes WebSocket concurrentes), una única instancia del backend con difusión en memoria por sala (`routeId`) minimiza latencia, complejidad operativa y superficie de ataque, manteniendo módulos desacoplados listos para escalar horizontalmente si la demanda crece.

```mermaid
flowchart TB
    subgraph Clientes
        U_AND["App Android (Perfil USUARIO)<br/>Diseño nativo Material"]
        U_IOS["App iOS (Perfil USUARIO)<br/>Diseño nativo Apple"]
        WEB["Web Pasajeros y Panel Admin<br/>(USUARIO / ADMIN)"]
        BUS_APP["App Bus (Perfil BUS)<br/>Telemetría GPS + Escáner QR Offline"]
        SIM["Simulador de Buses (Pruebas)<br/>Datos ficticios"]
    end

    subgraph Borde["Borde y Transporte Seguro"]
        PROXY["Proxy Inverso TLS (HTTPS / WSS)<br/>Terminación TLS, límites de tamaño y cabeceras"]
    end

    subgraph Backend["Backend Único · NestJS 12 (Node ≥ 22, TypeScript)"]
        direction TB
        HTTP["API REST /api/v1<br/>ValidationPipe + Helmet + Rate Limit + OpenAPI"]
        WS["Gateway WebSocket /ws<br/>(@nestjs/platform-ws · Salas por routeId)"]

        AUTH["AuthModule & UsersModule<br/>Argon2id + JWT acceso + Refresh rotativo"]
        FLEET["FleetModule & RoutesModule<br/>Buses, Rutas LineString, Paradas y Secuencia"]
        TRIPS["TripsModule & TelemetryModule<br/>Ciclo de viaje, Snapping PostGIS, Difusión y ETA"]
        QR["QrModule & BoardingsModule<br/>Firma/Claves Ed25519 + Lotes idempotentes"]
        PRIV["PrivacyModule & HealthModule<br/>Exportación, Supresión, Purga retención y /health"]
    end

    subgraph Datos["Persistencia y Cartografía"]
        PG[("PostgreSQL + PostGIS (SRID 4326)<br/>Drizzle ORM + Migraciones SQL")]
        MAP["Servidor de Mapa Propio (Opcional según #1)<br/>PMTiles / Estilos / Iconos (ODbL)"]
        ETA_OPT["Motor Vial Externo (Opcional Opción B)<br/>Valhalla sobre OSM"]
    end

    U_AND & U_IOS & WEB -->|HTTPS + WSS| PROXY
    BUS_APP -->|HTTPS + WSS| PROXY
    SIM -.->|HTTP + WS pruebas| PROXY

    U_AND & U_IOS & WEB -.->|Teselas vectoriales| MAP

    PROXY --> HTTP
    PROXY --> WS

    HTTP --> AUTH & FLEET & TRIPS & QR & PRIV
    WS --> AUTH & TRIPS

    AUTH & FLEET & TRIPS & QR & PRIV --> PG
    TRIPS -.->|Solo si Opción B ETA| ETA_OPT
```

### Responsabilidad de cada módulo del backend

| Módulo | Carpeta lógica sugerida | Responsabilidad principal |
| --- | --- | --- |
| `AuthModule` | `src/modules/auth` | Registro (`USUARIO`), login con Argon2, emisión de JWT de acceso, rotación de `refresh_tokens` con detección de reutilización, cierre de sesión, `JwtAuthGuard` y `RolesGuard`. |
| `UsersModule` | `src/modules/users` | Perfil propio (`GET/PATCH /me`), gestión de usuarios y roles (`ADMIN`), semilla idempotente del primer administrador desde variables de entorno. |
| `FleetModule` | `src/modules/fleet` | Alta, actualización, asignación opcional de operador `BUS` y desactivación segura de buses (`buses`). |
| `RoutesModule` | `src/modules/routes` | CRUD de rutas (`routes` con `LineString`), paradas (`stops` con `Point`) y secuencia ordenada (`route_stops`) con cálculo automático de `line_fraction` y `distance_from_start_m` en PostGIS. |
| `TripsModule` | `src/modules/trips` | Inicio y cierre de viajes (`EN_CURSO`, `FINALIZADO`, `CANCELADO`), asegurando unicidad de viaje activo por bus y por operador. |
| `TelemetryModule` | `src/modules/telemetry` | Recepción de posiciones (`WS` y `REST` unitario/lote), validación cinemática y de desvío, proyección en PostGIS, difusión por sala `routeId` en `/ws` y cálculo de ETA (`GET /stops/:stopId/eta`). |
| `QrModule` | `src/modules/qr` | Custodia y rotación de claves Ed25519 (`qr_signing_keys`), emisión de tokens `ab1` de vida corta para `USUARIO` y publicación de claves públicas (`ACTIVE` / `VERIFY_ONLY`) para `BUS`. |
| `BoardingsModule` | `src/modules/boardings` | Validación de lote idempotente de escaneos offline/online (`POST /boardings/batch`), control anti-repetición por `qr_jti` y consulta restringida para `ADMIN`. |
| `PrivacyModule` | `src/modules/privacy` | Exportación portable (`/me/privacy/export`), solicitud y ejecución de eliminación/anonimización (`/me/privacy/delete`), auditoría de seguridad y tarea programada de purga por retención. |
| `HealthModule` | `src/modules/health` | Verificación de vida de proceso, conectividad PostgreSQL y extensión PostGIS (`GET /api/v1/health`). |

---

## 4. Flujos de datos principales

### Flujo (a): Envío de posición del Bus → Backend → Difusión WebSocket por ruta

```mermaid
sequenceDiagram
    autonumber
    actor Bus as Perfil BUS (Celular / Simulador)
    participant WS as Gateway /ws (TelemetryModule)
    participant DB as PostgreSQL + PostGIS
    actor Pass as Usuarios suscritos a routeId

    Pass->>WS: WS Connect (Header Bearer JWT o msg "auth")
    WS-->>Pass: { type: "auth.ok" }
    Pass->>WS: { type: "route.subscribe", data: { routeId } }
    WS-->>Pass: { type: "route.subscribed", data: { routeId, activeTrips } }

    loop Cada 3-5 s durante viaje EN_CURSO
        Bus->>WS: { type: "bus.position", data: { tripId, lat, lng, speedMps, headingDeg, accuracyMeters, recordedAt, source } }
        WS->>DB: Validar viaje EN_CURSO del operador + validar lat/lng/velocidad
        DB->>DB: ST_LineLocatePoint & ST_ClosestPoint sobre routes.path_geom
        DB->>DB: INSERT bus_positions (ON CONFLICT DO NOTHING) + UPDATE trips (last_*)
        DB-->>WS: Posición proyectada, fracción de ruta y desvíos
        WS-->>Bus: { type: "bus.position.ack", data: { tripId, recordedAt, accepted: true } }
        WS-->>Pass: { type: "bus.position.updated", data: { tripId, busId, routeId, position, snappedPosition, routeProgress, speedMps, headingDeg, offRoute, lastPositionAt } }
    end

    Note over Bus,WS: Si se pierde red, Bus almacena en cola local y al volver llama POST /api/v1/trips/:tripId/positions/batch
```

**Reglas concretas del flujo (a):**
1. El cliente `BUS` solo puede reportar posiciones sobre un `tripId` cuyo estado sea `EN_CURSO` y cuyo `operator_user_id` coincida con su `sub` del JWT.
2. Si `accuracyMeters > 150` o si la velocidad implícita entre el último punto aceptado y el nuevo supera un umbral físico razonable (`40 m/s` ≈ `144 km/h`), la muestra se rechaza (sin corromper la última posición válida del viaje).
3. Al recuperar conectividad tras una zona sin cobertura, el perfil `BUS` envía la cola pendiente mediante `POST /api/v1/trips/:tripId/positions/batch`; el servidor inserta la traza histórica en `bus_positions` de forma idempotente y actualiza `trips.last_*` **únicamente** si el punto válido más reciente del lote tiene `recorded_at > trips.last_position_at`.
4. En la difusión (`bus.position.updated`) **nunca** se incluye el `operatorUserId`, nombre del conductor ni identificadores personales del teléfono.

---

### Flujo (b): Cálculo y consulta de llegada estimada (ETA)

```mermaid
sequenceDiagram
    autonumber
    actor Usuario as Perfil USUARIO / ADMIN
    participant API as TelemetryModule (GET /stops/:stopId/eta)
    participant DB as PostgreSQL + PostGIS

    Usuario->>API: GET /api/v1/stops/:stopId/eta?routeId=...
    API->>DB: Consultar parada y rutas asociadas (route_stops: line_fraction, estimated_offset_sec)
    API->>DB: Consultar viajes EN_CURSO de esas rutas con last_route_fraction <= stop.line_fraction
    DB-->>API: Estado actual de buses aguas arriba + últimas muestras recientes en bus_positions
    Note over API: Opción A (PostGIS):<br/>distancia_m = (stop_fraction - bus_fraction) * route.length_meters<br/>v_eff = clamp(EMA(últimas 5 velocidades válidas), 3.0 m/s, 18.0 m/s)<br/>eta_s = distancia_m / v_eff + ajuste por paradas intermedias
    Note over API: Opción B (si se habilita):<br/>Consultar tiempo vial al motor Valhalla
    API-->>Usuario: 200 OK { stop, arrivals: [{ tripId, busCode, routeId, distanceMeters, etaSeconds, estimatedArrivalAt, calculationMethod }] }
```

**Reglas concretas del flujo (b):**
1. **Filtrado direccional**: para una ruta de trazado dirigido (`LineString` del punto inicial al punto final), solo son candidatos a llegar a una parada los buses con viaje `EN_CURSO` que cumplen `trips.last_route_fraction <= route_stops.line_fraction + 0.005` (pequeña tolerancia por ruido GPS junto a la parada). Los buses que ya sobrepasaron la parada no se listan como próximos arribos.
2. **Cálculo determinista (Opción A — por defecto en v1 mientras no haya motor vial externo):**
   - Distancia restante sobre la polilínea: `remainingMeters = max(0, (stop.lineFraction - trip.lastRouteFraction) * route.lengthMeters)`.
   - Velocidad efectiva `vEff`: promedio móvil exponencial (EMA, $\alpha = 0.4$) de las velocidades registradas en los últimos 90 segundos del viaje. Si el bus está detenido en congestión o semáforo (`vEff < 3.0 m/s`) o no hay muestras recientes, se acota al rango `[3.0 m/s, 18.0 m/s]` (10,8 km/h a 64,8 km/h urbano) o se usa la diferencia relativa de `estimated_offset_sec` configurada en `route_stops`.
   - Si el bus reporta desvío severo (`ST_Distance` > 120 m respecto a `path_geom`), la respuesta marca `calculationMethod: "DEGRADED_OFF_ROUTE"` para que las aplicaciones informen al usuario que el estimado es aproximado.
3. **Frescura de datos**: si `now() - trip.last_position_at > 120 s`, el arribo se marca o excluye según umbral de telemetría obsoleta (`TELEMETRY_STALE_SECONDS`), evitando mostrar llegadas falsas de un teléfono apagado.

---

### Flujo (c): QR dinámico firmado — emisión, verificación sin conexión y sincronización

```mermaid
sequenceDiagram
    autonumber
    actor Est as App USUARIO (Estudiante)
    actor Bus as App BUS (Escáner en el bus)
    participant API as QrModule & BoardingsModule
    participant DB as PostgreSQL

    Note over Bus,API: 0. Preparación previa (con conexión al iniciar turno)
    Bus->>API: GET /api/v1/qr/public-keys
    API-->>Bus: Claves Ed25519 (ACTIVE + VERIFY_ONLY) + serverTime + clockSkewToleranceSeconds
    Note over Bus: Guarda claves y calcula offset de reloj local (serverTime - localTime)

    Note over Est,API: 1. Emisión del QR dinámico (con conexión)
    Est->>API: POST /api/v1/qr/token (Bearer JWT USUARIO)
    API->>API: Genera jti (UUID v4), iat, exp = iat + 60s; firma Ed25519 con clave ACTIVE
    API-->>Est: 201 { qrToken: "ab1.<payloadB64Url>.<sigB64Url>", jti, expiresAt }
    Est->>Est: Renderiza QR en pantalla con cuenta regresiva y auto-renovación antes de exp

    Note over Est,Bus: 2. Verificación sin conexión en el bus
    Est-->>Bus: Muestra QR en pantalla
    Bus->>Bus: Decodifica ab1, verifica firma Ed25519 con clave local (kid),<br/>verifica ventana [iat - 15s, exp + 15s] usando reloj ajustado,<br/>y consulta caché local de jti ya escaneados (anti-repetición offline)
    Bus->>Bus: Guarda evento en cola SQLite/almacenamiento cifrado local:<br/>{ clientEventId, tripId, qrToken, scannedAt, wasOffline }
    Bus-->>Est: Feedback inmediato en pantalla (Aceptado / Rechazado)

    Note over Bus,DB: 3. Sincronización diferida al recuperar señal
    Bus->>API: POST /api/v1/boardings/batch (Bearer JWT BUS, 1..200 ítems)
    API->>DB: Verifica tripId, firma Ed25519 (ACTIVE o VERIFY_ONLY),<br/>ventana histórica iat - skew <= scannedAt <= exp + skew,<br/>estado activo del pasajero e inserción con UNIQUE(client_event_id) y UNIQUE(qr_jti)
    API-->>Bus: 200 { results: [{ clientEventId, status: "ACCEPTED" | "DUPLICATE_EVENT" | "REJECTED_..." }] }
    Bus->>Bus: Elimina de cola local los eventos ACCEPTED / DUPLICATE_EVENT / REJECTED_* definitivos
```

**Reglas concretas del flujo (c):**
1. **Resistencia a capturas de pantalla**: cada token `ab1` caduca en `QR_TTL_SECONDS` (valor por defecto recomendado: **60 segundos**, configurable entre 30 y 90 s). La app del usuario solicita un token nuevo cada ~45 segundos mientras la pantalla del QR esté abierta y nunca reutiliza un `jti`.
2. **Doble defensa anti-repetición**:
   - **Sin conexión**: cada app `BUS` conserva localmente los `jti` aceptados al menos durante `QR_TTL_SECONDS + 2 * QR_CLOCK_SKEW_SECONDS + margen` (mínimo 10 minutos).
   - **En servidor**: `boardings.qr_jti` tiene restricción `UNIQUE`. Si un mismo QR se presentara en dos buses sin conexión antes de caducar, el primero que sincronice queda `ACCEPTED` y el segundo devuelve `REJECTED_REPLAY` y se registra en `security_audit_logs`.
3. **Protección contra deriva de reloj**: el escáner `BUS` ajusta su reloj comparando `serverTime` en `GET /api/v1/qr/public-keys` (y cabecera HTTP `Date`) al iniciar el turno; en el servidor también se exige que `scannedAt` no exceda `QR_OFFLINE_MAX_SYNC_HOURS` (por defecto 72 h) hacia el pasado ni el tiempo presente más tolerancia.
4. **Regla pendiente del dueño (`#15`)**: si un mismo estudiante genera un **segundo QR distinto** (otro `jti`) dentro del mismo viaje para subir dos veces o prestar el acceso, el contrato soporta marcarlo como permitido (**Opción B**) o bloquearlo mediante índice único parcial por `(trip_id, passenger_user_id)` (**Opción A**).

---

### Flujo (d): Inicio de sesión, autorización y rotación de token de refresco

```mermaid
sequenceDiagram
    autonumber
    actor Cliente as Cliente (Web / Android / iOS / Bus)
    participant Auth as AuthModule (/api/v1/auth)
    participant DB as PostgreSQL (users, refresh_tokens)

    Cliente->>Auth: POST /api/v1/auth/login { email, password }
    Auth->>DB: Buscar user por email en minúsculas; verificar is_active = true
    Auth->>Auth: Verificar password contra password_hash (Argon2id)
    Auth->>DB: Generar refreshToken opaco (32 bytes aleatorios), guardar SHA-256 en refresh_tokens
    Auth-->>Cliente: 200 { accessToken (JWT 15 min), refreshToken, expiresIn: 900, user }

    Cliente->>Auth: Peticiones REST (Authorization: Bearer accessToken)
    Note over Auth: JwtAuthGuard valida firma + exp; RolesGuard valida rol (@Roles)

    Cliente->>Auth: POST /api/v1/auth/refresh { refreshToken }
    Auth->>DB: Buscar hash SHA-256 en refresh_tokens
    alt Token válido, no expirado y revoked_at IS NULL
        Auth->>DB: Transacción: revocar token actual + insertar nuevo refreshToken enlazado (replaced_by_token_id) + verificar user.is_active
        Auth-->>Cliente: 200 { accessToken, refreshToken: nuevo, expiresIn: 900 }
    else Token ya revocado (reutilización / posible robo)
        Auth->>DB: Revocar TODOS los refresh_tokens activos de ese user_id + auditar incidente
        Auth-->>Cliente: 401 Unauthorized
    end

    Cliente->>Auth: POST /api/v1/auth/logout { refreshToken, allSessions? }
    Auth->>DB: Marcar revoked_at = now() (uno o todos del usuario)
    Auth-->>Cliente: 200 { revoked: true }
```

**Reglas concretas del flujo (d):**
1. El JWT de acceso tiene vida corta (`JWT_ACCESS_TTL_SECONDS=900`, 15 minutos) y **no** contiene correo, nombre ni datos personales (solo `sub`, `role`, `jti`, `iat`, `exp`).
2. Los `refresh_tokens` son cadenas opacas aleatorias de alta entropía que **nunca** se guardan en texto plano en la base de datos: se almacena su resumen criptográfico SHA-256.
3. Si un usuario es desactivado (`is_active = false`) o su rol es modificado por un `ADMIN`, el servidor revoca todos sus `refresh_tokens` vigentes de inmediato y rechaza el refresco.

---

## 5. Escalabilidad, operación y compatibilidad futura

- **Capacidad de la v1 en instancia única**: con 3 a 10 buses reportando cada 3 segundos (≤ 4 escrituras/s) y hasta 500 clientes WebSocket suscritos, una sola instancia NestJS + PostgreSQL/PostGIS procesa las actualizaciones en menos de 10 ms por mensaje sin necesidad de bróker externo.
- **Creciendo más allá de una instancia**: si en el futuro se despliegan múltiples réplicas de backend detrás de un balanceador, `TelemetryModule` encapsula el publicador de eventos de sala tras una interfaz `RealtimeBusPublisher` que hoy opera en memoria (`Map<routeId, Set<WebSocket>>`) y mañana puede respaldarse con Redis Pub/Sub sin cambiar el contrato WebSocket de los clientes.
- **Incorporación futura de GPS dedicado (`#3`)**: un servicio receptor de hardware (por ejemplo compatible con Traccar o protocolo propio por TCP/MQTT) podrá autenticarse como un adaptador interno y reutilizar exactamente la misma lógica de validación, proyección PostGIS y difusión en `TelemetryModule` indicando `source: "GPS_DEVICE"`.
- **Atribución cartográfica**: si se elige mapa propio basado en OpenStreetMap (`#1` Opción A), todas las interfaces cliente deben incluir la atribución visible exigida por la licencia ODbL (`© OpenStreetMap contributors`).
