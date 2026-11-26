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

2. Aplicar las migraciones SQL versionadas (incluye la extensión `postgis`):

```bash
npm run db:migrate
```

3. Crear o actualizar el administrador inicial usando las variables `ADMIN_EMAIL`, `ADMIN_PASSWORD` y `ADMIN_NAME` del archivo `.env`:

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
- Salud del servicio y base de datos: `GET /api/v1/health`
- Autenticación y perfil: `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `POST /api/v1/auth/refresh`, `POST /api/v1/auth/logout`, `GET /api/v1/me`, `PATCH /api/v1/me`
- Documentación interactiva OpenAPI: `GET /api/docs`
- WebSocket estándar: `/ws` (autenticado mediante header `Authorization: Bearer <token>` o parámetro `?token=<token>`)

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
