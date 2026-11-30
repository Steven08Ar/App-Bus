# Backend de App Bus

API REST y servicio WebSocket central para Android, iOS y web del sistema de seguimiento de buses universitarios en el área metropolitana de Bucaramanga.

## Requisitos

- Node.js `>= 22` y npm
- Docker y Docker Compose (para PostgreSQL + PostGIS en desarrollo y pruebas e2e)

## Configuración inicial

1. Instalar dependencias:

```bash
npm install
```

2. Crear el archivo `.env` a partir de `.env.example` y ajustar los valores locales (nunca subir `.env` al repositorio):

```bash
cp .env.example .env
```

## Base de datos y migraciones

1. Levantar PostgreSQL con PostGIS (puerto `5434` en desarrollo; el servicio de pruebas `db-test` expone el `5435`):

```bash
docker compose up -d db
```

2. Aplicar las migraciones SQL versionadas (incluye extensiones `postgis` y `pgcrypto`):

```bash
npm run db:migrate
```

3. Sembrar el primer usuario `ADMIN` (solo si aún no existe ningún administrador) usando `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` y `SEED_ADMIN_NAME` del archivo `.env`:

```bash
npm run db:seed
```

4. (Cuando existan cambios en el esquema) generar una nueva migración SQL:

```bash
npm run db:generate
```

## Ejecución

- Desarrollo con recarga automática:

```bash
npm run start:dev
```

- Compilación y producción:

```bash
npm run build
npm run start:prod
```

- Prefijo HTTP: `/api/v1`
- Salud del servicio, PostgreSQL y PostGIS: `GET /api/v1/health`
- Autenticación, perfil y consentimientos:
  - `POST /api/v1/auth/register` (requiere `acceptedPrivacyVersion` vigente)
  - `POST /api/v1/auth/login`
  - `POST /api/v1/auth/refresh`
  - `POST /api/v1/auth/logout` (autenticado, soporta `allSessions`)
  - `GET /api/v1/me`, `PATCH /api/v1/me`
  - `GET /api/v1/me/consents`, `POST /api/v1/me/consents`
  - `POST /api/v1/qr/token` (perfil Usuario), `GET /api/v1/qr/public-keys` (Bus y Administrador)
  - `GET /api/v1/admin/qr/keys`, `POST /api/v1/admin/qr/keys/rotate` (Administrador)
- Documentación interactiva OpenAPI: `GET /api/docs` (fuera de producción, o con `SWAGGER_ENABLED=true`)
- WebSocket estándar: `/ws` (autenticado por cabecera `Authorization: Bearer <token>` en clientes nativos o primer mensaje `{ "type": "auth", "data": { "accessToken": "<token>" } }` dentro de 5 s en navegadores; nunca en URL). El socket se cierra con `4001` cuando caduca el token si no se renueva con `auth.refresh`.

## Código QR de abordaje

El código que muestra la app del Usuario es `ab1.<payloadB64Url>.<firmaB64Url>`, firmado con Ed25519 por el backend
y con una vida de `QR_TTL_SECONDS` (60 s por defecto). El payload solo contiene `v`, `kid`, `sub` (id del usuario),
`jti`, `iat` y `exp`: nunca nombre ni correo.

- La clave privada se guarda cifrada con AES-256-GCM (`QR_KEY_ENCRYPTION_SECRET`). Al arrancar, si no hay clave
  activa, se crea una. Al rotarla, la anterior queda solo para verificar durante `graceHours` (o se revoca de
  inmediato con `emergencyRevokePrevious`) y su material privado se borra.
- Si falta `QR_KEY_ENCRYPTION_SECRET` o `FEATURE_QR_BOARDING_ENABLED=false`, los endpoints del QR responden `503`.
- El módulo de abordajes debe usar `QrKeysService.createVerifier()` (exportado por `QrModule`); además debe comprobar
  la anti-repetición por `jti` y un solo abordaje por usuario y viaje.

### Verificación sin conexión en la app del Bus

1. Con conexión, la app descarga `GET /api/v1/qr/public-keys` y guarda las claves y el desfase
   `serverTime - horaLocal`.
2. Al escanear, con `ahora = horaLocal + desfase`, el código es válido solo si:
   - tiene 3 partes separadas por `.` y la primera es `ab1`;
   - el payload tiene `v = 1` y `exp - iat <= 120`;
   - el `kid` está guardado y es `ACTIVE`, o `VERIFY_ONLY` con `ahora <= verifyUntil`;
   - la firma Ed25519 sobre los bytes ASCII de `ab1.<payloadB64Url>` es válida con la clave pública;
   - `iat - tolerancia <= ahora <= exp + tolerancia` (`clockSkewToleranceSeconds`);
   - el `jti` no se ha escaneado antes en el dispositivo y el `sub` no ha subido ya en este viaje.
3. La pantalla muestra solo **válido** o **no válido**, sin el nombre del estudiante.
4. Los escaneos se guardan y se envían por lotes al recuperar la conexión (antes de `offlineMaxSyncHours`).

Ejemplo de referencia en TypeScript (Node o navegador con una librería Ed25519 equivalente):

```ts
import { createPublicKey, verify } from 'node:crypto';

function verificarQr(qr: string, clave: { publicKeyRawB64Url: string; status: string; verifyUntil: string | null },
                     ahoraMs: number, toleranciaS: number): boolean {
  const partes = qr.split('.');
  if (partes.length !== 3 || partes[0] !== 'ab1') return false;
  const [, payloadB64, firmaB64] = partes;
  const p = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  if (p.v !== 1 || p.exp - p.iat > 120) return false;
  if (clave.status === 'VERIFY_ONLY' && (!clave.verifyUntil || ahoraMs > Date.parse(clave.verifyUntil))) return false;
  const publica = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: clave.publicKeyRawB64Url }, format: 'jwk' });
  const firmaOk = verify(null, Buffer.from(`ab1.${payloadB64}`, 'ascii'), publica, Buffer.from(firmaB64, 'base64url'));
  const ahora = ahoraMs / 1000;
  return firmaOk && ahora >= p.iat - toleranciaS && ahora <= p.exp + toleranciaS;
}
```

En Android (Kotlin) e iOS (Swift) la clave cruda de 32 bytes (`publicKeyRawB64Url`) sirve directamente con las APIs
Ed25519 de cada plataforma.

## Privacidad y retención de datos

- `GET /api/v1/me/privacy/export`: el titular descarga en JSON su cuenta, sus consentimientos, el número de sesiones
  activas, sus solicitudes de privacidad y la sección de cada módulo con datos suyos (por ejemplo, viajes o abordajes).
  Nunca incluye datos de otras personas. Deja evidencia en `privacy_requests` y el evento `PRIVACY_EXPORTED`.
- `POST /api/v1/me/privacy/delete` (`currentPassword` obligatorio, `reason` opcional de máx. 300 caracteres que no se
  conserva): en una sola transacción revoca sesiones y consentimientos, desvincula auditoría y solicitudes, pide a cada
  módulo que anonimice sus datos y anonimiza la cuenta (`Cuenta eliminada`, `deleted+<id>@redacted.invalid`, inactiva y
  con una contraseña inutilizable). Si un módulo no puede (por ejemplo, un viaje en curso) o es el último administrador
  activo, responde `409` y no cambia nada. Después cierra los sockets de la persona (`4001`).
- `GET /api/v1/admin/privacy-requests` (Administrador): listado paginado sin correos ni motivos, con auditoría
  `ADMIN_PRIVACY_READ`. El titular se identifica solo por `subjectRefHash` (HMAC del correo con `PRIVACY_HMAC_SECRET`).

### Cómo se integra cada módulo

Cada módulo con datos personales implementa `PrivacyContributor` (`src/privacy-registry/privacy-contributor.ts`) y se
registra en `PrivacyRegistry` en su `onModuleInit`:

- `exportUserData(userId)`: si devuelve un objeto, sus claves pasan al nivel superior del paquete (por ejemplo
  `{ assignedBuses, operatedTrips }`); si devuelve una lista, va bajo la clave del módulo (por ejemplo `boardings`).
  Nunca puede sobrescribir las claves propias del paquete ni las de otro módulo.
- `anonymizeUser(userId, tx)`: se ejecuta dentro de la transacción de supresión; un error la revierte entera.
- `purgeExpired(now)`: lo llama la tarea de retención.

### Retención automática

Una tarea purga lo vencido según los `RETENTION_*_DAYS`: la primera vez un minuto después de arrancar y luego cada
`RETENTION_JOB_INTERVAL_MINUTES` (por defecto, una vez al día). Se desactiva con `RETENTION_JOB_ENABLED=false` y se
puede ejecutar a mano:

```bash
npm run retention:run
```

Los plazos son configurables mientras se confirman con asesoría legal (ver `05_Base_de_Datos/README.md`, sección 5).

## Exportar especificación OpenAPI

Genera y actualiza `02_Documentacion/openapi.yaml` directamente desde el código:

```bash
npm run openapi
```

## Calidad y pruebas

- Verificar lint y tipado:

```bash
npm run lint
npm run build
```

- Pruebas unitarias:

```bash
npm test
```

- Pruebas end-to-end contra `db-test` en Docker:

```bash
docker compose up -d db-test
npm run test:e2e
```
