# Manual técnico del backend

Guía para quien vaya a mantener o ampliar el backend de App Bus. El contrato del API está en `API.md` (manda sobre
este manual), la arquitectura en `ARQUITECTURA.md`, el modelo de datos en `05_Base_de_Datos/README.md` y la seguridad
en `07_Seguridad/SEGURIDAD.md`.

## 1. Qué es

Un único backend que consumen por igual Android, iOS y la web:

- **NestJS 12** (TypeScript estricto) con **PostgreSQL + PostGIS** y **Drizzle ORM**.
- API REST con prefijo `/api/v1` y documentación OpenAPI en `/api/docs` (fuera de producción) y en
  `02_Documentacion/openapi.yaml`.
- Tiempo real por **WebSocket estándar** en `/ws`, sin Socket.IO, para que los clientes nativos no necesiten librerías.
- Tres perfiles: `USUARIO`, `ADMIN` y `BUS`.

Código en `04_Codigo_Fuente/backend/`. El simulador de buses con datos inventados está en `04_Codigo_Fuente/simulador/`.

## 2. Estructura del código

| Carpeta (`src/`) | Responsabilidad |
| --- | --- |
| `auth/` | Registro, inicio y cierre de sesión, refresco rotativo, perfil (`/me`), consentimientos, guardas `JwtAuthGuard` y `RolesGuard`, decoradores `@Roles` y `@CurrentUser`, semilla del administrador |
| `admin-users/` | Administración de usuarios y roles por el Administrador |
| `fleet/` | Buses, rutas (trazado PostGIS), paradas y secuencia de paradas; consulta de rutas y paradas |
| `trips/` | Viajes del perfil Bus (inicio, fin, viaje activo) y eventos por sala de ruta |
| `telemetry/` | Posiciones por HTTP, por lotes y por WebSocket; ajuste a la ruta; buses en vivo |
| `eta/` | Llegada estimada por parada |
| `qr/` | Claves Ed25519, emisión del código QR, claves públicas y rotación |
| `boardings/` | Abordajes por QR (**en desarrollo**) |
| `privacy/` | Exportar y eliminar los datos propios, solicitudes de privacidad y tarea de retención |
| `privacy-registry/` | Contrato `PrivacyContributor` y registro compartido de privacidad |
| `ws/` | Gateway `/ws`: autenticación, caducidad del token y registro de sockets por usuario |
| `audit/` | Registro de auditoría de seguridad (`security_audit_logs`) |
| `common/` | Filtro de errores, límites de peticiones y redacción de datos sensibles en los registros |
| `config/` | Validación de variables de entorno al arrancar |
| `db/` | Conexión, esquema Drizzle (`db/schema/`) y migraciones |
| `health/` | `GET /health` (base de datos y PostGIS) |
| `cli/` | Comandos: migrar, sembrar el administrador, exportar OpenAPI, retención |

Las migraciones SQL están en `drizzle/`.

## 3. Arrancar en local

Requisitos: Node 22 o superior y Docker Desktop.

```powershell
cd 04_Codigo_Fuente/backend
npm ci
copy .env.example .env
docker compose -p appbus-local up -d --wait db   # PostgreSQL + PostGIS en 127.0.0.1:5434
npm run db:migrate
npm run db:seed                                  # primer administrador (solo si no existe ninguno)
npm run start:dev                                # http://localhost:3000/api/docs
```

Datos de prueba (inventados) y buses en movimiento, desde `04_Codigo_Fuente/simulador`:

```powershell
npm install
npm run sembrar -- --url http://localhost:3000 --email <admin> --password "<clave>" --simular --modo ws --pasos 60 --intervalo 3000
```

Si las cuentas Bus ya existían, restablece su clave como administrador y añade `--clave-bus "<clave>"`.

## 4. Variables de entorno

Todas se validan al arrancar (`src/config/env.validation.ts`) y están documentadas en `.env.example`.
**En producción no se puede arrancar con los secretos de ejemplo.**

| Grupo | Variables |
| --- | --- |
| Servidor | `NODE_ENV`, `PORT`, `CORS_ORIGINS`, `TRUST_PROXY` (número de proxies; nunca `true`), `SWAGGER_ENABLED` |
| Base de datos | `DATABASE_URL`, `TEST_DATABASE_URL` |
| Sesiones | `JWT_ACCESS_SECRET` (≥ 32 caracteres), `JWT_ACCESS_TTL_SECONDS` (900), `REFRESH_TTL_DAYS` (30) |
| Límites de peticiones | `THROTTLE_TTL`, `THROTTLE_LIMIT`, `THROTTLE_LOGIN_LIMIT`, `THROTTLE_REGISTER_LIMIT`, `THROTTLE_REFRESH_LIMIT` |
| Privacidad y consentimiento | `PRIVACY_POLICY_VERSION`, `PRIVACY_HMAC_SECRET`, `BUS_LOCATION_CONSENT_VERSION` |
| QR | `FEATURE_QR_BOARDING_ENABLED`, `QR_KEY_ENCRYPTION_SECRET`, `QR_TTL_SECONDS`, `QR_CLOCK_SKEW_SECONDS`, `QR_OFFLINE_MAX_SYNC_HOURS`, `QR_TOKEN_RATE_LIMIT_PER_MINUTE` |
| Telemetría | `TELEMETRY_STALE_SECONDS`, `GEO_MIN_LAT`, `GEO_MAX_LAT`, `GEO_MIN_LNG`, `GEO_MAX_LNG` (zona válida de posiciones) |
| Retención | `RETENTION_*_DAYS`, `RETENTION_JOB_ENABLED`, `RETENTION_JOB_INTERVAL_MINUTES` |
| Administrador inicial | `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` (≥ 12 caracteres), `SEED_ADMIN_NAME` |

Los plazos de retención están pendientes de revisión legal: ver `08_Legal/PENDIENTES_LEGALES.md`.

## 5. Convenciones

- **API:** JSON en `camelCase`, fechas ISO 8601 en UTC, identificadores `uuid`. Errores con el formato
  `{ statusCode, error, message }`. Paginación `?page=&limit=` con respuesta `{ items, total, page, limit }`.
- **Permisos:** cada controlador usa `@UseGuards(JwtAuthGuard, RolesGuard)` y `@Roles(...)`. `JwtAuthGuard` comprueba
  en la base que la cuenta siga activa y con el mismo rol.
- **Validación:** DTOs con `class-validator`. El `ValidationPipe` global rechaza los campos no declarados.
- **WebSocket:** mensajes `{ "type": "...", "data": {...} }`. Antes de atender un mensaje, un gateway debe pedir el
  contexto con `AppWsGateway.getClientContext(socket)`, que devuelve `undefined` si el token caducó.
- **Datos personales:** nunca en registros (logs). Los errores no controlados pasan por `redactSensitive`. Las lecturas
  administrativas de datos sensibles se auditan.
- **Commits:** en español, título directo y descripción en viñetas, sin firmas ni atribuciones.

## 6. Base de datos y migraciones

1. Cambia o crea el esquema en `src/db/schema/` y expórtalo en `src/db/schema/index.ts`.
2. Genera la migración: `npx drizzle-kit generate --name <nombre-descriptivo>`.
3. Revisa el SQL generado en `drizzle/` y aplícalo con `npm run db:migrate`.

**Nunca edites una migración ya unida a `main`.** Si dos ramas generan el mismo número, al unirlas se regenera la de
la segunda rama encima de la primera y se comprueba que el SQL resultante sea el mismo.

## 7. Cómo añadir una ruta o una parada

Todo se hace por el API como Administrador (`/api/v1/admin/...`), sin tocar la base a mano:

1. Crea las paradas: `POST /admin/stops` con nombre, código y `{ lat, lng }`.
2. Crea la ruta: `POST /admin/routes` con su trazado como GeoJSON `LineString` (coordenadas `[lng, lat]`, SRID 4326).
   La longitud se calcula con PostGIS.
3. Fija el orden de paradas: `PUT /admin/routes/{routeId}/stops`. Es una operación atómica: el backend calcula con
   PostGIS en qué punto del trazado cae cada parada (`line_fraction`) y su distancia desde el inicio.
4. Crea el bus (`POST /admin/buses`) y asígnale una cuenta del perfil Bus.

El comando `npm run sembrar` del simulador hace exactamente estos pasos con los datos inventados de `simulador/datos/`.

## 8. Cómo se calcula la llegada estimada

`GET /stops/{stopId}/eta` (`src/eta/eta.service.ts`), por cada viaje `EN_CURSO` que todavía no ha pasado la parada:

1. **Distancia restante** = (punto de la parada en el trazado − último punto del bus en el trazado) × longitud de la
   ruta. Ambos puntos se calculan con PostGIS al guardar cada posición (`route_fraction`).
2. **Velocidad**: media móvil exponencial (EMA) de las últimas 5 velocidades recientes del bus, acotada entre un mínimo
   y un máximo para evitar estimaciones absurdas.
3. **Resultado**: `etaSeconds = distancia / velocidad`, con `calculationMethod`:
   - `POSTGIS_EMA`: cálculo normal;
   - `DEGRADED_OFF_ROUTE`: el bus está fuera de la ruta y se usa el horario;
   - `SCHEDULE_FALLBACK`: no hay posiciones recientes (`TELEMETRY_STALE_SECONDS`) y se usa el desfase programado de la
     parada (`estimated_offset_seconds`) desde el inicio del viaje.

## 9. Código QR y abordajes

El formato del código (`ab1.<payload>.<firma>`), la rotación de claves y cómo verificarlo sin conexión en la app del Bus
están en el README del backend (sección "Código QR de abordaje") y en `API.md` §8. El módulo de abordajes debe
verificar con `QrKeysService.createVerifier()`.

## 10. Privacidad

- Exportar y eliminar los datos propios, listado para el Administrador y retención automática: README del backend
  (sección "Privacidad y retención de datos").
- **Todo módulo nuevo que guarde datos personales debe implementar `PrivacyContributor`** y registrarse en
  `PrivacyRegistry` en su `onModuleInit`. Así sus datos entran en la exportación, se anonimizan al suprimir una cuenta y
  se purgan al vencer su plazo. Si un módulo no lo hace, la supresión de cuentas queda incompleta.

## 11. Pruebas

```powershell
npm run lint
npm run build
npm test                                              # unitarias, sin base de datos
docker compose -p appbus-local up -d --wait db-test   # base de pruebas en 127.0.0.1:5435
npm run test:e2e                                      # de punta a punta contra PostgreSQL + PostGIS real
```

Las pruebas de punta a punta aplican las migraciones al empezar. Cada suite debe crear y borrar **solo sus propios
datos** (correos `@ejemplo.invalid` con un sufijo aleatorio), porque todas comparten la misma base.

## 12. Seguridad en resumen

- Contraseñas con Argon2id (parámetros fijos); tokens de refresco opacos guardados solo como hash, con rotación y
  detección de reutilización.
- JWT de 15 minutos con `HS256` fijado; los sockets se cierran al caducar el token o al revocar la sesión.
- Límites de peticiones por endpoint; `TRUST_PROXY` detrás de un proxy inverso.
- QR firmado con Ed25519; la clave privada se guarda cifrada (AES-256-GCM) y se borra al rotarla.
- Modelo de amenazas completo en `07_Seguridad/SEGURIDAD.md`.

## 13. Contenedores de desarrollo e Integración Continua (CI)

### Contenedores (solo desarrollo local)
Cada servicio cuenta con un `Dockerfile` multietapa ejecutado con usuario sin privilegios (`node` o `nginx` UID 101) y su `.dockerignore`:

- **`04_Codigo_Fuente/backend/Dockerfile`:** Compila TypeScript en la etapa `builder`, instala dependencias de producción en `deps` y copia `dist/` + `drizzle/` al `runner`.
- **`04_Codigo_Fuente/web/Dockerfile`:** Compila Vite con las variables `VITE_*` pasadas como `ARG` y sirve los estáticos con `nginx/nginx-unprivileged:alpine` en el puerto `8080` interno (`nginx.conf`).
- **`04_Codigo_Fuente/mapas/Dockerfile`:** Descarga los glyphs/sprites con `scripts/descargar-assets.mjs` en el build; el archivo `amb.pmtiles` **no se empaqueta** en la imagen ni en git, sino que se monta en tiempo de ejecución desde `04_Codigo_Fuente/mapas/descargas` como volumen de solo lectura en `/app/descargas`.
- **`04_Codigo_Fuente/simulador/Dockerfile`:** Compila el simulador CLI para el perfil opcional `simulador`.

El `compose.yaml` de la raíz coordina `db` (`postgis/postgis:17-3.7-alpine` con healthcheck TCP `-h 127.0.0.1`), el contenedor efímero `migraciones` (`node dist/cli/migrate.js && node dist/cli/seed.js`), `backend`, `mapas` y `web`, parametrizados desde `.env.ejemplo`.

### Flujos de GitHub Actions (`.github/workflows/`)
Cada flujo se activa solo al cambiar archivos de su carpeta (`paths`), utiliza caché de dependencias y declara `permissions: contents: read`:

- `backend.yml`: lint, build, pruebas unitarias y e2e contra servicio `postgis/postgis:17-3.7-alpine` usando secretos efímeros generados con `openssl rand` en cada corrida.
- `web.yml`: lint, build y Vitest.
- `simulador.yml`: compilación y pruebas Jest.
- `mapas.yml`: comprobación de sintaxis (`node --check`) de los scripts/servidor y validación de los estilos JSON y atribución ODbL (sin generar `amb.pmtiles` en CI).
- `android.yml`: `assembleDebug`, `testDebugUnitTest` y `lintDebug` con JDK 17 (`temurin`) y caché de Gradle.

