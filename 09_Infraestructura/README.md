# Infraestructura

> Por decidir. Aquí se documenta la configuración y el despliegue.

| Recurso | Finalidad | Estado |
| --- | --- | --- |
| Servidor o nube | Alojar backend, mapa y base de datos | Pendiente |
| Dominio propio | Identidad digital del servicio | Pendiente |
| Certificado HTTPS | Conexiones seguras | Pendiente |
| Base de datos | Almacenamiento persistente | Pendiente |
| Servicio de mapas propio | Entregar el mapa sin proveedores de pago | Pendiente |
| Correo de soporte | Soporte y solicitudes de privacidad | Pendiente |
| Monitoreo y alertas | Detectar caídas y errores | Pendiente |

## Entornos
- **Desarrollo:** el de cada programador.
- **Pruebas previas (staging):** copia del entorno real para verificar antes de publicar.
- **Producción:** el sistema que usa la comunidad.

Archivos de contenedores (`Dockerfile`, `compose.yaml`) y automatización (`.github/workflows/`) se añaden cuando se decida la tecnología.
