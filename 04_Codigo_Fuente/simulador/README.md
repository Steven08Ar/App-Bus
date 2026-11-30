# Simulador de buses (datos de prueba)

Simulador en Node.js y TypeScript para generar recorridos ficticios de buses universitarios sobre rutas GeoJSON (`LineString`) dentro del área metropolitana de Bucaramanga, con paradas, tiempos de espera y cliente de carga WebSocket alineados con `02_Documentacion/API.md`.

> **Aviso sobre los datos:** Todos los recorridos, coordenadas, nombres de paradas, placas (`TST-001`, `TST-002`, `TST-003`), cuentas de prueba y tiempos de `datos/` **son inventados** exclusivamente para desarrollo y pruebas. No representan rutas oficiales, ubicaciones reales ni información de personas reales.

## Requisitos

- Node.js ≥ 22
- npm

## Instalación

```bash
cd 04_Codigo_Fuente/simulador
npm install
```

Opcionalmente, copia `.env.example` a `.env` (archivo ignorado por git) para definir valores por defecto sin pasar argumentos en cada corrida:

```bash
cp .env.example .env
```

## Modos de ejecución

### 1. Modo consola (sin backend)

Imprime las posiciones simuladas en la salida estándar sin requerir conexión ni credenciales:

```bash
# Corrida continua cada 3 segundos (3 buses por defecto)
npm start

# Corrida de prueba de 5 ciclos cada 1 segundo, con 2 buses a 40 km/h
npm start -- --modo consola --buses 2 --pasos 5 --intervalo 1000 --velocidad 40
```

### 2. Modo HTTP (contrato API v1)

Autentica con cuenta `BUS` (`POST /api/v1/auth/login`), refresca automáticamente el token (`POST /api/v1/auth/refresh`), inicia el viaje al arrancar (`POST /api/v1/trips/start`), envía posiciones individuales (`POST /api/v1/trips/:tripId/positions`) o en lote (`POST /api/v1/trips/:tripId/positions/batch`, de `1` a `200`) y cierra el viaje al terminar (`POST /api/v1/trips/:tripId/end`):

```bash
# Envío individual en cada ciclo
npm start -- --modo http \
  --url http://localhost:3000 \
  --buses 1 \
  --email bus.prueba@universidad.invalid \
  --password "<clave-prueba>"

# Envío por lotes de 10 posiciones (con vaciado automático del remanente al salir)
npm start -- --modo http \
  --url http://localhost:3000 \
  --buses 1 \
  --lote 10 \
  --email bus.prueba@universidad.invalid \
  --password "<clave-prueba>"
```

### 3. Modo WebSocket (contrato `/ws`)

Autentica por REST (`POST /api/v1/auth/login`), inicia el viaje (`POST /api/v1/trips/start`), abre `/ws` con `Authorization: Bearer <accessToken>`, envía posiciones con trama `bus.position` (`clientPointId` único, `tripId`, `speedMps`, `headingDeg`, `accuracyMeters`, `recordedAt`, `source: "PHONE"`), renueva sesiones abiertas enviando `auth.refresh` cuando el token caduca y cierra el viaje al terminar:

```bash
npm start -- --modo ws \
  --url http://localhost:3000 \
  --ws-url ws://localhost:3000/ws \
  --buses 1 \
  --email bus.prueba@universidad.invalid \
  --password "<clave-prueba>"
```

Si ya dispones de un viaje iniciado y token válido, puedes pasar `--token "<jwt>" --trip-id "<uuid>"`.

## Parámetros CLI y variables de entorno del simulador

| Flag CLI | Variable de entorno | Valor por defecto | Descripción |
| --- | --- | --- | --- |
| `--modo` | `SIMULADOR_MODO` | `consola` | Salida: `consola`, `http` o `ws`. |
| `--intervalo` | `SIMULADOR_INTERVALO_MS` | `3000` | Intervalo de envío en milisegundos. |
| `--velocidad` | `SIMULADOR_VELOCIDAD_KMH` | _(según `buses.json`)_ | Velocidad global en km/h para todos los buses. |
| `--buses` | `SIMULADOR_BUSES` | `3` | Cantidad de buses a simular. |
| `--pasos` | `SIMULADOR_PASOS` | _(continuo)_ | Número máximo de ciclos antes de terminar. |
| `--datos` | `SIMULADOR_RUTA_DATOS` | `./datos` | Carpeta con archivos `.geojson` y `buses.json`. |
| `--url` | `SIMULADOR_URL_BASE` | `http://localhost:3000` | URL base del backend HTTP. |
| `--ws-url` | `SIMULADOR_WS_URL` | `ws://localhost:3000/ws` | URL del servidor WebSocket en modo `ws`. |
| `--email` | `SIMULADOR_BUS_EMAIL` | _(vacío)_ | Correo de cuenta `BUS` para `/api/v1/auth/login`. |
| `--password` | `SIMULADOR_BUS_PASSWORD` | _(vacío)_ | Contraseña de cuenta `BUS` para `/api/v1/auth/login`. |
| `--token` | `SIMULADOR_TOKEN` | _(vacío)_ | Token de acceso opcional si no se usa login. |
| `--refresh-token` | `SIMULADOR_REFRESH_TOKEN` | _(vacío)_ | Token de refresco opcional. |
| `--trip-id` | `SIMULADOR_TRIP_ID` | _(vacío)_ | UUID de viaje activo fijo (omite `/trips/start` y `/trips/:tripId/end`). |
| `--lote` | `SIMULADOR_HTTP_LOTE` | `1` | Tamaño de lote HTTP (`1` usa `/positions`, `2..200` usa `/positions/batch`). |
| `--precision` | `SIMULADOR_PRECISION_METROS` | `10` | Valor `accuracyMeters` reportado en las posiciones. |

## Cliente de carga WebSocket (`CP-RNF-01`)

El comando `carga` abre `N` clientes WebSocket escalonados, autentica cada socket con `{ "type": "auth", "data": { "accessToken": "..." } }` esperando `auth.ok`, suscribe las rutas indicadas mediante `{ "type": "route.subscribe", "data": { "routeId": "..." } }` y mide conexiones exitosas/fallidas, desconexiones inesperadas, mensajes por cliente y latencia (`min`, `promedio`, `p50`, `p95`, `p99` y `max`) sobre eventos `bus.position.updated` usando `data.lastPositionAt`.

### Prueba rápida sin backend (servidor falso local)

El servidor falso (`servidor-falso`) implementa los endpoints HTTP (`/auth/login`, `/auth/refresh`, `/trips/start`, `/trips/:tripId/end`, `/positions`, `/positions/batch`) y el protocolo `/ws` (`auth`, `auth.ok`, `auth.refresh`, `route.subscribe`, `bus.position` → `bus.position.ack` y `bus.position.updated`).

Terminal 1 (servidor falso local):

```bash
npm run servidor-falso -- --puerto 3000 --intervalo 1000 --token token-ficticio
```

Terminal 2 (cliente de carga):

```bash
npm run carga -- \
  --clientes 25 \
  --duracion 10 \
  --rampa 2 \
  --ws-url ws://127.0.0.1:3000/ws \
  --token token-ficticio \
  --salida informe-local.json
```

> El archivo `.gitignore` de esta carpeta ignora `informe*.json`, `reporte*.json`, `carga-*.json` y `informes/` para no subir reportes temporales a git. El JSON generado nunca incluye el valor del token (solo `tokenConfigurado: true|false`).

### Ejemplo para `CP-RNF-01` contra el backend

Terminal 1 (emisor de posiciones cada 3 segundos):

```bash
npm start -- --modo ws \
  --intervalo 3000 \
  --buses 1 \
  --url http://localhost:3000 \
  --ws-url ws://localhost:3000/ws \
  --email bus.prueba@universidad.invalid \
  --password "<clave-bus>"
```

Terminal 2 (hasta 500 clientes WebSocket simultáneos):

```bash
npm run carga -- \
  --clientes 500 \
  --duracion 900 \
  --rampa 30 \
  --url http://localhost:3000 \
  --ws-url ws://localhost:3000/ws \
  --email usuario.prueba@universidad.invalid \
  --password "<clave-usuario>" \
  --salida informe-cp-rnf-01.json
```

### Parámetros CLI de `carga` y variables de entorno

| Flag CLI | Variable de entorno | Valor por defecto | Descripción |
| --- | --- | --- | --- |
| `--clientes` | `CARGA_CLIENTES` | `10` | Número de clientes WebSocket a conectar. |
| `--duracion` | `CARGA_DURACION_SEGUNDOS` | `30` | Duración total de la prueba en segundos. |
| `--rampa` | `CARGA_RAMPA_SEGUNDOS` | `5` | Segundos totales para escalonar las aperturas. |
| `--escalonamiento-ms` | `CARGA_ESCALONAMIENTO_MS` | _(calculado desde `--rampa`)_ | Retardo fijo en ms entre cada apertura de cliente. |
| `--ws-url` | `CARGA_WS_URL` / `SIMULADOR_WS_URL` | `ws://localhost:3000/ws` | URL WebSocket de destino. |
| `--url` | `CARGA_URL_BASE` / `SIMULADOR_URL_BASE` | `http://localhost:3000` | URL base HTTP si se autentica con `--email`/`--password`. |
| `--email` | `CARGA_EMAIL` | _(vacío)_ | Correo para obtener `accessToken` vía `/api/v1/auth/login`. |
| `--password` | `CARGA_PASSWORD` | _(vacío)_ | Contraseña para obtener `accessToken`. |
| `--token` | `CARGA_TOKEN` / `SIMULADOR_TOKEN` | _(vacío)_ | JWT enviado en el mensaje `auth` al conectar `/ws`. |
| `--sin-auth` | `CARGA_SIN_AUTH` | `false` | Omite el paso `auth` (solo para servidores sin autenticación). |
| `--rutas` / `--ruta-id` | `CARGA_RUTAS` | _(rutas de `datos/`)_ | Lista separada por comas de `routeId` a suscribir (máx. 10). |
| `--tipo-suscripcion` | `CARGA_TIPO_SUSCRIPCION` | `route.subscribe` | Campo `type` del mensaje JSON de suscripción por defecto. |
| `--suscripcion` | `CARGA_SUSCRIPCION_JSON` | _(vacío)_ | JSON literal personalizado para la suscripción inicial. |
| `--sin-suscripcion` | `CARGA_SIN_SUSCRIPCION` | `false` | Desactiva el envío de suscripción tras `auth.ok`. |
| `--tipo-evento` | `CARGA_TIPO_EVENTO` | `bus.position.updated` | Campo `type` medido para conteo y latencia (`*` acepta cualquiera). |
| `--timeout-conexion-ms` | `CARGA_TIMEOUT_CONEXION_MS` | `5000` | Tiempo máximo de espera del enlace + `auth.ok` por cliente. |
| `--salida` | `CARGA_SALIDA` | _(vacío)_ | Ruta opcional para guardar el informe en JSON. |

### Parámetros CLI de `servidor-falso`

| Flag CLI | Valor por defecto | Descripción |
| --- | --- | --- |
| `--puerto` | `3000` | Puerto TCP de escucha (`0` asigna uno libre). |
| `--ruta` | `/ws` | Ruta WebSocket aceptada. |
| `--token` | _(vacío)_ | Token fijo adicional aceptado (junto con los emitidos por `/auth/login`). |
| `--intervalo` | `3000` | Intervalo de difusión interna `bus.position.updated` en ms. |
| `--buses` | `3` | Cantidad de buses ficticios difundidos internamente. |
| `--sin-simulador` | `false` | Desactiva el simulador interno y solo retransmite eventos recibidos. |

## Siembra de datos ficticios por API (`npm run sembrar`)

Carga los datos de `datos/` (22 paradas, 3 rutas con trazado y secuencia de paradas, 3 buses y una cuenta `BUS` por bus con correo ficticio `bus-tst-001@ejemplo.invalid`..`bus-tst-003@ejemplo.invalid`) en un backend recién instalado usando únicamente los endpoints `ADMIN` del contrato (`02_Documentacion/API.md` §6), sin acceso directo a la base de datos.

```bash
# Sembrar de forma idempotente (si algo ya existe por código, placa o correo, no lo duplica)
npm run sembrar -- \
  --url http://localhost:3000 \
  --email admin.prueba@universidad.invalid \
  --password "<clave-admin>"

# Sembrar y arrancar inmediatamente la simulación con las cuentas BUS recién creadas
npm run sembrar -- \
  --url http://localhost:3000 \
  --email admin.prueba@universidad.invalid \
  --password "<clave-admin>" \
  --simular --modo ws --intervalo 3000
```

- **Idempotencia:** puedes ejecutar `npm run sembrar` varias veces; consulta las páginas existentes en `/admin/stops`, `/admin/routes`, `/admin/users` y `/admin/buses` y solo crea los elementos faltantes, actualizando la secuencia de paradas con `PUT /api/v1/admin/routes/:routeId/stops`.
- **Seguridad de contraseñas:** al crear una cuenta `BUS`, genera una contraseña aleatoria que se imprime **una sola vez en consola** y nunca se guarda en disco ni en git. Si la cuenta ya existía de una corrida anterior, no se regenera ni se muestra su clave previa.
- **Simular con cuentas que ya existían:** restablece su contraseña como administrador
  (`PATCH /api/v1/admin/users/:userId` con `newPassword`) y pásala con `--clave-bus "<clave>"`
  (o `SEMBRAR_CLAVE_BUS`). Sin esa opción, `--simular` solo usa las cuentas creadas en la misma ejecución.
- **Consentimiento:** antes de su primer viaje, cada cuenta `BUS` ficticia acepta `BUS_LOCATION`
  (versión `SIMULADOR_VERSION_CONSENTIMIENTO`, por defecto `0.1.0-borrador`), como exige el backend.

### Parámetros CLI de `sembrar` y variables de entorno

| Flag CLI | Variable de entorno | Valor por defecto | Descripción |
| --- | --- | --- | --- |
| `--url` | `SEMBRAR_URL_BASE` / `SIMULADOR_URL_BASE` | `http://localhost:3000` | URL base HTTP del backend. |
| `--ws-url` | `SEMBRAR_WS_URL` | _(derivada de `--url`)_ | URL WebSocket usada cuando se activa `--simular --modo ws`. |
| `--email` | `SEMBRAR_ADMIN_EMAIL` | _(obligatorio)_ | Correo de la cuenta `ADMIN`. |
| `--password` | `SEMBRAR_ADMIN_PASSWORD` | _(obligatorio)_ | Contraseña de la cuenta `ADMIN`. |
| `--datos` | `SIMULADOR_RUTA_DATOS` | `./datos` | Carpeta con archivos `.geojson` y `buses.json`. |
| `--simular` | `SEMBRAR_SIMULAR` | `false` | Si se activa, arranca el simulador tras sembrar usando las cuentas `BUS` creadas. |
| `--modo` | `SEMBRAR_MODO` | `ws` | Transporte de `--simular`: `ws` o `http`. |
| `--intervalo` | `SIMULADOR_INTERVALO_MS` | `3000` | Intervalo de emisión en ms al usar `--simular`. |
| `--pasos` | `SIMULADOR_PASOS` | _(continuo)_ | Número máximo de ciclos cuando se usa `--simular`. |
| `--lote` | `SIMULADOR_HTTP_LOTE` | `1` | Tamaño de lote HTTP (`1..200`) cuando se usa `--simular --modo http`. |

## Compilación y pruebas

```bash
# Compilar TypeScript a dist/
npm run build

# Ejecutar el compilado en JavaScript
npm run start:dist -- --pasos 3 --intervalo 500
npm run carga:dist -- --clientes 10 --duracion 5
npm run sembrar:dist -- --url http://localhost:3000 --email admin@ejemplo.invalid --password "<clave>"

# Ejecutar pruebas unitarias, de contrato e integración con Jest
npm test
```

Las pruebas verifican:
- Cálculo de distancia geodésica (Haversine), rumbo, longitud total, interpolación sobre `LineString` y proyección de paradas (`test/geometria.test.ts`).
- Avance de buses, detenciones con tiempo de espera en paradas, cierre de vueltas, datos ficticios de `datos/` y bucle temporal con reloj simulado y temporizadores de Jest (`test/simulador.test.ts`).
- Adaptadores de consola, HTTP y WebSocket alineados al contrato (`test/adaptadores.test.ts`).
- Cálculo de percentiles (`p50`, `p95`, `p99`, `max`), recolección de métricas y protocolo `auth` / `route.subscribe` / `bus.position.updated` (`test/cargaMetricas.test.ts`).
- Carga WebSocket contra `ServidorWsFalso`, rechazo `4001` por token inválido y exportación JSON segura (`test/cargaIntegracion.test.ts`).
- Contrato completo contra `ServidorWsFalso`: login `BUS`, refresco automático tras `401`, renovación `auth.refresh` en `/ws`, `trips/start` y `trips/:tripId/end`, posiciones individuales y por lotes (`1..200`), `bus.position` y entrega de `bus.position.updated` (`test/contratoApi.test.ts`).
- Siembra idempotente de paradas, rutas, secuencias, cuentas `BUS` y buses vía API `ADMIN`, y ejecución de `--simular` en WS y HTTP (`test/sembrar.test.ts`).
