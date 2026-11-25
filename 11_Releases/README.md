# Releases

Aquí se guardan localmente las versiones compiladas:

| Plataforma | Archivos |
| --- | --- |
| Android | `.aab` (tienda) y `.apk` (pruebas) |
| iOS | `.ipa` y `.xcarchive` |
| Web | Build de producción o imagen de contenedor |
| Backend | Build o imagen de contenedor |
| Base de datos | Migraciones y respaldo inicial |

Los binarios **no se suben a git** (están en el `.gitignore`). Cada versión se registra en `CHANGELOG.md`.
Los certificados de firma y las claves privadas nunca se guardan aquí ni en el repositorio.
