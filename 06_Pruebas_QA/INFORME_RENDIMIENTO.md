# Informe de Rendimiento y Pruebas de Carga (CP-RNF-01)

Este documento registra los resultados de las pruebas de rendimiento y capacidad de carga sobre el backend único de App Bus, evaluando la concurrencia en la capa WebSocket (`/ws`) y la propagación de eventos de telemetría en tiempo real (`bus.position.updated`) bajo condiciones de uso simultáneo creciente (100, 250 y 500 clientes).

---

## 1. Entorno y equipo de pruebas

- **Sistema operativo:** Windows 11 Enterprise (x64).
- **Entorno de ejecución:** Node.js v26.7.0, NestJS 12.0.1, Express, `@nestjs/platform-ws` (WebSocket estándar).
- **Base de datos:** Contenedor Docker PostGIS (`postgis/postgis:17-3.7-alpine`) sobre tmpfs en memoria (`/var/lib/postgresql/data`), puerto 5438.
- **Backend:** Proceso local en puerto 3200 con conexión directa a PostGIS.
- **Generador de carga:** Simulador propio del proyecto (`04_Codigo_Fuente/simulador/`) en modo WebSocket:
  - 3 buses universitarios ficticios emitiendo posiciones cinemáticas cada 3.000 ms (`TST-001`, `TST-002`, `TST-003`).
  - Clientes de prueba con perfil `USUARIO` suscribiéndose a la ruta `Circuito Norte Ficticio` (`R-FICT-01`).

---

## 2. Configuración y mitigación de límites de peticiones

Para permitir el inicio masivo y autenticación simultánea de hasta 500 clientes sin inducir falsos negativos por limitación de tasa (rate limiting HTTP 429), se ajustaron las variables de entorno de limitación de peticiones en la configuración local de ejecución del backend:

- `THROTTLE_LIMIT=500000` (límite general para evitar rechazos en ráfaga).
- `THROTTLE_LOGIN_LIMIT=50000` (límite para login masivo de clientes).
- `THROTTLE_REGISTER_LIMIT=50000`
- `THROTTLE_REFRESH_LIMIT=50000`
- `BUS_LOCATION_CONSENT_VERSION=0.1.0-borrador`
- `PRIVACY_POLICY_VERSION=0.1.0-borrador`

Los clientes utilizaron cuentas sintéticas con dominios reservados para pruebas (`@ejemplo.invalid` y `@universidad.invalid`) y autenticación previa mediante Bearer JWT con rotación y suscripción formal por WebSocket (`auth` -> `auth.ok` -> `route.subscribe`).

---

## 3. Resultados de las pruebas de carga

Se ejecutaron tres tandas escalonadas de 120 segundos de duración activa cada una, midiendo la latencia de entrega de cada evento `bus.position.updated` (calculada como la diferencia entre `lastPositionAt` y el instante de recepción en el cliente) y el consumo de recursos del proceso del backend:

| Métrica | Tanda 1 (100 clientes) | Tanda 2 (250 clientes) | Tanda 3 (500 clientes) |
| --- | :---: | :---: | :---: |
| **Duración de la prueba** | 120,13 s | 120,14 s | 120,17 s |
| **Tiempo de rampa (apertura)** | 10 s (101 ms/cliente) | 15 s (60 ms/cliente) | 20 s (40 ms/cliente) |
| **Conexiones intentadas** | 100 | 250 | 500 |
| **Conexiones exitosas** | 100 (100 %) | 250 (100 %) | 500 (100 %) |
| **Conexiones fallidas / rechazos** | 0 (0 %) | 0 (0 %) | 0 (0 %) |
| **Desconexiones inesperadas** | 0 | 0 | 0 |
| **Mensajes totales entregados** | 3.853 | 9.266 | 17.876 |
| **Promedio mensajes / cliente** | 38,53 | 37,06 | 35,75 |
| **Latencia mínima** | 12,00 ms | 12,00 ms | 12,00 ms |
| **Latencia promedio** | 18,18 ms | 19,68 ms | 21,72 ms |
| **Latencia p50 (mediana)** | 17,00 ms | 19,00 ms | 21,00 ms |
| **Latencia p95** | 28,00 ms | 29,00 ms | 30,00 ms |
| **Latencia p99** | 33,00 ms | 35,00 ms | 37,00 ms |
| **Latencia máxima** | 35,00 ms | 57,00 ms | 55,00 ms |
| **Memoria backend (Working Set)** | ~130,6 MB | ~131,4 MB | ~138,0 MB |
| **CPU acumulada proceso backend** | ~5,2 s | ~7,0 s | ~9,7 s |

---

## 4. Análisis de rendimiento y tendencias

1. **Estabilidad en latencia de propagación:**
   - La latencia percentil 50 (`p50`) se mantuvo entre **17 ms y 21 ms** a través de todas las escalas.
   - El percentil 95 (`p95`) mostró una estabilidad destacable, situándose en **30 ms** incluso con 500 clientes conectados y 3 buses activos transmitiendo.
   - La latencia máxima absoluta registrada fue de **57 ms**, ubicándose muy por debajo de los umbrales de experiencia interactiva en mapa (generalmente fijados en < 1.000 ms o < 2.000 ms).
2. **Eficiencia en memoria y CPU:**
   - El consumo de memoria del proceso del backend creció de forma moderada y predecible: de 126 MB en reposo a 130,6 MB con 100 clientes, 131,4 MB con 250 clientes y 138,0 MB con 500 clientes (+12 MB de incremento neto bajo carga pico).
   - El procesador del backend presentó baja carga relativa en todo momento, evidenciando un manejo eficiente del bucle de eventos (`libuv` y `ws`).
3. **Cero pérdidas de conexión:**
   - En ninguna de las 3 fases se registraron fallos de autenticación, desconexiones forzadas por socket roto ni mensajes perdidos. Todos los clientes suscritos recibieron sus tramas de manera continua y ordenada.

---

## 5. Cuellos de botella potenciales y recomendaciones

1. **Gestión de salas y canal de difusión (broadcast):**
   - Actualmente, la difusión de eventos WebSocket se gestiona mediante el registro en memoria de sesiones (`WsSessionRegistry`) y canales por ruta (`RouteEvents`). Al operar en una única instancia, el desempeño es óptimo. Sin embargo, en un despliegue multi-nodo o escalado horizontal, se requerirá un adaptador de publicación/suscripción compartido (por ejemplo Redis Pub/Sub o pg_notify) para propagar eventos entre distintas instancias de WebSocket.
2. **Límites de conexión en proxy reverso:**
   - En un entorno de producción detrás de Nginx o un balanceador de carga, es indispensable configurar adecuadamente `worker_connections`, el soporte de upgrade de cabeceras HTTP (`Upgrade` y `Connection`) y `proxy_read_timeout` para evitar cierres prematuros de WebSockets inactivos.
3. **Escalonamiento de aperturas en ráfagas de inicio de clase:**
   - En picos de demanda reales (por ejemplo, salida masiva de estudiantes a las horas pico universitarias), cientos de dispositivos abrirán la app casi al mismo tiempo. Se recomienda conservar en los clientes móviles un intervalo de reconexión con retroceso exponencial (*exponential backoff*) y fluctuación (*jitter*) para suavizar la ráfaga de conexiones al servidor.
