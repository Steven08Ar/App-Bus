# Seguridad

## Principios
- **Autenticación obligatoria** para ver la ubicación en tiempo real (a confirmar con el dueño del proyecto).
- **Permisos por ruta y por rol**: pasajero, conductor y administrador.
- La ubicación de **personas** (conductores y pasajeros) se trata como dato personal: mínimo necesario, acceso restringido.
- Comunicación siempre cifrada (HTTPS y conexiones seguras).
- **Secretos** (claves, tokens, certificados de firma) fuera del repositorio: variables de entorno y un gestor de secretos.
- Dependencias revisadas y actualizadas; inventario de componentes (SBOM) en cada versión.
- Registros sin datos personales innecesarios.

## Riesgos a vigilar
| Riesgo | Mitigación prevista |
| --- | --- |
| Alguien suplanta al bus enviando posiciones falsas | Autenticar cada dispositivo del bus |
| Filtración de ubicaciones de personas | Cifrado, permisos y retención limitada |
| Abuso de la API (muchas peticiones) | Límite de peticiones |
| Pérdida de datos | Copias de seguridad (ver 12_Mantenimiento) |

## Auditoría
Antes de publicar: revisión de seguridad y registro de hallazgos y correcciones en esta carpeta.
