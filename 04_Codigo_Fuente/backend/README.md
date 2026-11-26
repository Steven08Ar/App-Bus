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
- Documentación interactiva OpenAPI: `GET /api/docs`
- WebSocket estándar: `/ws` (autenticado por cabecera `Authorization: Bearer <token>` en clientes nativos o primer mensaje `{ "type": "auth", "data": { "accessToken": "<token>" } }` dentro de 5 s en navegadores; nunca en URL).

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
