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
