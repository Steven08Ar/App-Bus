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

## Compilación y pruebas

```bash
# Compilar TypeScript a dist/
npm run build

# Ejecutar el compilado en JavaScript
npm run start:dist -- --pasos 3 --intervalo 500

# Ejecutar pruebas unitarias con Jest
npm test
```

Las pruebas verifican:
- Cálculo de distancia geodésica (Haversine), rumbo, longitud total, interpolación sobre `LineString` y proyección de paradas (`test/geometria.test.ts`).
- Avance de buses, detenciones con tiempo de espera en paradas, cierre de vueltas, datos ficticios de `datos/` y bucle temporal con reloj simulado y temporizadores de Jest (`test/simulador.test.ts`).
- Adaptadores de consola, HTTP y WebSocket (`test/adaptadores.test.ts`).
