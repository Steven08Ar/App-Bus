# Datos ficticios de rutas, paradas y buses

> **AVISO IMPORTANTE:** Todos los datos de esta carpeta **son inventados** exclusivamente para desarrollo y pruebas del simulador. No representan recorridos reales, paraderos oficiales, horarios, vehículos reales ni información de personas reales.

## Contenido

| Archivo | Descripción |
| --- | --- |
| `ruta-norte.geojson` | Ruta ficticia `R-FICT-01` (Circuito Norte Ficticio) con 1 `LineString` y 7 paradas `Point`. |
| `ruta-floridablanca-piedecuesta.geojson` | Ruta ficticia `R-FICT-02` (Corredor Sur Metropolitano Ficticio) con 1 `LineString` y 8 paradas `Point`. |
| `ruta-giron.geojson` | Ruta ficticia `R-FICT-03` (Enlace Occidente Girón Ficticio) con 1 `LineString` y 7 paradas `Point`. |
| `buses.json` | 3 buses ficticios (`TST-001`, `TST-002`, `TST-003`) asignados a las rutas anteriores. |

## Convenciones

- Las coordenadas de los archivos GeoJSON están en formato `[longitud, latitud]` dentro del área metropolitana de Bucaramanga (Bucaramanga, Floridablanca, Girón y Piedecuesta) únicamente como referencia geográfica aproximada.
- Todos los identificadores usan formato UUID ficticio y los vehículos llevan placas sintéticas `TST-001` a `TST-003`.
- Cada parada incluye `orden` y `tiempoEsperaSegundos` para probar la detención temporal del simulador.
