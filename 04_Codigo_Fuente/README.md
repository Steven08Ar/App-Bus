# Código fuente

Aquí irá el código, en una carpeta por componente. Se crean cuando se decida la arquitectura:

| Carpeta | Contenido |
| --- | --- |
| `backend/` | API y servicio de tiempo real (único para todas las plataformas) |
| `web/` | Web de pasajeros y panel de administración |
| `android/` | App de Android |
| `ios/` | App de iOS |
| `mapas/` | Generación y estilos del mapa propio, rutas y paradas (GeoJSON) |

Cada componente tendrá su propio README, sus pruebas y su archivo de variables de entorno de ejemplo (`.env.example`).
