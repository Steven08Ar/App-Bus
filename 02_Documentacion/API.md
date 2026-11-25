# Contrato de API v1, WebSocket y QR · App Bus

Contrato normativo compartido entre el backend (`04_Codigo_Fuente/backend/`), el simulador (`04_Codigo_Fuente/simulador/`) y los clientes web, Android e iOS.

> **Nota sobre datos de ejemplo:** todos los UUID, correos, placas (`TST-001`) y coordenadas geográficas de este documento son **ficticios y de prueba**, ubicados de forma aproximada dentro del área metropolitana de Bucaramanga.

---

## 1. Convenciones globales

### 1.1 Base HTTP, documentación OpenAPI y formato
- **Prefijo base:** `/api/v1`
- **Documentación interactiva:** `GET /api/docs` (Swagger UI generado desde `@nestjs/swagger`) y archivo estático exportable en `02_Documentacion/openapi.yaml`.
- **Serialización:** `application/json; charset=utf-8` con propiedades estrictamente en `camelCase`.
- **Identificadores:** `uuid` v4 (`string`, formato `uuid`).
- **Fechas y horas:** `string` ISO 8601 en UTC con precisión de milisegundos (`YYYY-MM-DDTHH:mm:ss.sssZ`).
- **Coordenadas y geometrías:**
  - Puntos en el API: `{ "lat": number, "lng": number }` (WGS84, `lat` en `[-90, 90]`, `lng` en `[-180, 180]`). Para el área metropolitana de Bucaramanga se valida adicionalmente la envolvente operativa configurable (por defecto `lat` en `[6.85, 7.35]`, `lng` en `[-73.35, -72.95]`).
  - Trazados de ruta: objeto GeoJSON `LineString` estándar: `{ "type": "LineString", "coordinates": [[lng, lat], ...] }` con al menos 2 vértices distintos.
- **Validación estricta:** `ValidationPipe` global con `whitelist: true`, `forbidNonWhitelisted: true` y `transform: true` (cualquier campo no declarado en el DTO provoca HTTP `400`).

### 1.2 Autenticación HTTP (`Bearer JWT`)
Todas las rutas protegidas requieren cabecera:
```http
Authorization: Bearer <accessToken>
```
Claims exactos del JWT de acceso (firmado con secreto o par asimétrico configurado por entorno; vida por defecto `900` s):
```json
{
  "sub": "11111111-1111-4111-8111-111111111111",
  "role": "USUARIO",
  "jti": "22222222-2222-4222-8222-222222222222",
  "iat": 1795651200,
  "exp": 1795652100
}
```
El token de acceso **no** incluye correo electrónico, nombre ni información personal identificable adicional.

### 1.3 Paginación estándar
Parámetros de consulta:
- `page`: entero `>= 1`, por defecto `1`.
- `limit`: entero entre `1` y `100`, por defecto `20`.

Estructura de respuesta:
```json
{
  "items": [],
  "total": 42,
  "page": 1,
  "limit": 20
}
```

### 1.4 Formato de errores y catálogo de códigos HTTP
Toda respuesta de error (`4xx` / `5xx`) respeta exactamente este esquema:
```json
{
  "statusCode": 400,
  "error": "Bad Request",
  "message": ["email must be an email"]
}
```
`message` puede ser `string` o `string[]`.

| Código | Significado estándar en el API |
| --- | --- |
| `200` | Operación exitosa con cuerpo de respuesta. |
| `201` | Recurso o token emitido exitosamente. |
| `400` | Error de validación de esquema, tipos, rangos o campos no permitidos. |
| `401` | Token ausente, mal formado, expirado o credenciales inválidas. |
| `403` | Usuario autenticado sin permiso de rol, usuario inactivo (`isActive=false`) o recurso ajeno (p. ej. viaje de otro operador). |
| `404` | Recurso inexistente. |
| `409` | Conflicto de negocio o unicidad (email duplicado, bus/operador ya tiene viaje `EN_CURSO`, desactivar último `ADMIN`). |
| `422` | Payload sintácticamente válido pero semánticamente inválido (velocidad GPS físicamente imposible, trazado GeoJSON degenerado). |
| `429` | Límite de peticiones excedido (rate limit). |
| `503` | Dependencia crítica no disponible o funcionalidad deshabilitada por bandera de configuración (p. ej. módulo QR si `#2` excluye QR en v1). |

---

## 2. Matriz rápida de endpoints y roles

| Grupo | Método y ruta | Roles permitidos |
| --- | --- | --- |
| Salud | `GET /api/v1/health` | Público |
| Auth | `POST /api/v1/auth/register` | Público (siempre crea `USUARIO`) |
| Auth | `POST /api/v1/auth/login` | Público |
| Auth | `POST /api/v1/auth/refresh` | Público (con `refreshToken`) |
| Auth | `POST /api/v1/auth/logout` | `USUARIO`, `BUS`, `ADMIN` |
| Perfil | `GET /api/v1/me` | `USUARIO`, `BUS`, `ADMIN` |
| Perfil | `PATCH /api/v1/me` | `USUARIO`, `BUS`, `ADMIN` |
| Privacidad | `GET /api/v1/me/privacy/export` | `USUARIO`, `BUS`, `ADMIN` |
| Privacidad | `POST /api/v1/me/privacy/delete` | `USUARIO`, `BUS`, `ADMIN` |
| Consulta rutas | `GET /api/v1/routes`, `GET /api/v1/routes/:routeId`, `GET /api/v1/routes/:routeId/stops` | `USUARIO`, `BUS`, `ADMIN` |
| Consulta paradas | `GET /api/v1/stops` | `USUARIO`, `BUS`, `ADMIN` |
| En vivo y ETA | `GET /api/v1/buses/live`, `GET /api/v1/stops/:stopId/eta` | `USUARIO`, `ADMIN` *(supuesto `#6`: sesión iniciada)* |
| QR emisión | `POST /api/v1/qr/token` | `USUARIO` |
| Viajes Bus | `GET /api/v1/trips/active` | `BUS`, `ADMIN` |
| Viajes Bus | `POST /api/v1/trips/start`, `POST /api/v1/trips/:tripId/end` | `BUS` *(cierre también permitido a `ADMIN`)* |
| Telemetría Bus | `POST /api/v1/trips/:tripId/positions`, `POST /api/v1/trips/:tripId/positions/batch` | `BUS` |
| QR verificación | `GET /api/v1/qr/public-keys` | `BUS`, `ADMIN` |
| Abordajes Bus | `POST /api/v1/boardings/batch` | `BUS` |
| Admin usuarios | `GET/POST /api/v1/admin/users`, `GET/PATCH /api/v1/admin/users/:userId` | `ADMIN` |
| Admin flota | `GET/POST /api/v1/admin/buses`, `GET/PATCH/DELETE /api/v1/admin/buses/:busId` | `ADMIN` |
| Admin rutas | `GET/POST /api/v1/admin/routes`, `PATCH /api/v1/admin/routes/:routeId`, `PUT /api/v1/admin/routes/:routeId/stops` | `ADMIN` |
| Admin paradas | `GET/POST /api/v1/admin/stops`, `PATCH /api/v1/admin/stops/:stopId` | `ADMIN` |
| Admin QR/datos | `GET /api/v1/admin/qr/keys`, `POST /api/v1/admin/qr/keys/rotate` | `ADMIN` |
| Admin auditoría | `GET /api/v1/admin/trips`, `GET /api/v1/admin/boardings`, `GET /api/v1/admin/privacy-requests` | `ADMIN` |

---

## 3. Endpoints públicos, autenticación y perfil propio (`USUARIO | BUS | ADMIN`)

### 3.1 `GET /api/v1/health`
- **Rol:** Público.
- **Respuesta `200 OK`:**
  ```json
  {
    "status": "ok",
    "timestamp": "2026-11-25T23:00:00.000Z",
    "database": "up",
    "postgis": "up"
  }
  ```
- **Errores:** `503 Service Unavailable` si la conexión a PostgreSQL o la consulta `SELECT PostGIS_Version()` falla.

### 3.2 `POST /api/v1/auth/register`
- **Rol:** Público (crea exclusivamente cuentas con rol `USUARIO`).
- **Cuerpo (`application/json`):**
  - `name`: `string`, 2 a 120 caracteres (espacios recortados).
  - `email`: `string`, correo válido, máx. 254 caracteres (normalizado a minúsculas).
  - `password`: `string`, 8 a 128 caracteres.
  ```json
  {
    "name": "Laura Ejemplo",
    "email": "laura.ejemplo@universidad.edu.co",
    "password": "ClaveSeguraEjemplo2026!"
  }
  ```
- **Respuesta `201 Created`:**
  ```json
  {
    "accessToken": "<jwt>",
    "refreshToken": "<opaque-token>",
    "expiresIn": 900,
    "user": {
      "id": "11111111-1111-4111-8111-111111111111",
      "name": "Laura Ejemplo",
      "email": "laura.ejemplo@universidad.edu.co",
      "role": "USUARIO",
      "isActive": true,
      "createdAt": "2026-11-25T23:00:00.000Z",
      "updatedAt": "2026-11-25T23:00:00.000Z"
    }
  }
  ```
- **Errores:** `400` validación, `409` correo ya registrado, `429` demasiados registros desde la misma IP.

### 3.3 `POST /api/v1/auth/login`
- **Rol:** Público.
- **Cuerpo:** `{ "email": string, "password": string }`.
- **Respuesta `200 OK`:** idéntica a `register` (`accessToken`, `refreshToken`, `expiresIn`, `user`).
- **Errores:** `400` validación, `401` credenciales inválidas (mensaje uniforme para correo inexistente o contraseña errónea), `403` usuario desactivado (`isActive = false`), `429` bloqueo temporal por intentos fallidos.

### 3.4 `POST /api/v1/auth/refresh`
- **Rol:** Público (autenticado mediante `refreshToken`).
- **Cuerpo:** `{ "refreshToken": string }`.
- **Respuesta `200 OK`:**
  ```json
  {
    "accessToken": "<nuevo-jwt>",
    "refreshToken": "<nuevo-opaque-token>",
    "expiresIn": 900
  }
  ```
- **Comportamiento de rotación:** revoca el token presentado, emite uno nuevo y enlaza `replaced_by_token_id`. Si el token ya estaba revocado, se considera reutilización sospechosa y se revocan **todas** las sesiones activas de ese usuario.
- **Errores:** `400` falta `refreshToken`, `401` token inválido, expirado o reutilizado, `403` usuario inactivo.

### 3.5 `POST /api/v1/auth/logout`
- **Rol:** `USUARIO | BUS | ADMIN`.
- **Cuerpo:**
  ```json
  {
    "refreshToken": "<opaque-token-opcional>",
    "allSessions": false
  }
  ```
  Si `allSessions` es `true`, revoca todas las sesiones del usuario autenticado; de lo contrario, revoca el `refreshToken` enviado (verificando pertenencia al `sub`).
- **Respuesta `200 OK`:** `{ "revoked": true }`.
- **Errores:** `400`, `401`.

### 3.6 `GET /api/v1/me`
- **Rol:** `USUARIO | BUS | ADMIN`.
- **Respuesta `200 OK`:**
  ```json
  {
    "id": "11111111-1111-4111-8111-111111111111",
    "name": "Laura Ejemplo",
    "email": "laura.ejemplo@universidad.edu.co",
    "role": "USUARIO",
    "isActive": true,
    "createdAt": "2026-11-25T23:00:00.000Z",
    "updatedAt": "2026-11-25T23:00:00.000Z"
  }
  ```
- **Errores:** `401`, `403` cuenta desactivada.

### 3.7 `PATCH /api/v1/me`
- **Rol:** `USUARIO | BUS | ADMIN`.
- **Cuerpo:**
  ```json
  {
    "name": "Laura M. Ejemplo",
    "currentPassword": "ClaveSeguraEjemplo2026!",
    "newPassword": "NuevaClaveEjemplo2026!"
  }
  ```
  `name` y el par `(currentPassword, newPassword)` son opcionales, pero si se envía `newPassword` es obligatorio enviar `currentPassword`. Al cambiar la contraseña se revocan todos los `refresh_tokens` vigentes excepto el flujo que el cliente vuelva a iniciar. Prohibido enviar `role`, `email` o `isActive` (`400`).
- **Respuesta `200 OK`:** objeto `user` actualizado.
- **Errores:** `400` validación o falta `currentPassword`, `401` token inválido o `currentPassword` incorrecta, `403`.

### 3.8 `GET /api/v1/me/privacy/export`
- **Rol:** `USUARIO | BUS | ADMIN`.
- **Descripción:** devuelve un paquete JSON portable con los datos personales del titular autenticado vigentes dentro del plazo de retención (sin exponer `password_hash` ni `token_hash`).
- **Respuesta `200 OK`:**
  ```json
  {
    "exportedAt": "2026-11-25T23:10:00.000Z",
    "account": {
      "id": "11111111-1111-4111-8111-111111111111",
      "name": "Laura Ejemplo",
      "email": "laura.ejemplo@universidad.edu.co",
      "role": "USUARIO",
      "isActive": true,
      "createdAt": "2026-11-25T23:00:00.000Z"
    },
    "activeSessionsCount": 1,
    "boardings": [
      {
        "boardingId": "33333333-3333-4333-8333-333333333333",
        "routeCode": "R-01",
        "routeName": "Ruta Ejemplo Floridablanca",
        "busCode": "BUS-01",
        "scannedAt": "2026-11-25T13:15:00.000Z"
      }
    ],
    "operatedTrips": [],
    "privacyRequests": []
  }
  ```
  *(Nota: para perfil `USUARIO`, `boardings` contiene sus abordajes y `operatedTrips` está vacío; para perfil `BUS`, `operatedTrips` lista sus viajes operados.)*
- **Errores:** `401`, `403`, `429`.

### 3.9 `POST /api/v1/me/privacy/delete`
- **Rol:** `USUARIO | BUS | ADMIN`.
- **Cuerpo:**
  ```json
  {
    "currentPassword": "ClaveSeguraEjemplo2026!",
    "reason": "Solicitud de supresión de datos personales"
  }
  ```
- **Reglas de negocio y privacidad:**
  1. Verifica `currentPassword` con Argon2.
  2. Impide borrar la cuenta si es el **último `ADMIN` activo** (`409`) o si es un operador `BUS` con un viaje actualmente `EN_CURSO` (`409`).
  3. En una transacción atómica: revoca todos los `refresh_tokens`, anonimiza los registros identificables en `users` (`name = "Cuenta eliminada"`, `email = "deleted+<uuid>@redacted.invalid"`, `is_active = false`, `password_hash` reemplazado por valor aleatorio no utilizable), desvincula o anonimiza referencias en `boardings` / `trips` conforme a la política de retención vigente y crea el registro en `privacy_requests` con `status = "COMPLETADA"` y `subject_ref_hash` (HMAC-SHA256 del correo previo).
- **Respuesta `200 OK`:**
  ```json
  {
    "requestId": "44444444-4444-4444-8444-444444444444",
    "status": "COMPLETADA",
    "completedAt": "2026-11-25T23:12:00.000Z"
  }
  ```
- **Errores:** `400`, `401` contraseña incorrecta, `409` viaje en curso o último administrador activo.

---

## 4. Endpoints del perfil `USUARIO` (y consultas compartidas)

> **Supuesto pendiente de confirmación (`#6`):** todos los endpoints de lectura de ubicación en vivo (`/buses/live`, `/stops/:stopId/eta` y canal `/ws`) requieren autenticación (`USUARIO` o `ADMIN`). Si el dueño decide permitir acceso público sin cuenta (Opción C de `#6`), se retirará `JwtAuthGuard` solo en las lecturas de rutas, paradas, vivo y ETA manteniendo el mismo esquema de respuesta.

### 4.1 `GET /api/v1/routes`
- **Rol:** `USUARIO | BUS | ADMIN`.
- **Query:** `page` (default `1`), `limit` (default `20`), `includeInactive` (`boolean`, solo respetado si el rol es `ADMIN`; para `USUARIO`/`BUS` siempre `false`).
- **Respuesta `200 OK`:**
  ```json
  {
    "items": [
      {
        "id": "55555555-5555-4555-8555-555555555555",
        "code": "R-01",
        "name": "Ruta Ficticia Campus - Cañaveral",
        "description": "Recorrido de prueba entre campus universitario y sector sur",
        "colorHex": "#0F766E",
        "lengthMeters": 8450.5,
        "stopsCount": 8,
        "isActive": true
      }
    ],
    "total": 1,
    "page": 1,
    "limit": 20
  }
  ```
- **Errores:** `400`, `401`.

### 4.2 `GET /api/v1/routes/:routeId`
- **Rol:** `USUARIO | BUS | ADMIN`.
- **Respuesta `200 OK`:**
  ```json
  {
    "id": "55555555-5555-4555-8555-555555555555",
    "code": "R-01",
    "name": "Ruta Ficticia Campus - Cañaveral",
    "description": "Recorrido de prueba entre campus universitario y sector sur",
    "colorHex": "#0F766E",
    "lengthMeters": 8450.5,
    "isActive": true,
    "geometry": {
      "type": "LineString",
      "coordinates": [
        [-73.1195, 7.1398],
        [-73.1162, 7.1180],
        [-73.1060, 7.0715]
      ]
    },
    "stops": [
      {
        "stopId": "66666666-6666-4666-8666-666666666666",
        "sequence": 1,
        "code": "P-001",
        "name": "Parada Ficticia Portería Norte",
        "addressHint": "Sector de prueba norte",
        "location": { "lat": 7.1398, "lng": -73.1195 },
        "lineFraction": 0.0,
        "distanceFromStartMeters": 0,
        "estimatedOffsetSeconds": 0
      }
    ]
  }
  ```
- **Errores:** `400` UUID inválido, `401`, `404` ruta inexistente o inactiva para no-ADMIN.

### 4.3 `GET /api/v1/routes/:routeId/stops`
- **Rol:** `USUARIO | BUS | ADMIN`.
- **Respuesta `200 OK`:** `{ "routeId": "uuid", "items": [ ...misma estructura ordenada por sequence ASC... ] }`.
- **Errores:** `400`, `401`, `404`.

### 4.4 `GET /api/v1/stops`
- **Rol:** `USUARIO | BUS | ADMIN`.
- **Query:** `page`, `limit`, `q` (búsqueda por nombre/código, máx. 60 caracteres), `lat`, `lng`, `radiusMeters` (entre `50` y `5000`, por defecto `800`). Si se envía `lat` debe enviarse `lng` (y viceversa).
- **Regla de privacidad:** cuando el usuario envía `lat`/`lng` para buscar paradas cercanas, el backend utiliza las coordenadas exclusivamente en la consulta SQL transitoria (`ST_DWithin`) y **nunca** las persiste ni las escribe en registros técnicos (logs).
- **Respuesta `200 OK`:**
  ```json
  {
    "items": [
      {
        "id": "66666666-6666-4666-8666-666666666666",
        "code": "P-001",
        "name": "Parada Ficticia Portería Norte",
        "addressHint": "Sector de prueba norte",
        "location": { "lat": 7.1398, "lng": -73.1195 },
        "distanceMeters": 145.2,
        "isActive": true
      }
    ],
    "total": 1,
    "page": 1,
    "limit": 20
  }
  ```
  *(El campo `distanceMeters` es `null` cuando no se envían `lat`/`lng`.)*
- **Errores:** `400`, `401`.

### 4.5 `GET /api/v1/buses/live`
- **Rol:** `USUARIO | ADMIN` *(y `BUS` si necesita validar su posición publicada)*.
- **Query:** `routeId` (UUID opcional para filtrar una ruta específica).
- **Respuesta `200 OK`:**
  ```json
  {
    "serverTime": "2026-11-25T23:05:00.000Z",
    "items": [
      {
        "tripId": "77777777-7777-4777-8777-777777777777",
        "busId": "88888888-8888-4888-8888-888888888888",
        "busCode": "BUS-01",
        "plate": "TST-001",
        "routeId": "55555555-5555-4555-8555-555555555555",
        "routeCode": "R-01",
        "routeName": "Ruta Ficticia Campus - Cañaveral",
        "position": { "lat": 7.1180, "lng": -73.1162 },
        "snappedPosition": { "lat": 7.1181, "lng": -73.1161 },
        "routeProgress": 0.382,
        "speedMps": 8.4,
        "headingDeg": 182.0,
        "offRoute": false,
        "stale": false,
        "lastPositionAt": "2026-11-25T23:04:57.000Z"
      }
    ]
  }
  ```
  **Privacidad:** jamás expone `operatorUserId`, nombre ni correo del conductor. `stale` pasa a `true` si `serverTime - lastPositionAt > TELEMETRY_STALE_SECONDS` (por defecto `120` s).
- **Errores:** `400` `routeId` inválido, `401`, `403`.

### 4.6 `GET /api/v1/stops/:stopId/eta`
- **Rol:** `USUARIO | ADMIN`.
- **Query:** `routeId` (UUID opcional).
- **Respuesta `200 OK`:**
  ```json
  {
    "serverTime": "2026-11-25T23:05:00.000Z",
    "stop": {
      "id": "66666666-6666-4666-8666-666666666666",
      "code": "P-004",
      "name": "Parada Ficticia Provenza",
      "location": { "lat": 7.0951, "lng": -73.1092 }
    },
    "arrivals": [
      {
        "tripId": "77777777-7777-4777-8777-777777777777",
        "busId": "88888888-8888-4888-8888-888888888888",
        "busCode": "BUS-01",
        "routeId": "55555555-5555-4555-8555-555555555555",
        "routeCode": "R-01",
        "routeName": "Ruta Ficticia Campus - Cañaveral",
        "distanceMeters": 1420.0,
        "etaSeconds": 185,
        "estimatedArrivalAt": "2026-11-25T23:08:05.000Z",
        "calculationMethod": "POSTGIS_EMA",
        "lastPositionAt": "2026-11-25T23:04:57.000Z"
      }
    ]
  }
  ```
  Valores posibles de `calculationMethod`: `"POSTGIS_EMA"`, `"SCHEDULE_FALLBACK"`, `"DEGRADED_OFF_ROUTE"`, `"ROUTING_ENGINE"` (si se habilita Opción B en `#ETA`).
- **Errores:** `400`, `401`, `404` parada inexistente o inactiva.

### 4.7 `POST /api/v1/qr/token`
- **Rol:** `USUARIO` (solo cuentas activas con rol `USUARIO`).
- **Bandera de alcance (`#2`):** si `FEATURE_QR_BOARDING_ENABLED=false`, responde `503`.
- **Cuerpo:** vacío (`{}`).
- **Respuesta `201 Created`:**
  ```json
  {
    "qrToken": "ab1.eyJ2IjoxLCJraWQiOiJrLTIwMjYxMS0wMSIsInN1YiI6IjExMTExMTExLTExMTEtNDExMS04MTExLTExMTExMTExMTExMSIsImp0aSI6Ijk5OTk5OTk5LTk5OTktNDk5OS04OTk5LTk5OTk5OTk5OTk5OSIsImlhdCI6MTc5NTY1MTIwMCwiZXhwIjoxNzk1NjUxMjYwfQ.<sigB64Url>",
    "jti": "99999999-9999-4999-8999-999999999999",
    "kid": "k-202611-01",
    "issuedAt": "2026-11-25T23:00:00.000Z",
    "expiresAt": "2026-11-25T23:01:00.000Z",
    "ttlSeconds": 60
  }
  ```
- **Errores:** `401`, `403` si el rol no es `USUARIO` o está inactivo, `429` límite de emisión (p. ej. máx. 6 tokens/minuto por usuario), `503` módulo QR deshabilitado o sin clave `ACTIVE`.

---

## 5. Endpoints del perfil `BUS` (Viajes, Telemetría y Abordajes)

### 5.1 `GET /api/v1/trips/active`
- **Rol:** `BUS | ADMIN`.
- **Descripción:** para `BUS`, devuelve el viaje `EN_CURSO` del operador autenticado (o `activeTrip: null`), junto con los buses y rutas activos disponibles para iniciar viaje. Para `ADMIN`, lista todos los viajes `EN_CURSO`.
- **Respuesta `200 OK` (para `BUS`):**
  ```json
  {
    "activeTrip": {
      "id": "77777777-7777-4777-8777-777777777777",
      "busId": "88888888-8888-4888-8888-888888888888",
      "busCode": "BUS-01",
      "plate": "TST-001",
      "routeId": "55555555-5555-4555-8555-555555555555",
      "routeCode": "R-01",
      "status": "EN_CURSO",
      "startedAt": "2026-11-25T22:45:00.000Z"
    }
  }
  ```

### 5.2 `POST /api/v1/trips/start`
- **Rol:** `BUS`.
- **Cuerpo:**
  ```json
  {
    "busId": "88888888-8888-4888-8888-888888888888",
    "routeId": "55555555-5555-4555-8555-555555555555"
  }
  ```
- **Reglas:** el bus y la ruta deben existir y estar `isActive = true`. Si `buses.assigned_operator_user_id` no es `null` y difiere del `sub` autenticado, rechaza con `403`. Ni el bus ni el operador pueden tener otro viaje `EN_CURSO`.
- **Respuesta `201 Created`:** objeto `trip` completo con `status: "EN_CURSO"`. Emite evento `trip.started` en la sala WS de `routeId`.
- **Errores:** `400`, `401`, `403` bus asignado a otro operador o rol inválido, `404` bus o ruta no encontrada/inactiva, `409` viaje en curso existente.

### 5.3 `POST /api/v1/trips/:tripId/end`
- **Rol:** `BUS | ADMIN`.
- **Cuerpo:**
  ```json
  {
    "status": "FINALIZADO"
  }
  ```
  `status` opcional; valores permitidos: `"FINALIZADO"` (default) o `"CANCELADO"`.
- **Reglas:** un usuario `BUS` solo puede finalizar un viaje cuyo `operator_user_id` sea el suyo (`403` si es de otro). `ADMIN` puede cerrar cualquier viaje abierto.
- **Respuesta `200 OK`:** objeto `trip` con `status`, `endedAt`. Emite evento `trip.ended` en la sala WS de `routeId`.
- **Errores:** `400`, `401`, `403`, `404`, `409` si el viaje ya no estaba `EN_CURSO`.

### 5.4 `POST /api/v1/trips/:tripId/positions`
- **Rol:** `BUS`.
- **Cuerpo:**
  ```json
  {
    "clientPointId": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    "lat": 7.1180,
    "lng": -73.1162,
    "speedMps": 8.4,
    "headingDeg": 182.0,
    "accuracyMeters": 12.5,
    "recordedAt": "2026-11-25T23:04:57.000Z",
    "source": "PHONE"
  }
  ```
  - `clientPointId`: UUID opcional para idempotencia de reintentos.
  - `speedMps`: opcional, `0` a `40` m/s.
  - `headingDeg`: opcional, `0` a `360` grados.
  - `accuracyMeters`: opcional, `0` a `500` metros (muestras `> 150` m se descartan para `last_position` o se rechazan con `422`).
  - `recordedAt`: ISO 8601 UTC obligatorio; no puede ser posterior al reloj del servidor + `60` segundos ni anterior a `trip.startedAt - 60 s`.
  - `source`: `"PHONE"` (default) o `"GPS_DEVICE"`.
- **Respuesta `201 Created`:**
  ```json
  {
    "accepted": true,
    "duplicate": false,
    "tripId": "77777777-7777-4777-8777-777777777777",
    "snappedPosition": { "lat": 7.1181, "lng": -73.1161 },
    "routeProgress": 0.382,
    "offRoute": false,
    "serverReceivedAt": "2026-11-25T23:04:57.210Z"
  }
  ```
  Además difunde `bus.position.updated` en `/ws` a los suscriptores de `routeId`.
- **Errores:** `400`, `401`, `403` viaje de otro operador, `404`, `409` viaje cerrado, `422` punto fuera de la envolvente geográfica del área metropolitana o salto cinemático imposible (`> 40 m/s` desde el último punto válido).

### 5.5 `POST /api/v1/trips/:tripId/positions/batch`
- **Rol:** `BUS`.
- **Uso principal:** vaciado de cola offline tras pérdida de señal en carretera o pruebas de carga.
- **Cuerpo:**
  ```json
  {
    "positions": [
      {
        "clientPointId": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        "lat": 7.1201,
        "lng": -73.1168,
        "speedMps": 9.0,
        "headingDeg": 180.0,
        "accuracyMeters": 10.0,
        "recordedAt": "2026-11-25T23:03:10.000Z",
        "source": "PHONE"
      }
    ]
  }
  ```
  Arreglo `positions` de `1` a `200` elementos. Se ordenan cronológicamente por `recordedAt` en el servidor antes de procesarlos.
- **Respuesta `200 OK`:**
  ```json
  {
    "tripId": "77777777-7777-4777-8777-777777777777",
    "acceptedCount": 14,
    "duplicateCount": 1,
    "rejectedCount": 0,
    "errors": []
  }
  ```
  Si `acceptedCount > 0` y el último punto aceptado supera `trips.last_position_at`, actualiza el estado en vivo del viaje y emite un único `bus.position.updated` con el punto más reciente.
- **Errores:** `400` (> 200 ítems o esquema inválido), `401`, `403`, `404`, `409`.

### 5.6 `GET /api/v1/qr/public-keys`
- **Rol:** `BUS | ADMIN`.
- **Bandera de alcance (`#2`):** `503` si `FEATURE_QR_BOARDING_ENABLED=false`.
- **Respuesta `200 OK`:**
  ```json
  {
    "serverTime": "2026-11-25T23:00:00.000Z",
    "clockSkewToleranceSeconds": 15,
    "offlineMaxSyncHours": 72,
    "keys": [
      {
        "kid": "k-202611-01",
        "algorithm": "Ed25519",
        "publicKeyPem": "-----BEGIN PUBLIC KEY-----\n...\n-----END PUBLIC KEY-----\n",
        "publicKeyRawB64Url": "<32-bytes-ed25519-raw-en-base64url>",
        "status": "ACTIVE",
        "activatedAt": "2026-11-25T00:00:00.000Z",
        "verifyUntil": null
      }
    ]
  }
  ```
  Incluye claves en estado `ACTIVE` y `VERIFY_ONLY` (nunca claves `REVOKED` ni material privado). Se entrega en formato PEM SPKI **y** clave cruda de 32 bytes en `base64url` para facilitar la verificación nativa en Android, iOS y navegador/Node.

### 5.7 `POST /api/v1/boardings/batch`
- **Rol:** `BUS`.
- **Bandera de alcance (`#2`):** `503` si `FEATURE_QR_BOARDING_ENABLED=false`.
- **Cuerpo:** de `1` a `200` eventos escaneados:
  ```json
  {
    "items": [
      {
        "clientEventId": "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        "tripId": "77777777-7777-4777-8777-777777777777",
        "qrToken": "ab1.<payloadB64Url>.<sigB64Url>",
        "scannedAt": "2026-11-25T23:00:22.000Z",
        "stopId": "66666666-6666-4666-8666-666666666666",
        "wasOffline": true
      }
    ]
  }
  ```
- **Reglas de procesamiento idempotente por cada ítem:**
  1. Si `clientEventId` ya existe en `boardings`, devuelve `DUPLICATE_EVENT` sin reinsertar ni fallar el resto del lote.
  2. Verifica que `tripId` exista y pertenezca al operador `BUS` autenticado (`REJECTED_INVALID_TRIP` si no pertenece o no corresponde al rango temporal del viaje + tolerancia).
  3. Valida el formato `ab1`, decodifica payload, busca `kid` (`ACTIVE` o `VERIFY_ONLY` cuyo `verifyUntil` cubra `scannedAt`), y verifica la firma Ed25519 (`REJECTED_SIGNATURE` si falla o clave revocada).
  4. Comprueba `iat - QR_CLOCK_SKEW_SECONDS <= scannedAt <= exp + QR_CLOCK_SKEW_SECONDS` y que `now - scannedAt <= QR_OFFLINE_MAX_SYNC_HOURS` (`REJECTED_EXPIRED` si sale de ventana).
  5. Comprueba que `users.id = payload.sub` exista, tenga `role = "USUARIO"` y `is_active = true` (`REJECTED_INACTIVE_USER` en caso contrario).
  6. Inserta en `boardings`; si choca `UNIQUE(qr_jti)`, responde `REJECTED_REPLAY` y registra el intento en `security_audit_logs`.
- **Respuesta `200 OK`:**
  ```json
  {
    "processed": 1,
    "accepted": 1,
    "duplicates": 0,
    "rejected": 0,
    "results": [
      {
        "clientEventId": "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        "status": "ACCEPTED",
        "boardingId": "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        "reason": null
      }
    ]
  }
  ```
  Valores posibles de `status`: `"ACCEPTED"`, `"DUPLICATE_EVENT"`, `"REJECTED_EXPIRED"`, `"REJECTED_SIGNATURE"`, `"REJECTED_REPLAY"`, `"REJECTED_INACTIVE_USER"`, `"REJECTED_INVALID_TRIP"`, `"REJECTED_DUPLICATE_IN_TRIP"` *(si el dueño elige Opción A de `#15`)*.
- **Errores:** `400` estructura del lote inválida, `401`, `403`, `503`.

---

## 6. Endpoints del perfil `ADMIN`

Todos los endpoints bajo `/api/v1/admin/*` requieren `Authorization: Bearer <accessToken>` con `role = "ADMIN"`. Cualquier otro rol recibe `403 Forbidden`.

### 6.1 Administración de usuarios y roles
- **`GET /api/v1/admin/users`**
  - Query: `page`, `limit`, `role` (`USUARIO|BUS|ADMIN`), `isActive` (`true|false`), `q` (nombre o correo).
  - `200 OK`: lista paginada de usuarios (jamás incluye `password_hash`).
- **`POST /api/v1/admin/users`**
  - Permite crear cuentas con cualquier rol (`USUARIO`, `BUS` o `ADMIN`).
  - Cuerpo: `{ "name": string, "email": string, "password": string, "role": "USUARIO" | "BUS" | "ADMIN", "isActive"?: boolean }`.
  - `201 Created`: usuario creado. Errores: `400`, `409` correo ya existe.
- **`GET /api/v1/admin/users/:userId`**
  - `200 OK` o `404`.
- **`PATCH /api/v1/admin/users/:userId`**
  - Cuerpo: `{ "name"?: string, "role"?: "USUARIO"|"BUS"|"ADMIN", "isActive"?: boolean, "newPassword"?: string }`.
  - **Protección crítica:** rechaza con `409 Conflict` si intenta quitar el rol `ADMIN` o desactivar (`isActive: false`) al **último administrador activo** del sistema. Si cambia `role`, `isActive` a `false` o `newPassword`, revoca inmediatamente todos los `refresh_tokens` de ese usuario.

### 6.2 Administración de buses
- **`GET /api/v1/admin/buses`**: paginado (`?page&limit&isActive&q`).
- **`POST /api/v1/admin/buses`**:
  - Cuerpo: `{ "code": "BUS-01", "plate": "TST-001", "capacity": 40, "assignedOperatorUserId"?: "uuid"|null, "isActive"?: true }`.
  - Valida que `assignedOperatorUserId` (si se envía) pertenezca a un usuario con `role = "BUS"`.
  - `201 Created`, errores `400`, `409` `code` o `plate` duplicado, `422` operador sin rol `BUS`.
- **`GET /api/v1/admin/buses/:busId`**: `200 OK` / `404`.
- **`PATCH /api/v1/admin/buses/:busId`**: actualiza `code`, `plate`, `capacity`, `assignedOperatorUserId`, `isActive`. `409` si intenta desactivar mientras tiene un viaje `EN_CURSO`.
- **`DELETE /api/v1/admin/buses/:busId`**: desactivación lógica (`isActive = false`) si tiene historial de viajes; `409` si tiene un viaje `EN_CURSO`.

### 6.3 Administración de rutas y secuencia de paradas
- **`GET /api/v1/admin/routes`**: paginado incluyendo rutas inactivas.
- **`POST /api/v1/admin/routes`**:
  - Cuerpo:
    ```json
    {
      "code": "R-01",
      "name": "Ruta Ficticia Campus - Cañaveral",
      "description": "Recorrido de prueba",
      "colorHex": "#0F766E",
      "geometry": {
        "type": "LineString",
        "coordinates": [[-73.1195, 7.1398], [-73.1162, 7.1180], [-73.1060, 7.0715]]
      },
      "isActive": true
    }
    ```
  - Calcula automáticamente `lengthMeters` en PostGIS (`ST_Length(path_geom::geography)`).
  - `201 Created`, errores `400`, `409` `code` duplicado, `422` `LineString` con longitud `< 10` m o fuera de envolvente.
- **`PATCH /api/v1/admin/routes/:routeId`**: actualiza metadatos, estado o geometría (si cambia `geometry`, recalcula `lengthMeters` y actualiza `lineFraction` y `distanceFromStartMeters` de todas sus `route_stops` dentro de la misma transacción).
- **`PUT /api/v1/admin/routes/:routeId/stops`**:
  - Reemplaza de forma atómica la lista ordenada de paradas de la ruta:
    ```json
    {
      "stops": [
        { "stopId": "66666666-6666-4666-8666-666666666666", "sequence": 1, "estimatedOffsetSeconds": 0 },
        { "stopId": "66666666-6666-4666-8666-666666666667", "sequence": 2, "estimatedOffsetSeconds": 240 }
      ]
    }
    ```
  - Valida que `sequence` sea consecutivo (`1..N`) y que las paradas existan; calcula `lineFraction` con `ST_LineLocatePoint` y `distanceFromStartMeters`. Si `lineFraction` retrocede notablemente respecto a la parada previa en un trazado no circular, devuelve `422` o advertencia según validación.
  - `200 OK` con el arreglo de paradas ordenadas resultante.

### 6.4 Administración de paradas
- **`GET /api/v1/admin/stops`**: paginado (`?page&limit&isActive&q`).
- **`POST /api/v1/admin/stops`**:
  - Cuerpo: `{ "code": "P-001", "name": "Parada Ficticia Portería Norte", "addressHint"?: "...", "location": { "lat": 7.1398, "lng": -73.1195 }, "isActive"?: true }`.
  - `201 Created`, `409` `code` duplicado.
- **`PATCH /api/v1/admin/stops/:stopId`**: actualiza campos o ubicación (recalcula `lineFraction` en `route_stops` afectadas).

### 6.5 Gestión de claves de firma QR (`Ed25519`)
- **`GET /api/v1/admin/qr/keys`**: lista metadatos de claves (`kid`, `algorithm`, `status`, `activatedAt`, `verifyUntil`, `revokedAt`). Nunca retorna claves privadas.
- **`POST /api/v1/admin/qr/keys/rotate`**:
  - Cuerpo:
    ```json
    {
      "graceHours": 72,
      "emergencyRevokePrevious": false
    }
    ```
  - Genera un nuevo par Ed25519 con `node:crypto`, asigna `kid` único (p. ej. `k-20261125-02`), la marca `ACTIVE`, pasa la clave anterior a `VERIFY_ONLY` con `verifyUntil = now + graceHours` (o a `REVOKED` inmediata si `emergencyRevokePrevious = true`), y registra evento en `security_audit_logs`.
  - `201 Created` con el metadato de la nueva clave y la clave pública.

### 6.6 Consultas operativas, abordajes y privacidad
- **`GET /api/v1/admin/trips`**: paginado con filtros `?status=EN_CURSO|FINALIZADO|CANCELADO&routeId=...&busId=...&from=...&to=...`.
- **`GET /api/v1/admin/boardings`**: paginado con filtros `?tripId=...&routeId=...&busId=...&from=...&to=...`.
  - Regla de privacidad: solo los roles `ADMIN` acceden a este listado; toda consulta queda auditada en `security_audit_logs` (`event_type = "ADMIN_BOARDINGS_READ"`). Devuelve datos dentro de la ventana de retención activa.
- **`GET /api/v1/admin/privacy-requests`**: listado paginado de solicitudes (`EXPORT`, `DELETE`) y su estado (sin exponer el correo en claro si la cuenta ya fue suprimida).

---

## 7. Canal WebSocket en tiempo real (`/ws`)

Implementado con `@nestjs/platform-ws` (WebSocket estándar RFC 6455, **sin Socket.IO**).

### 7.1 Conexión y autenticación
Se soportan exactamente dos mecanismos para que clientes móviles y navegadores conecten de forma segura (nunca se envía el token en la URL `?token=...` porque queda en logs de proxies):
1. **Clientes nativos (`Android`, `iOS`, `Simulador`):** cabecera HTTP `Authorization: Bearer <accessToken>` durante el handshake `GET /ws`. Si el JWT es válido, el servidor envía inmediatamente `auth.ok`.
2. **Navegadores web (donde el API `WebSocket` estándar no permite cabeceras personalizadas):** conectan a `/ws` sin cabecera `Authorization` y deben enviar como **primer mensaje**, dentro de los primeros **5 segundos**, la trama `auth`:
   ```json
   {
     "type": "auth",
     "data": { "accessToken": "<jwt>" }
   }
   ```
   Si no autentica en 5 segundos o el JWT es inválido/expirado, el servidor responde `error` (`code: "UNAUTHORIZED"`) y cierra la conexión con código WS `4001`.

**Límites del socket:** tamaño máximo de mensaje `16 KB`, intervalo de heartbeat sugerido `25 s`, máximo `10` salas `routeId` suscritas por conexión.

### 7.2 Mensajes Cliente → Servidor

| `type` | Roles permitidos | Estructura de `data` | Descripción |
| --- | --- | --- | --- |
| `auth` | Sin autenticar (inicio) | `{ "accessToken": "string" }` | Autentica una conexión web recién abierta. |
| `auth.refresh` | Cualquiera autenticado | `{ "accessToken": "string" }` | Renueva el JWT en una conexión abierta antes de que caduque sin desconectar salas. |
| `route.subscribe` | `USUARIO`, `ADMIN`, `BUS` | `{ "routeId": "uuid" }` | Suscribe la conexión a las actualizaciones en vivo de la ruta. |
| `route.unsubscribe` | `USUARIO`, `ADMIN`, `BUS` | `{ "routeId": "uuid" }` | Cancela la suscripción a la ruta. |
| `bus.position` | `BUS` | `{ "clientPointId"?: "uuid", "tripId": "uuid", "lat": number, "lng": number, "speedMps"?: number, "headingDeg"?: number, "accuracyMeters"?: number, "recordedAt": "ISO-8601", "source"?: "PHONE" \| "GPS_DEVICE" }` | Envía posición en tiempo real (mismas reglas de validación que `POST /trips/:tripId/positions`). |
| `ping` | Cualquiera autenticado | `{ "ts"?: number }` | Latido de aplicación. |

### 7.3 Mensajes Servidor → Cliente

Todos los mensajes mantienen la envoltura `{ "type": "...", "data": { ... } }`:

- **`auth.ok`**
  ```json
  {
    "type": "auth.ok",
    "data": {
      "userId": "11111111-1111-4111-8111-111111111111",
      "role": "USUARIO",
      "serverTime": "2026-11-25T23:05:00.000Z"
    }
  }
  ```
- **`route.subscribed`**
  ```json
  {
    "type": "route.subscribed",
    "data": {
      "routeId": "55555555-5555-4555-8555-555555555555",
      "activeTripsCount": 1
    }
  }
  ```
- **`route.unsubscribed`**
  ```json
  {
    "type": "route.unsubscribed",
    "data": { "routeId": "55555555-5555-4555-8555-555555555555" }
  }
  ```
- **`bus.position.ack`** (enviado solo al cliente `BUS` emisor):
  ```json
  {
    "type": "bus.position.ack",
    "data": {
      "tripId": "77777777-7777-4777-8777-777777777777",
      "clientPointId": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      "recordedAt": "2026-11-25T23:04:57.000Z",
      "accepted": true,
      "duplicate": false
    }
  }
  ```
- **`bus.position.updated`** (difundido a todos los suscritos a `routeId`):
  ```json
  {
    "type": "bus.position.updated",
    "data": {
      "tripId": "77777777-7777-4777-8777-777777777777",
      "busId": "88888888-8888-4888-8888-888888888888",
      "busCode": "BUS-01",
      "routeId": "55555555-5555-4555-8555-555555555555",
      "position": { "lat": 7.1180, "lng": -73.1162 },
      "snappedPosition": { "lat": 7.1181, "lng": -73.1161 },
      "routeProgress": 0.382,
      "speedMps": 8.4,
      "headingDeg": 182.0,
      "offRoute": false,
      "lastPositionAt": "2026-11-25T23:04:57.000Z"
    }
  }
  ```
- **`trip.started`** y **`trip.ended`** (difundidos a la sala `routeId` cuando inicia o termina un viaje):
  ```json
  {
    "type": "trip.started",
    "data": {
      "tripId": "77777777-7777-4777-8777-777777777777",
      "busId": "88888888-8888-4888-8888-888888888888",
      "busCode": "BUS-01",
      "routeId": "55555555-5555-4555-8555-555555555555",
      "startedAt": "2026-11-25T22:45:00.000Z"
    }
  }
  ```
  ```json
  {
    "type": "trip.ended",
    "data": {
      "tripId": "77777777-7777-4777-8777-777777777777",
      "busId": "88888888-8888-4888-8888-888888888888",
      "routeId": "55555555-5555-4555-8555-555555555555",
      "status": "FINALIZADO",
      "endedAt": "2026-11-25T23:30:00.000Z"
    }
  }
  ```
- **`pong`**: `{ "type": "pong", "data": { "ts": 1795651500000, "serverTime": "2026-11-25T23:05:00.000Z" } }`
- **`error`**: `{ "type": "error", "data": { "code": "FORBIDDEN" | "VALIDATION_ERROR" | "UNAUTHORIZED" | "RATE_LIMITED" | "CONFLICT", "message": "string" } }`

---

## 8. Especificación exacta del código QR dinámico (`ab1`)

### 8.1 Estructura y codificación
El texto codificado dentro de la matriz QR tiene exactamente 3 segmentos ASCII separados por punto (`.`):
```text
ab1.<payloadB64Url>.<sigB64Url>
```
- **Prefijo de versión:** literal `ab1`.
- **`payloadB64Url`:** JSON compacto (sin espacios ni saltos de línea) codificado en UTF-8 y luego en **Base64URL sin relleno `=`** (RFC 4648 §5: `+` → `-`, `/` → `_`, sin `=`).
- **`sigB64Url`:** firma digital **Ed25519** (64 bytes crudos) codificada en Base64URL sin `=`, calculada exactamente sobre los bytes ASCII de la cadena `ab1.<payloadB64Url>`.

### 8.2 Campos exactos del payload JSON
```json
{
  "v": 1,
  "kid": "k-202611-01",
  "sub": "11111111-1111-4111-8111-111111111111",
  "jti": "99999999-9999-4999-8999-999999999999",
  "iat": 1795651200,
  "exp": 1795651260
}
```
| Campo | Tipo | Descripción |
| --- | --- | --- |
| `v` | `integer` | Versión del formato de payload. Debe ser `1`. |
| `kid` | `string` | Identificador de la clave Ed25519 firmante (máx. 32 caracteres `[a-zA-Z0-9_-]`). |
| `sub` | `uuid` | `users.id` del estudiante (`role = "USUARIO"`). No se incluye nombre ni correo dentro del QR para minimizar exposición visual/logs. |
| `jti` | `uuid` | Identificador único de un solo uso para este QR generado (UUID v4). |
| `iat` | `integer` | Época Unix en **segundos** de emisión en el servidor. |
| `exp` | `integer` | Época Unix en **segundos** de expiración (`iat + QR_TTL_SECONDS`). |

### 8.3 Primitiva criptográfica en Node.js (`node:crypto`)
Con el módulo estándar `node:crypto` (sin dependencias externas):
- **Firma en backend:**
  ```ts
  const signingInput = `ab1.${payloadB64Url}`;
  const signature = crypto.sign(null, Buffer.from(signingInput, 'ascii'), privateKeyObject);
  const qrToken = `${signingInput}.${signature.toString('base64url')}`;
  ```
- **Verificación en backend:**
  ```ts
  const valid = crypto.verify(
    null,
    Buffer.from(`ab1.${payloadB64Url}`, 'ascii'),
    publicKeyObject,
    Buffer.from(sigB64Url, 'base64url'),
  );
  ```
*(Nota técnica obligatoria: en Ed25519 con `node:crypto`, el primer parámetro de `crypto.sign` y `crypto.verify` debe ser `null`, nunca `'sha256'` ni `'sha512'`.)*

### 8.4 Caducidad, reloj y anti-repetición
1. **Caducidad del QR (`QR_TTL_SECONDS`):** valor por defecto **60 segundos** (rango válido configurable: `30` a `90` s). Invalidar capturas de pantalla enviadas por mensajería.
2. **Tolerancia de deriva de reloj (`QR_CLOCK_SKEW_SECONDS`):** **15 segundos** por defecto.
3. **Verificación sin conexión en la app `BUS`:**
   - Al validar un QR escaneado en instante local ajustado `nowAdj` (usando el desfase `serverTime - localTime` medido en `GET /qr/public-keys`), debe cumplirse:
     - `partes.length === 3` y `partes[0] === 'ab1'`
     - `payload.v === 1` y `payload.exp - payload.iat <= 120`
     - `kid` presente en el almacén local en estado `ACTIVE` o `VERIFY_ONLY` con `nowAdj <= verifyUntil`
     - Firma Ed25519 válida sobre `ab1.<payloadB64Url>`
     - `payload.iat - QR_CLOCK_SKEW_SECONDS <= nowAdj <= payload.exp + QR_CLOCK_SKEW_SECONDS`
     - `payload.jti` **no** existe en la caché local anti-repetición del dispositivo `BUS`.
4. **Anti-repetición global y ventana máxima de sincronización:**
   - En el servidor, `boardings.qr_jti` posee restricción `UNIQUE`. El primer escaneo válido queda registrado y cualquier intento posterior con el mismo `jti` (incluso desde otro bus que estuvo offline) responde `REJECTED_REPLAY`.
   - Eventos offline cuyo `scannedAt` tenga más de `QR_OFFLINE_MAX_SYNC_HOURS` (por defecto **72 horas**) de antigüedad se rechazan como `REJECTED_EXPIRED`.
5. **Puntos pendientes del dueño en `#2` y `#15`:**
   - Si el módulo QR entra en v1 (`#2`, Opción A vs. Opción B).
   - Política si un mismo usuario presenta un **segundo QR distinto** dentro del mismo viaje (**Opción A:** bloquear en servidor devolviendo `REJECTED_DUPLICATE_IN_TRIP` mediante restricción única `(trip_id, passenger_user_id)`; **Opción B:** permitir múltiples escaneos válidos si son `jti` diferentes).
   - Si la respuesta inmediata de sincronización/verificación debe mostrar o no un dato mínimo en la pantalla del conductor (p. ej. solo luz verde/roja vs. nombre parcial).
