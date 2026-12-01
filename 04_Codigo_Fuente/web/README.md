# App Bus web

Aplicación estática de transporte universitario con React, Vite y TypeScript. El mapa de pasajeros y el panel de administración comparten el mismo backend.

## Desarrollo local

Desde `04_Codigo_Fuente/web`, con Node.js compatible con Vite 8:

```powershell
npm ci
Copy-Item .env.example .env.local
npm run dev
```

La web escucha en `http://localhost:5180`. Para la integración local, configura el backend con `PORT=3001`, PostgreSQL/PostGIS en `127.0.0.1:5441` y `CORS_ORIGINS=http://localhost:5180`. Sigue el [README del backend](../backend/README.md) para migrar y sembrar el primer administrador. Para datos ficticios y movimiento de buses, usa `npm run sembrar` y `npm run sembrar -- --simular --modo ws` desde el simulador con su URL apuntando al puerto 3001 y credenciales de prueba en el entorno.

| Variable de compilación | Uso |
| --- | --- |
| `VITE_API_ORIGIN` | Origen de la API y de `/ws`. Desarrollo usa el puerto 3001 y producción usa el origen de la web si se omite. |
| `VITE_MAP_STYLE_URL` | Origen del estilo propio. `{theme}` se reemplaza por `claro` u `oscuro`. |
| `VITE_TELEMETRY_STALE_SECONDS` | Umbral de antigüedad en segundos para posiciones recibidas por WebSocket. Debe coincidir con `TELEMETRY_STALE_SECONDS` en la API. |

Los borradores en `src/legal` son copias literales de los documentos legales del repositorio. El registro obtiene la versión vigente de `GET /api/v1/privacy/policy-version` y el perfil recibe esa versión en `GET /api/v1/me/consents`. En el perfil de operador, el formulario de ubicación usa `busLocationConsentVersion` cuando lo publica la API. Al publicar una nueva versión, coordina el texto incluido en cada cliente con las versiones configuradas en la API. Las casillas de aceptación empiezan desmarcadas.

## Mapa

MapLibre GL JS registra el protocolo oficial `pmtiles://`. El estilo local de desarrollo se busca en `http://localhost:8080/estilos/claro.json` u `oscuro.json`. Cuando el estilo falta, el mapa dibuja rutas, paradas y buses sobre un fondo neutro. Las solicitudes de recursos del mapa se restringen al origen del estilo configurado. Sirve el estilo, teselas, fuentes y sprites desde ese origen, con CORS y solicitudes de rango para PMTiles. La atribución visible enlaza a OpenStreetMap. [Integración oficial de PMTiles](https://docs.protomaps.com/pmtiles/maplibre) · [Licencia de PMTiles](https://github.com/protomaps/PMTiles/blob/main/LICENSE) · [Atribución y licencia ODbL](https://www.openstreetmap.org/copyright)

La vista en vivo se suscribe a una ruta a la vez. Usa una consulta REST inicial, el WebSocket para novedades y consultas periódicas para reconciliar el estado. Los editores de paradas y rutas ofrecen coordenadas como alternativa al clic en el mapa.

El mapa de pasajeros y la sección Seguimiento del panel resaltan el tramo activo y animan la posición sobre el trazado. El seguimiento de cámara se cancela al mover el mapa. La preferencia de reducir movimiento desactiva el pulso y las flechas y aplica cada posición al instante. Si la API omite el progreso de las paradas o del bus, la web proyecta esas coordenadas sobre la ruta.

## Sesión y seguridad

El token de acceso solo vive en memoria. El token de refresco se rota y se conserva en `sessionStorage` para restaurar la sesión al recargar. Cualquier JavaScript del mismo origen puede acceder a ese almacenamiento si se produce un XSS. Duplicar una pestaña también puede copiar el token y provocar la detección de reutilización del backend. Una cookie de refresco `HttpOnly; Secure; SameSite` evita la lectura directa desde JavaScript y requiere cambios en el backend para emisión, renovación, revocación, CORS con credenciales y protección CSRF.

Las peticiones HTTP llevan el token de acceso en la cabecera Bearer. En WebSocket, el primer mensaje es `auth` y las renovaciones usan `auth.refresh`. La aplicación espera el `Retry-After` que pueda leer en un 429 del QR y usa 60 segundos de espera cuando la cabecera no está disponible. En despliegues de orígenes separados, `Access-Control-Expose-Headers: Retry-After` permite usar el plazo exacto.

### CSP recomendada para producción

Entrega esta política como cabecera HTTP del alojamiento estático. Sustituye los orígenes de ejemplo por los hosts HTTPS/WSS autorizados. Los workers de MapLibre usan `blob:` y las imágenes de QR usan `data:`.

```text
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob: https://mapas.ejemplo.invalid; connect-src 'self' https://api.ejemplo.invalid wss://api.ejemplo.invalid https://mapas.ejemplo.invalid; worker-src 'self' blob:; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'
Referrer-Policy: no-referrer
X-Content-Type-Options: nosniff
```

## Calidad

```powershell
npm run lint
npm run build
npm test
```

### Pruebas en navegador

La suite usa Chromium, el backend en `localhost:3001`, la web en `localhost:5180` y PostGIS en `5441`. Usa una base desechable y los datos ficticios del simulador. Configura `CORS_ORIGINS=http://localhost:5180` en el backend. Configura `VITE_API_ORIGIN=http://localhost:3001` y `VITE_MAP_STYLE_URL=/mapa-de-pruebas/estilo.json` antes de iniciar Vite o compilar una vista previa para verificar el mapa neutro con sus capas en vivo.

1. Migra la base y siembra un administrador. Exporta `SEED_ADMIN_EMAIL` y `SEED_ADMIN_PASSWORD` desde tu archivo de entorno local ignorado.
2. Ejecuta `npm run sembrar -- --url http://localhost:3001` en el simulador con `SEMBRAR_ADMIN_EMAIL` y `SEMBRAR_ADMIN_PASSWORD` del administrador ficticio. Asigna una clave de prueba común a los tres operadores en la base aislada. Exporta esa clave como `SEMBRAR_CLAVE_BUS` en el simulador y en la terminal que ejecute la suite.
3. Deja la simulación activa con `npm run sembrar -- --url http://localhost:3001 --simular --modo ws` mientras corre la suite.
4. En ese entorno local de pruebas, configura `THROTTLE_LOGIN_LIMIT=100`, `THROTTLE_REGISTER_LIMIT=100` y `THROTTLE_POLICY_VERSION_LIMIT=100` en la API para que las ejecuciones seguidas no agoten la cuota compartida. Conserva el límite QR de seis emisiones por usuario y minuto.

```powershell
$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path (Get-Location) '.browsers'
npx playwright install chromium
npm run test:e2e
```

Las capturas quedan en `test-results/`, excluido de git. La suite verifica el flujo de pasajeros, el panel, la espera del QR, el teclado, el foco y los hallazgos automáticos de contraste en claro y oscuro.

Publica el directorio `dist/` con alojamiento estático. Sirve los índices de directorio para que `/privacidad` y `/soporte` sean URL públicas, con o sin redirección a la barra final. Las pantallas autenticadas usan el fragmento de URL. El bundle del mapa se carga al abrirlo.

## Dependencias verificadas con npm

| Dependencia | Versión | Licencia |
| --- | --- | --- |
| React y React DOM | 19.3.1 | MIT |
| MapLibre GL JS | 6.20.0 | BSD-3-Clause |
| PMTiles | 4.5.0 | BSD-3-Clause |
| qrcode | 1.5.4 | MIT |
| Vite | 8.4.0 | MIT |
| @vitejs/plugin-react | 6.3.0 | MIT |
| TypeScript | 6.0.2 | Apache-2.0 |
| Vitest | 5.1.2 | MIT |
| @playwright/test | 1.65.1 | Apache-2.0 |
| @axe-core/playwright | 4.14.1 | MPL-2.0 |
| jsdom | 31.0.1 | MIT |
| @testing-library/react | 16.3.3 | MIT |
| @testing-library/dom | 10.4.2 | MIT |
| @types/react | 19.3.3 | MIT |
| @types/react-dom | 19.3.0 | MIT |
| @types/qrcode | 1.5.6 | MIT |
| ESLint | 10.16.0 | MIT |
| @eslint/js | 10.0.1 | MIT |
| typescript-eslint | 8.74.0 | MIT |
| eslint-plugin-react-hooks | 7.1.1 | MIT |
| globals | 17.14.0 | MIT |
