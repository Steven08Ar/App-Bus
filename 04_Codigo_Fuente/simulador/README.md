# Simulador de buses (datos de prueba)

Simulador en Node.js y TypeScript para generar recorridos ficticios de buses universitarios sobre rutas GeoJSON (`LineString`) dentro del área metropolitana de Bucaramanga, con paradas y tiempos de espera configurables.

> **Aviso sobre los datos:** Todos los recorridos, coordenadas, nombres de paradas, placas (`TST-001`, `TST-002`, `TST-003`) y tiempos de `datos/` **son inventados** exclusivamente para desarrollo y pruebas. No representan rutas oficiales, ubicaciones reales ni información de personas reales.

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

Imprime las posiciones simuladas en la salida estándar:

```bash
# Corrida continua cada 3 segundos (3 buses por defecto)
npm start

# Corrida de prueba de 5 ciclos cada 1 segundo, con 2 buses a 40 km/h
npm start -- --modo consola --buses 2 --pasos 5 --intervalo 1000 --velocidad 40
```

### 2. Modo HTTP

Envía cada actualización mediante HTTP (`POST` por defecto) a un endpoint configurable:

```bash
npm start -- --modo http \
  --url http://localhost:3000 \
  --endpoint /api/v1/buses/{busId}/posicion \
  --metodo POST \
  --token "<tu-token-de-prueba>"
```

En `--endpoint` se pueden usar los marcadores `{busId}`, `{placa}` y `{rutaId}`.

### 3. Modo WebSocket

Envía mensajes JSON `{ "type": "<tipo>", "data": { ... } }` sobre WebSocket estándar (`ws`) autenticando con cabecera `Authorization: Bearer <token>`:

```bash
npm start -- --modo ws \
  --ws-url ws://localhost:3000/ws \
  --ws-tipo bus.posicion \
  --token "<tu-token-de-prueba>"
```

> Los adaptadores de salida (`src/adaptadores/http.ts` y `src/adaptadores/websocket.ts`) están aislados tras la interfaz `AdaptadorTransporte` (`src/adaptadores/tipos.ts`) para ajustar fácilmente la ruta, cabeceras y estructura del cuerpo al contrato definitivo del backend.

## Parámetros CLI y variables de entorno

| Flag CLI | Variable de entorno | Valor por defecto | Descripción |
| --- | --- | --- | --- |
| `--modo` | `SIMULADOR_MODO` | `consola` | Salida: `consola`, `http` o `ws`. |
| `--intervalo` | `SIMULADOR_INTERVALO_MS` | `3000` | Intervalo de envío en milisegundos. |
| `--velocidad` | `SIMULADOR_VELOCIDAD_KMH` | _(según `buses.json`)_ | Velocidad global en km/h para todos los buses. |
| `--buses` | `SIMULADOR_BUSES` | `3` | Cantidad de buses a simular. |
| `--pasos` | `SIMULADOR_PASOS` | _(continuo)_ | Número máximo de ciclos antes de terminar. |
| `--datos` | `SIMULADOR_RUTA_DATOS` | `./datos` | Carpeta con archivos `.geojson` y `buses.json`. |
| `--url` | `SIMULADOR_URL_BASE` | `http://localhost:3000` | URL base del backend en modo `http`. |
| `--endpoint` | `SIMULADOR_ENDPOINT_POSICION` | `/api/v1/buses/{busId}/posicion` | Ruta del endpoint en modo `http`. |
| `--metodo` | `SIMULADOR_METODO_HTTP` | `POST` | Método HTTP (`POST`, `PUT` o `PATCH`). |
| `--ws-url` | `SIMULADOR_WS_URL` | `ws://localhost:3000/ws` | URL del servidor WebSocket en modo `ws`. |
| `--ws-tipo` | `SIMULADOR_WS_TIPO_MENSAJE` | `bus.posicion` | Campo `type` del mensaje JSON en modo `ws`. |
| `--token` | `SIMULADOR_TOKEN` | _(vacío)_ | Token Bearer para modos `http` y `ws`. |

## Cliente de carga WebSocket (`CP-RNF-01`)

Incluye el comando `carga` para abrir `N` clientes WebSocket simultáneos con apertura escalonada, token configurable y mensaje de suscripción aislado en `src/carga/protocolo.ts`, midiendo conexiones exitosas/fallidas, desconexiones inesperadas, mensajes por cliente y latencia (`min`, `promedio`, `p50`, `p95`, `p99` y `max`).

### Prueba rápida sin backend (servidor falso local)

En una terminal, levanta el servidor WebSocket falso que difunde los 3 buses ficticios cada 3 segundos (configurable):

```bash
npm run servidor-falso -- --puerto 3000 --intervalo 1000 --token token-ficticio
```

En otra terminal, ejecuta el cliente de carga contra ese servidor:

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

Terminal 1 (3 buses ficticios enviando posiciones cada 3 segundos):

```bash
npm start -- --modo ws --intervalo 3000 --ws-url ws://localhost:3000/ws --token "<token-bus>"
```

Terminal 2 (hasta 500 clientes WebSocket simultáneos):

```bash
npm run carga -- \
  --clientes 500 \
  --duracion 900 \
  --rampa 30 \
  --ws-url ws://localhost:3000/ws \
  --token "<token-usuario>" \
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
| `--token` | `CARGA_TOKEN` / `SIMULADOR_TOKEN` | _(vacío)_ | Token Bearer enviado en `Authorization`. |
| `--tipo-suscripcion` | `CARGA_TIPO_SUSCRIPCION` | `suscribir` | Campo `type` del mensaje JSON de suscripción por defecto. |
| `--suscripcion` | `CARGA_SUSCRIPCION_JSON` | _(vacío)_ | JSON literal personalizado para la suscripción inicial. |
| `--sin-suscripcion` | `CARGA_SIN_SUSCRIPCION` | `false` | Desactiva el envío de mensaje tras conectar. |
| `--tipo-evento` | `CARGA_TIPO_EVENTO` | `bus.posicion` | Campo `type` medido para conteo y latencia (`*` acepta cualquiera). |
| `--timeout-conexion-ms` | `CARGA_TIMEOUT_CONEXION_MS` | `5000` | Tiempo máximo de espera del enlace inicial por cliente. |
| `--salida` | `CARGA_SALIDA` | _(vacío)_ | Ruta opcional para guardar el informe en JSON. |

### Parámetros CLI de `servidor-falso`

| Flag CLI | Valor por defecto | Descripción |
| --- | --- | --- |
| `--puerto` | `3000` | Puerto TCP de escucha (`0` asigna uno libre). |
| `--ruta` | `/ws` | Ruta WebSocket aceptada. |
| `--token` | _(vacío)_ | Si se define, exige `Authorization: Bearer <token>`. |
| `--intervalo` | `3000` | Intervalo de difusión interna de posiciones en ms. |
| `--buses` | `3` | Cantidad de buses ficticios difundidos internamente. |
| `--sin-simulador` | `false` | Desactiva el simulador interno y solo retransmite mensajes externos. |

## Compilación y pruebas

```bash
# Compilar TypeScript a dist/
npm run build

# Ejecutar el compilado en JavaScript
npm run start:dist -- --pasos 3 --intervalo 500
npm run carga:dist -- --clientes 10 --duracion 5

# Ejecutar pruebas unitarias y de integración con Jest
npm test
```

Las pruebas verifican:
- Cálculo de distancia geodésica (Haversine), rumbo, longitud total, interpolación sobre `LineString` y proyección de paradas (`test/geometria.test.ts`).
- Avance de buses, detenciones con tiempo de espera en paradas, cierre de vueltas, datos ficticios de `datos/` y bucle temporal con reloj simulado y temporizadores de Jest (`test/simulador.test.ts`).
- Adaptadores de consola, HTTP y WebSocket (`test/adaptadores.test.ts`).
- Cálculo de percentiles (`p50`, `p95`, `p99`, `max`), recolección de métricas y protocolo configurable de suscripción (`test/cargaMetricas.test.ts`).
- Flujo completo de carga WebSocket contra `ServidorWsFalso`, rechazo por token inválido, retransmisión desde `AdaptadorWebSocket` y generación segura de informe JSON (`test/cargaIntegracion.test.ts`).
