# App Bus

Aplicación **web y móvil** para seguir en tiempo real la ubicación de un **bus universitario** (paradas, recorrido y
llegada estimada) en el área metropolitana de Bucaramanga.

- **Mapa propio**, sin depender de Google Maps ni de otros proveedores de pago.
- **Diseño nativo para cada plataforma**: la app de Android se diseña como una app de Android y la de iOS como una de iOS.
- **Un solo backend** compartido por Android, iOS y la web.
- Proyecto **no comercial**, con protección de los datos personales desde el diseño.

## Perfiles

| Perfil | Qué hace |
| --- | --- |
| **Usuario** | Ve la ubicación, las paradas y las rutas de los diferentes buses, y presenta su código QR al subir al bus. |
| **Administrador** | Administra todo: rutas, paradas, buses, usuarios, roles y la configuración general. |
| **Bus** | Escanea el QR de los estudiantes que suben al bus para el registro de abordaje. |

> **Estado: definición.** Todavía no hay código ni arquitectura decidida.

## Estructura

| Carpeta | Contenido |
| --- | --- |
| `01_Gestion/` | Alcance y cronograma |
| `02_Documentacion/` | Requerimientos, arquitectura, API y manuales |
| `03_Diseno/` | Sistema de diseño, identidad visual y prototipos |
| `04_Codigo_Fuente/` | Backend, web, Android, iOS y mapas |
| `05_Base_de_Datos/` | Modelo y migraciones |
| `06_Pruebas_QA/` | Plan de pruebas e informes |
| `07_Seguridad/` | Seguridad y auditorías |
| `08_Legal/` | Privacidad, términos de uso, licencias y atribuciones |
| `09_Infraestructura/` | Servidores, dominio, entornos y despliegue |
| `10_Publicacion/` | Material para Google Play y App Store |
| `11_Releases/` | Versiones compiladas (no se suben a git) |
| `12_Mantenimiento/` | Mantenimiento, soporte y recuperación |

Los documentos marcados como **borrador** deben revisarse antes de publicarse, sobre todo los de `08_Legal/`.

---

## Levantar el entorno completo con Docker Compose

En la raíz del repositorio existe un `compose.yaml` de desarrollo para levantar la base de datos (`db`), aplicar migraciones y semilla (`migraciones`), el backend (`backend`), el servidor de mapa propio (`mapas`) y la aplicación web (`web`) con un solo comando:

```powershell
# 1. Copiar variables de entorno locales (nunca subir .env a git)
Copy-Item .env.ejemplo .env

# 2. (Opcional para ver mapa con teselas) Generar amb.pmtiles en 04_Codigo_Fuente/mapas/
# Ver instrucciones en 04_Codigo_Fuente/mapas/README.md

# 3. Construir y levantar todos los servicios
docker compose up -d --build --wait
```

- **Web:** `http://localhost:5173` (ajustable con `WEB_PORT`).
- **API / Swagger:** `http://localhost:3000/api/v1/health` y `/api/docs` (ajustable con `API_PORT`).
- **Mapas propios:** `http://localhost:8080/` (ajustable con `MAPAS_PORT`).
- **Simulador opcional:** `docker compose --profile simulador up -d` para sembrar rutas/paradas ficticias y simular buses en tiempo real.
- **Apagar:** `docker compose down` (añade `-v` para borrar los datos locales de PostgreSQL).

## Integración continua (GitHub Actions)

Los flujos de verificación automática están en `.github/workflows/`, separados por área (`backend.yml`, `web.yml`, `simulador.yml`, `mapas.yml` y `android.yml`) con filtros de rutas (`paths`) y permisos mínimos (`contents: read`).

