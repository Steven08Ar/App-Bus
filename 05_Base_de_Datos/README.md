# Modelo de datos · PostgreSQL + PostGIS (App Bus)

Especificación física y relacional de la base de datos única del sistema, gestionada con **Drizzle ORM** (`drizzle-orm` + `drizzle-kit`, driver `pg`) y migraciones SQL versionadas.

---

## 1. Motor, extensiones y convenciones

- **Motor:** PostgreSQL 16+ con extensión **PostGIS** activada en la migración inicial:
  ```sql
  CREATE EXTENSION IF NOT EXISTS postgis;
  CREATE EXTENSION IF NOT EXISTS pgcrypto;
  ```
- **Sistema de referencia espacial (SRID):**
  - Todas las columnas geométricas se almacenan en **SRID `4326` (WGS84, orden `[lng, lat]`)**: `geometry(Point, 4326)` y `geometry(LineString, 4326)`.
  - Todos los cálculos de distancia y longitud en metros utilizan conversión a geografía esferoidal (`::geography`), que devuelve metros exactos sin distorsión de proyección (o SRID `3116` MAGNA-SIRGAS / Colombia Bogotá cuando se requieran operaciones planas auxiliares).
- **Convenciones de esquema:**
  - Nombres de tablas, columnas, índices y restricciones en `snake_case` en SQL; mapeados a `camelCase` en la capa de dominio/API.
  - Claves primarias: `uuid` generadas con `gen_random_uuid()`.
  - Marcas temporales: `timestamptz` almacenadas siempre en UTC.
  - Banderas y catálogos: restricciones `CHECK` explícitas (o `ENUM` SQL versionados) para garantizar integridad incluso fuera del ORM.
- **Privacidad de los datos:** ninguna posición real de personas ni de buses reales puede insertarse en migraciones de semilla ni en pruebas automatizadas.

---

## 2. Diagrama Entidad–Relación (ERD)

```mermaid
erDiagram
    users ||--o{ refresh_tokens : "posee"
    users ||--o{ user_consents : "otorga"
    users ||--o| buses : "opera (opcional)"
    users ||--o{ trips : "conduce (BUS)"
    users ||--o{ boardings : "aborda (USUARIO)"
    users ||--o{ boardings : "registra (BUS)"
    users ||--o{ privacy_requests : "solicita"
    users ||--o{ security_audit_logs : "genera"

    buses ||--o{ trips : "realiza"
    routes ||--o{ trips : "asigna"
    routes ||--o{ route_stops : "contiene"
    stops ||--o{ route_stops : "pertenece"

    trips ||--o{ bus_positions : "emite"
    trips ||--o{ boardings : "registra"
    stops ||--o{ boardings : "referencia (opcional)"
    qr_signing_keys ||--o{ boardings : "firma (kid)"

    users {
        uuid id PK
        varchar name
        varchar email UK
        text password_hash
        varchar role
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }

    refresh_tokens {
        uuid id PK
        uuid user_id FK
        varchar token_hash UK
        timestamptz expires_at
        timestamptz revoked_at
        uuid replaced_by_token_id FK
        timestamptz created_at
    }

    user_consents {
        uuid id PK
        uuid user_id FK
        varchar consent_type
        text version
        timestamptz accepted_at
        timestamptz revoked_at
    }

    buses {
        uuid id PK
        varchar code UK
        varchar plate UK
        integer capacity
        uuid assigned_operator_user_id FK
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }

    routes {
        uuid id PK
        varchar code UK
        varchar name
        text description
        varchar color_hex
        geometry path_geom
        double length_meters
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }

    stops {
        uuid id PK
        varchar code UK
        varchar name
        varchar address_hint
        geometry location_geom
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }

    route_stops {
        uuid id PK
        uuid route_id FK
        uuid stop_id FK
        integer sequence
        double line_fraction
        double distance_from_start_m
        integer estimated_offset_sec
        timestamptz created_at
    }

    trips {
        uuid id PK
        uuid bus_id FK
        uuid route_id FK
        uuid operator_user_id FK
        varchar status
        timestamptz started_at
        timestamptz ended_at
        geometry last_position_geom
        geometry last_snapped_geom
        double last_route_fraction
        double last_speed_mps
        double last_heading_deg
        timestamptz last_position_at
        timestamptz created_at
        timestamptz updated_at
    }

    bus_positions {
        uuid id PK
        uuid trip_id FK
        uuid bus_id FK
        uuid route_id FK
        uuid client_point_id
        geometry location_geom
        geometry snapped_geom
        double route_fraction
        double speed_mps
        double heading_deg
        double accuracy_meters
        varchar source
        timestamptz recorded_at
        timestamptz received_at
    }

    qr_signing_keys {
        varchar kid PK
        varchar algorithm
        text public_key_pem
        varchar public_key_raw_b64url
        text private_key_encrypted
        varchar status
        timestamptz activated_at
        timestamptz verify_until
        timestamptz revoked_at
        timestamptz created_at
    }

    boardings {
        uuid id PK
        uuid client_event_id UK
        uuid trip_id FK
        uuid bus_id FK
        uuid route_id FK
        uuid passenger_user_id FK
        uuid operator_user_id FK
        uuid stop_id FK
        uuid qr_jti UK
        varchar qr_kid FK
        boolean was_offline
        timestamptz scanned_at
        timestamptz synced_at
        timestamptz created_at
    }

    privacy_requests {
        uuid id PK
        uuid user_id FK
        varchar subject_ref_hash
        varchar request_type
        varchar status
        varchar reason
        timestamptz requested_at
        timestamptz completed_at
        text summary
    }

    security_audit_logs {
        uuid id PK
        uuid actor_user_id FK
        varchar actor_role
        varchar event_type
        varchar target_type
        varchar target_id
        varchar outcome
        varchar ip_hash
        jsonb metadata_json
        timestamptz created_at
    }
```

---

## 3. Definición detallada de tablas

### 3.1 `users` *(esquema base compartido)*
Almacena las cuentas de los tres perfiles (`USUARIO`, `ADMIN`, `BUS`).

| Columna | Tipo SQL | Nulo | Por defecto | Restricciones / Descripción |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | No | `gen_random_uuid()` | `PRIMARY KEY`. |
| `name` | `varchar(120)` | No | — | Nombre visible. Al anonimizar por supresión se reemplaza por `"Cuenta eliminada"`. |
| `email` | `varchar(254)` | No | — | `UNIQUE`, normalizado en minúsculas y sin espacios extremos. |
| `password_hash` | `text` | No | — | Hash Argon2id generado con paquete `argon2`. |
| `role` | `varchar(16)` | No | `'USUARIO'` | `CHECK (role IN ('USUARIO', 'ADMIN', 'BUS'))`. |
| `is_active` | `boolean` | No | `true` | Permite desactivar cuentas sin destruir integridad referencial histórica. |
| `created_at` | `timestamptz` | No | `now()` | Fecha de creación UTC. |
| `updated_at` | `timestamptz` | No | `now()` | Fecha de última actualización UTC. |

**Índices:**
- `users_email_uidx` (`UNIQUE` sobre `LOWER(email)`).
- `users_role_active_idx` sobre `(role, is_active)`.

---

### 3.2 `refresh_tokens` *(esquema base compartido)*
Sesiones de refresco rotativas. Nunca almacena el token en claro.

| Columna | Tipo SQL | Nulo | Por defecto | Restricciones / Descripción |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | No | `gen_random_uuid()` | `PRIMARY KEY`. |
| `user_id` | `uuid` | No | — | `REFERENCES users(id) ON DELETE CASCADE`. |
| `token_hash` | `varchar(64)` | No | — | `UNIQUE`, SHA-256 hexadecimal del refresh token opaco. |
| `expires_at` | `timestamptz` | No | — | Fecha límite de validez. |
| `revoked_at` | `timestamptz` | Sí | `NULL` | `NULL` mientras está activo; marca temporal al rotar, cerrar sesión o revocar. |
| `replaced_by_token_id` | `uuid` | Sí | `NULL` | `REFERENCES refresh_tokens(id) ON DELETE SET NULL`, enlaza cadena de rotación. |
| `created_at` | `timestamptz` | No | `now()` | Fecha de emisión UTC. |

**Índices:**
- `refresh_tokens_hash_uidx` (`UNIQUE` sobre `token_hash`).
- `refresh_tokens_user_active_idx` sobre `(user_id, revoked_at, expires_at)`.
- `refresh_tokens_expires_idx` sobre `(expires_at)` (para purga automática).

---

### 3.3 `user_consents` *(prueba verificable de autorización)*
Registra la aceptación y revocación de la política de privacidad y de la autorización de ubicación laboral para el perfil `BUS`.

| Columna | Tipo SQL | Nulo | Por defecto | Restricciones / Descripción |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | No | `gen_random_uuid()` | `PRIMARY KEY`. |
| `user_id` | `uuid` | No | — | `REFERENCES users(id) ON DELETE CASCADE`. |
| `consent_type` | `varchar(32)` | No | — | `CHECK (consent_type IN ('PRIVACY_POLICY', 'BUS_LOCATION'))`. |
| `version` | `text` | No | — | Versión aceptada (ej. `2026-11-v1`, contrastada contra `PRIVACY_POLICY_VERSION`). |
| `accepted_at` | `timestamptz` | No | `now()` | Instante exacto de aceptación UTC. |
| `revoked_at` | `timestamptz` | Sí | `NULL` | `NULL` mientras está vigente; marcado al reemplazar por versión nueva o al suprimir cuenta. |

**Índices:**
- `user_consents_active_uidx`: `CREATE UNIQUE INDEX ... ON user_consents(user_id, consent_type) WHERE revoked_at IS NULL;` *(garantiza a lo sumo un consentimiento vigente por tipo y usuario)*.
- `user_consents_user_idx` sobre `(user_id, accepted_at DESC)`.

---

### 3.4 `buses`
Catálogo de vehículos universitarios.

| Columna | Tipo SQL | Nulo | Por defecto | Restricciones / Descripción |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | No | `gen_random_uuid()` | `PRIMARY KEY`. |
| `code` | `varchar(32)` | No | — | `UNIQUE`, código operativo interno (ej. `BUS-01`). |
| `plate` | `varchar(20)` | No | — | `UNIQUE`, placa normalizada en mayúsculas (ej. ficticio `TST-001`). |
| `capacity` | `integer` | No | `40` | `CHECK (capacity > 0 AND capacity <= 200)`. |
| `assigned_operator_user_id` | `uuid` | Sí | `NULL` | `REFERENCES users(id) ON DELETE SET NULL`. Si no es nulo, restringe qué cuenta `BUS` puede iniciar viaje en este vehículo. |
| `is_active` | `boolean` | No | `true` | Habilitación operativa del vehículo. |
| `created_at` | `timestamptz` | No | `now()` | — |
| `updated_at` | `timestamptz` | No | `now()` | — |

**Índices:**
- `buses_code_uidx`, `buses_plate_uidx`.
- `buses_operator_idx` sobre `(assigned_operator_user_id)`.

---

### 3.5 `routes`
Trazados geográficos dirigidos de cada ruta universitaria.

| Columna | Tipo SQL | Nulo | Por defecto | Restricciones / Descripción |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | No | `gen_random_uuid()` | `PRIMARY KEY`. |
| `code` | `varchar(32)` | No | — | `UNIQUE`, ej. `R-01`. |
| `name` | `varchar(120)` | No | — | Nombre legible de la ruta. |
| `description` | `text` | Sí | `NULL` | Descripción opcional del recorrido. |
| `color_hex` | `varchar(7)` | No | `'#0F766E'` | `CHECK (color_hex ~ '^#[0-9A-Fa-f]{6}$')`. |
| `path_geom` | `geometry(LineString, 4326)` | No | — | Polilínea dirigida del recorrido en SRID `4326`; `CHECK (ST_IsValid(path_geom) AND ST_NPoints(path_geom) >= 2)`. |
| `length_meters` | `double precision` | No | — | Longitud geodésica precalculada mediante `ST_Length(path_geom::geography)`. |
| `is_active` | `boolean` | No | `true` | Visibilidad operativa de la ruta. |
| `created_at` | `timestamptz` | No | `now()` | — |
| `updated_at` | `timestamptz` | No | `now()` | — |

**Índices:**
- `routes_code_uidx`.
- `routes_path_gist_idx` (`USING GIST (path_geom)`).
- `routes_active_idx` sobre `(is_active)`.

---

### 3.6 `stops`
Catálogo maestro de paradas físicas.

| Columna | Tipo SQL | Nulo | Por defecto | Restricciones / Descripción |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | No | `gen_random_uuid()` | `PRIMARY KEY`. |
| `code` | `varchar(32)` | No | — | `UNIQUE`, ej. `P-001`. |
| `name` | `varchar(120)` | No | — | Nombre oficial de la parada. |
| `address_hint` | `varchar(180)` | Sí | `NULL` | Referencia textual de ubicación. |
| `location_geom` | `geometry(Point, 4326)` | No | — | Coordenada puntual WGS84 (`SRID 4326`). |
| `is_active` | `boolean` | No | `true` | — |
| `created_at` | `timestamptz` | No | `now()` | — |
| `updated_at` | `timestamptz` | No | `now()` | — |

**Índices:**
- `stops_code_uidx`.
- `stops_location_gist_idx` (`USING GIST (location_geom)`).
- `stops_active_idx` sobre `(is_active)`.

---

### 3.7 `route_stops`
Tabla intermedia que asigna paradas ordenadas a una ruta y precalcula su posición sobre la `LineString`.

| Columna | Tipo SQL | Nulo | Por defecto | Restricciones / Descripción |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | No | `gen_random_uuid()` | `PRIMARY KEY`. |
| `route_id` | `uuid` | No | — | `REFERENCES routes(id) ON DELETE CASCADE`. |
| `stop_id` | `uuid` | No | — | `REFERENCES stops(id) ON DELETE RESTRICT`. |
| `sequence` | `integer` | No | — | Orden 1..N en el sentido de la ruta (`CHECK (sequence >= 1)`). |
| `line_fraction` | `double precision` | No | — | Fracción `[0.0, 1.0]` calculada con `ST_LineLocatePoint(route.path_geom, stop.location_geom)`. |
| `distance_from_start_m` | `double precision` | No | — | `line_fraction * route.length_meters`. |
| `estimated_offset_sec` | `integer` | No | `0` | Tiempo referencial desde el inicio de ruta en segundos (`CHECK (estimated_offset_sec >= 0)`), usado como respaldo de ETA cuando no hay velocidad reciente. |
| `created_at` | `timestamptz` | No | `now()` | — |

**Restricciones e índices:**
- `route_stops_route_seq_uidx` (`UNIQUE` sobre `(route_id, sequence)`).
- `route_stops_route_stop_seq_idx` sobre `(route_id, stop_id, sequence)` *(permite una parada repetida en rutas ida/vuelta con distinta secuencia, evitando duplicados en la misma posición)*.
- `route_stops_stop_idx` sobre `(stop_id)`.

---

### 3.8 `trips`
Representa cada recorrido operado por un bus y mantiene el último estado proyectado para consultas `O(1)` en `/buses/live` y `/stops/:stopId/eta`.

| Columna | Tipo SQL | Nulo | Por defecto | Restricciones / Descripción |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | No | `gen_random_uuid()` | `PRIMARY KEY`. |
| `bus_id` | `uuid` | No | — | `REFERENCES buses(id) ON DELETE RESTRICT`. |
| `route_id` | `uuid` | No | — | `REFERENCES routes(id) ON DELETE RESTRICT`. |
| `operator_user_id` | `uuid` | Sí | `NULL` | `REFERENCES users(id) ON DELETE SET NULL` (permite preservar trazabilidad operativa tras anonimizar cuenta si se suprime el usuario). |
| `status` | `varchar(16)` | No | `'EN_CURSO'` | `CHECK (status IN ('EN_CURSO', 'FINALIZADO', 'CANCELADO'))`. |
| `started_at` | `timestamptz` | No | `now()` | Inicio del viaje. |
| `ended_at` | `timestamptz` | Sí | `NULL` | Cierre del viaje (`NULL` mientras `EN_CURSO`). |
| `last_position_geom` | `geometry(Point, 4326)` | Sí | `NULL` | Última posición cruda válida recibida. |
| `last_snapped_geom` | `geometry(Point, 4326)` | Sí | `NULL` | Última posición proyectada sobre `routes.path_geom`. |
| `last_route_fraction` | `double precision` | Sí | `NULL` | Fracción `[0.0, 1.0]` sobre `routes.path_geom`. |
| `last_speed_mps` | `double precision` | Sí | `NULL` | Velocidad reportada o estimada (m/s). |
| `last_heading_deg` | `double precision` | Sí | `NULL` | Rumbo `[0, 360)`. |
| `last_position_at` | `timestamptz` | Sí | `NULL` | Marca `recorded_at` del último punto aceptado. |
| `created_at` | `timestamptz` | No | `now()` | — |
| `updated_at` | `timestamptz` | No | `now()` | — |

**Restricciones e índices críticos:**
- `trips_active_bus_uidx`: `CREATE UNIQUE INDEX ... ON trips(bus_id) WHERE status = 'EN_CURSO';` *(un bus solo puede tener un viaje activo simultáneo)*.
- `trips_active_operator_uidx`: `CREATE UNIQUE INDEX ... ON trips(operator_user_id) WHERE status = 'EN_CURSO' AND operator_user_id IS NOT NULL;` *(un operador `BUS` solo puede conducir un viaje activo)*.
- `trips_route_status_idx` sobre `(route_id, status)`.
- `trips_started_at_idx` sobre `(started_at DESC)`.

---

### 3.9 `bus_positions`
Serie temporal de telemetría de viajes con retención limitada.

| Columna | Tipo SQL | Nulo | Por defecto | Restricciones / Descripción |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | No | `gen_random_uuid()` | `PRIMARY KEY`. |
| `trip_id` | `uuid` | No | — | `REFERENCES trips(id) ON DELETE CASCADE`. |
| `bus_id` | `uuid` | No | — | `REFERENCES buses(id) ON DELETE RESTRICT`. |
| `route_id` | `uuid` | No | — | `REFERENCES routes(id) ON DELETE RESTRICT`. |
| `client_point_id` | `uuid` | Sí | `NULL` | UUID de idempotencia enviado por cliente/simulador. |
| `location_geom` | `geometry(Point, 4326)` | No | — | Coordenada GPS recibida. |
| `snapped_geom` | `geometry(Point, 4326)` | No | — | Punto proyectado en `routes.path_geom`. |
| `route_fraction` | `double precision` | No | — | Progreso `[0.0, 1.0]` en el sentido de la ruta. |
| `speed_mps` | `double precision` | Sí | `NULL` | `CHECK (speed_mps IS NULL OR (speed_mps >= 0 AND speed_mps <= 40))`. |
| `heading_deg` | `double precision` | Sí | `NULL` | `CHECK (heading_deg IS NULL OR (heading_deg >= 0 AND heading_deg <= 360))`. |
| `accuracy_meters` | `double precision` | Sí | `NULL` | `CHECK (accuracy_meters IS NULL OR accuracy_meters >= 0)`. |
| `source` | `varchar(16)` | No | `'PHONE'` | `CHECK (source IN ('PHONE', 'GPS_DEVICE'))`. |
| `recorded_at` | `timestamptz` | No | — | Instante de captura en el dispositivo/simulador. |
| `received_at` | `timestamptz` | No | `now()` | Instante de ingestión en servidor. |

**Índices:**
- `bus_positions_trip_recorded_uidx` (`UNIQUE` sobre `(trip_id, recorded_at)` para evitar duplicados temporales en un viaje).
- `bus_positions_trip_client_point_uidx` (`UNIQUE` parcial sobre `(trip_id, client_point_id) WHERE client_point_id IS NOT NULL`).
- `bus_positions_location_gist_idx` (`USING GIST (location_geom)`).
- `bus_positions_received_at_idx` sobre `(received_at)` (usado por la purga por retención).

---

### 3.10 `qr_signing_keys`
Claves asimétricas **Ed25519** usadas para firmar y verificar los códigos QR dinámicos `ab1`.

| Columna | Tipo SQL | Nulo | Por defecto | Restricciones / Descripción |
| --- | --- | --- | --- | --- |
| `kid` | `varchar(32)` | No | — | `PRIMARY KEY`, ej. `k-202611-01`. |
| `algorithm` | `varchar(16)` | No | `'Ed25519'` | `CHECK (algorithm = 'Ed25519')`. |
| `public_key_pem` | `text` | No | — | Clave pública SPKI en PEM. |
| `public_key_raw_b64url` | `varchar(64)` | No | — | Clave pública cruda de 32 bytes codificada en Base64URL sin `=`. |
| `private_key_encrypted` | `text` | Sí | `NULL` | Clave privada PKCS#8 cifrada con AES-256-GCM (`QR_KEY_ENCRYPTION_SECRET`), nunca expuesta por API. **Se borra a `NULL` inmediatamente cuando la clave sale de `ACTIVE`.** |
| `status` | `varchar(16)` | No | `'ACTIVE'` | `CHECK (status IN ('ACTIVE', 'VERIFY_ONLY', 'REVOKED'))`. |
| `activated_at` | `timestamptz` | No | `now()` | — |
| `verify_until` | `timestamptz` | Sí | `NULL` | Límite para aceptar verificaciones offline de claves rotadas (`VERIFY_ONLY`). |
| `revoked_at` | `timestamptz` | Sí | `NULL` | Fecha de revocación definitiva. |
| `created_at` | `timestamptz` | No | `now()` | — |

**Restricciones e índice crítico:**
- `qr_signing_keys_single_active_uidx`: `CREATE UNIQUE INDEX ... ON qr_signing_keys((1)) WHERE status = 'ACTIVE';` *(garantiza exactamente una sola clave activa firmante en todo momento)*.
- `qr_signing_keys_private_only_active_chk`: `CHECK ((status = 'ACTIVE' AND private_key_encrypted IS NOT NULL) OR (status IN ('VERIFY_ONLY', 'REVOKED') AND private_key_encrypted IS NULL))`.

---

### 3.11 `boardings`
Registro de abordajes validados y sincronizados desde el perfil `BUS`. **No almacena coordenadas del estudiante.**

| Columna | Tipo SQL | Nulo | Por defecto | Restricciones / Descripción |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | No | `gen_random_uuid()` | `PRIMARY KEY`. |
| `client_event_id` | `uuid` | No | — | `UNIQUE`, garantiza idempotencia al reintentar lotes desde la app `BUS`. |
| `trip_id` | `uuid` | No | — | `REFERENCES trips(id) ON DELETE RESTRICT`. |
| `bus_id` | `uuid` | No | — | `REFERENCES buses(id) ON DELETE RESTRICT`. |
| `route_id` | `uuid` | No | — | `REFERENCES routes(id) ON DELETE RESTRICT`. |
| `passenger_user_id` | `uuid` | Sí | `NULL` | `REFERENCES users(id) ON DELETE SET NULL` (se pone a `NULL` al suprimir cuenta o vencer retención). |
| `operator_user_id` | `uuid` | Sí | `NULL` | `REFERENCES users(id) ON DELETE SET NULL` (se pone a `NULL` al suprimir cuenta o vencer retención). |
| `stop_id` | `uuid` | Sí | `NULL` | `REFERENCES stops(id) ON DELETE SET NULL`, parada aproximada reportada por el bus. |
| `qr_jti` | `uuid` | No | — | `UNIQUE`, barrera global anti-repetición de tokens QR. |
| `qr_kid` | `varchar(32)` | No | — | `REFERENCES qr_signing_keys(kid) ON DELETE RESTRICT`. |
| `was_offline` | `boolean` | No | `false` | Indica si la verificación inicial ocurrió sin conexión en el bus. |
| `scanned_at` | `timestamptz` | No | — | Instante en que se escaneó el QR en el bus (ajustado a UTC). |
| `synced_at` | `timestamptz` | No | `now()` | Instante en que el servidor validó y persistió el evento. |
| `created_at` | `timestamptz` | No | `now()` | — |

**Índices (incluye unicidad `#15a`):**
- `boardings_client_event_uidx` (`UNIQUE` sobre `client_event_id`).
- `boardings_qr_jti_uidx` (`UNIQUE` sobre `qr_jti`).
- `boardings_trip_passenger_uidx`: `CREATE UNIQUE INDEX ... ON boardings(trip_id, passenger_user_id) WHERE passenger_user_id IS NOT NULL;` *(garantiza **un solo abordaje por estudiante y viaje** conforme a `#15a`, devolviendo `REJECTED_DUPLICATE_IN_TRIP` ante un segundo intento)*.
- `boardings_passenger_scanned_idx` sobre `(passenger_user_id, scanned_at DESC)`.
- `boardings_trip_scanned_idx` sobre `(trip_id, scanned_at DESC)`.
- `boardings_scanned_at_idx` sobre `(scanned_at)` (para purga/anonimización por retención).

---

### 3.12 `privacy_requests`
Trazabilidad de solicitudes de exportación y supresión de datos personales.

| Columna | Tipo SQL | Nulo | Por defecto | Restricciones / Descripción |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | No | `gen_random_uuid()` | `PRIMARY KEY`. |
| `user_id` | `uuid` | Sí | `NULL` | `REFERENCES users(id) ON DELETE SET NULL` (se establece en `NULL` en supresión). |
| `subject_ref_hash` | `varchar(64)` | No | — | HMAC-SHA256 del identificador del titular usando `PRIVACY_HMAC_SECRET`, para evitar guardar su correo tras eliminar la cuenta. |
| `request_type` | `varchar(16)` | No | — | `CHECK (request_type IN ('EXPORT', 'DELETE'))`. |
| `status` | `varchar(16)` | No | `'COMPLETADA'` | `CHECK (status IN ('PENDIENTE', 'COMPLETADA', 'RECHAZADA'))`. |
| `reason` | `varchar(300)` | Sí | `NULL` | Motivo opcional acotado a 300 caracteres; **se redacta automáticamente a `NULL` al marcar `status = 'COMPLETADA'`**. |
| `requested_at` | `timestamptz` | No | `now()` | — |
| `completed_at` | `timestamptz` | Sí | `NULL` | — |
| `summary` | `text` | Sí | `NULL` | Resultado técnico de la operación. |

**Índices:**
- `privacy_requests_completed_at_idx` sobre `(completed_at)` (para purga por `RETENTION_PRIVACY_REQUESTS_DAYS`).

---

### 3.13 `security_audit_logs`
Bitácora de eventos de seguridad (sin PII en texto libre, ni tokens ni coordenadas de usuarios).

| Columna | Tipo SQL | Nulo | Por defecto | Restricciones / Descripción |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | No | `gen_random_uuid()` | `PRIMARY KEY`. |
| `actor_user_id` | `uuid` | Sí | `NULL` | `REFERENCES users(id) ON DELETE SET NULL` (puesto a `NULL` en supresión completa). |
| `actor_role` | `varchar(16)` | Sí | `NULL` | Rol en el momento del evento. |
| `event_type` | `varchar(64)` | No | — | Ej.: `LOGIN_FAILED`, `REFRESH_REUSE_DETECTED`, `QR_KEY_ROTATED`, `QR_REPLAY_DETECTED`, `ADMIN_TRIPS_READ`, `ADMIN_BOARDINGS_READ`, `ADMIN_PRIVACY_READ`, `ROLE_CHANGED`, `PRIVACY_EXPORTED`, `PRIVACY_DELETED`. |
| `target_type` | `varchar(32)` | Sí | `NULL` | Ej.: `user`, `qr_key`, `boarding`, `trip`, `privacy_request`. |
| `target_id` | `varchar(64)` | Sí | `NULL` | UUID o `kid` del objeto afectado. |
| `outcome` | `varchar(16)` | No | — | `CHECK (outcome IN ('SUCCESS', 'FAILURE', 'BLOCKED'))`. |
| `ip_hash` | `varchar(64)` | Sí | `NULL` | HMAC-SHA256 truncado de la IP usando **una sal efímera que rota a diario en UTC** (descartando la sal del día anterior), evitando correlación entre días distintos. |
| `metadata_json` | `jsonb` | No | `'{}'::jsonb` | Metadatos técnicos mínimos (nunca JWT, contraseñas, QR ni coordenadas). |
| `created_at` | `timestamptz` | No | `now()` | — |

**Índices:**
- `security_audit_logs_created_idx` sobre `(created_at DESC)`.
- `security_audit_logs_event_idx` sobre `(event_type, created_at DESC)`.

---

## 4. Consultas PostGIS normativas

1. **Proyección de una posición recibida sobre la `LineString` de la ruta y distancia de desvío:**
   ```sql
   WITH pt AS (
     SELECT ST_SetSRID(ST_MakePoint($1::double precision, $2::double precision), 4326) AS geom
   )
   SELECT
     ST_LineLocatePoint(r.path_geom, pt.geom) AS route_fraction,
     ST_Y(ST_ClosestPoint(r.path_geom, pt.geom)) AS snapped_lat,
     ST_X(ST_ClosestPoint(r.path_geom, pt.geom)) AS snapped_lng,
     ST_ClosestPoint(r.path_geom, pt.geom) AS snapped_geom,
     ST_Distance(pt.geom::geography, r.path_geom::geography) AS deviation_meters
   FROM routes r, pt
   WHERE r.id = $3;
   ```
   Si `deviation_meters > 120.0`, el backend marca `offRoute = true` en `bus.position.updated` y en `/buses/live`.

2. **Cálculo de `line_fraction` y `distance_from_start_m` al guardar `route_stops`:**
   ```sql
   SELECT
     ST_LineLocatePoint(r.path_geom, s.location_geom) AS line_fraction,
     ST_LineLocatePoint(r.path_geom, s.location_geom) * r.length_meters AS distance_from_start_m
   FROM routes r
   CROSS JOIN stops s
   WHERE r.id = $1 AND s.id = $2;
   ```

3. **Búsqueda de paradas cercanas dentro de `radiusMeters` (sin guardar ubicación del solicitante):**
   ```sql
   WITH ref AS (
     SELECT ST_SetSRID(ST_MakePoint($1::double precision, $2::double precision), 4326)::geography AS geog
   )
   SELECT
     s.id, s.code, s.name, s.address_hint,
     ST_Y(s.location_geom) AS lat,
     ST_X(s.location_geom) AS lng,
     ST_Distance(s.location_geom::geography, ref.geog) AS distance_meters
   FROM stops s, ref
   WHERE s.is_active = true
     AND ST_DWithin(s.location_geom::geography, ref.geog, $3::double precision)
   ORDER BY distance_meters ASC;
   ```

4. **Transacción de supresión completa (`POST /api/v1/me/privacy/delete`):**
   ```sql
   -- Dentro de una transacción serializada / READ COMMITTED tras validar reglas de negocio:
   UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, now()) WHERE user_id = $1;
   UPDATE user_consents SET revoked_at = COALESCE(revoked_at, now()) WHERE user_id = $1;
   UPDATE boardings SET passenger_user_id = NULL WHERE passenger_user_id = $1;
   UPDATE boardings SET operator_user_id = NULL WHERE operator_user_id = $1;
   UPDATE trips SET operator_user_id = NULL WHERE operator_user_id = $1 AND status <> 'EN_CURSO';
   UPDATE buses SET assigned_operator_user_id = NULL WHERE assigned_operator_user_id = $1;
   UPDATE privacy_requests SET user_id = NULL WHERE user_id = $1;
   UPDATE security_audit_logs SET actor_user_id = NULL WHERE actor_user_id = $1;
   UPDATE users
      SET name = 'Cuenta eliminada',
          email = 'deleted+' || id::text || '@redacted.invalid',
          password_hash = $2,
          is_active = false,
          updated_at = now()
    WHERE id = $1;
   INSERT INTO privacy_requests (user_id, subject_ref_hash, request_type, status, reason, completed_at, summary)
   VALUES (NULL, $3, 'DELETE', 'COMPLETADA', NULL, now(), 'Cuenta anonimizada y referencias desvinculadas');
   ```

---

## 5. Política de retención, purga y opciones pendientes (`#10` y `#15c`)

El backend incluye una tarea programada diaria de limpieza que borra o anonimiza por lotes según variables de entorno (por defecto con valores conservadores mínimos mientras el dueño y la asesoría legal confirman los plazos definitivos):

| Tabla | Qué se conserva y por cuánto tiempo | Variable de entorno (sugerida) | Opciones pendientes del dueño / revisión legal (`#15c`) |
| --- | --- | --- | --- |
| `users` | Mientras la cuenta exista o hasta que el titular solicite supresión (`POST /me/privacy/delete`). | — | Revisión legal sobre cuentas inactivas de egresados o periodos sin uso. |
| `refresh_tokens` | Se purgan registros expirados o revocados tras **7 días** de su vencimiento/revocación. | `RETENTION_REFRESH_TOKENS_DAYS=7` | Sin requerimiento especial: solo higiene técnica. |
| `user_consents` | Prueba de aceptación (`PRIVACY_POLICY`, `BUS_LOCATION`); se revoca en supresión. | — | Verificar con asesoría legal cuánto tiempo debe conservarse prueba disociada tras supresión. |
| `bus_positions` | Serie temporal GPS detallada del recorrido. | `RETENTION_BUS_POSITIONS_DAYS=30` | **Opción A:** 7 a 30 días en tabla cruda y luego borrado definitivo (mínimo necesario).<br>**Opción B:** 90 a 180 días para análisis de puntualidad y tiempos históricos de ruta. |
| `trips` | Metadatos del viaje (`route_id`, `bus_id`, inicio, fin) y ubicación final del viaje cerrado. | `RETENTION_TRIP_OPERATOR_DAYS=30` | Al vencer `RETENTION_TRIP_OPERATOR_DAYS` en viajes cerrados (`status <> 'EN_CURSO'`), limpiar `operator_user_id = NULL`, `last_position_geom = NULL` y `last_snapped_geom = NULL`, conservando métricas agregadas por ruta/bus. |
| `boardings` | Quién (`passenger_user_id`), en qué viaje/bus y a qué hora abordó (máx. 1 por usuario y viaje). | `RETENTION_BOARDINGS_DAYS=30` | **Opción A (minimización estricta):** conservar vínculo con `passenger_user_id` y `operator_user_id` solo 24–72 horas (cubriendo `QR_OFFLINE_MAX_SYNC_HOURS=72`) y luego poner ambos a `NULL` reteniendo solo totales por viaje.<br>**Opción B (retención operativa mensual/semestral):** conservar 30 a 180 días (periodo académico) y luego anonimizar o borrar. |
| `privacy_requests` | Evidencia de cumplimiento de exportación/supresión (`subject_ref_hash`, sin email en claro y `reason = NULL` al completar). | `RETENTION_PRIVACY_REQUESTS_DAYS=365` | Verificar plazo mínimo de conservación de prueba de cumplimiento y prescripción aplicable con asesoría legal. |
| `security_audit_logs` | Eventos de seguridad sin PII en texto libre (`ip_hash` con sal diaria rotativa). | `RETENTION_AUDIT_LOGS_DAYS=90` | **Opción A:** 30 a 90 días.<br>**Opción B:** 180 días. |
| `qr_signing_keys` | Claves públicas y metadatos históricos mientras existan abordajes no purgados que las referencien (`kid`). | — | **Ya implementado en esquema:** `private_key_encrypted` se destruye (`NULL`) inmediatamente cuando la clave sale de estado `ACTIVE`. |
