# Mapa propio de App Bus (Bucaramanga y área metropolitana)

Infraestructura cartográfica propia basada en datos abiertos de **OpenStreetMap**, empaquetada en formato **PMTiles** mediante **Planetiler** y visualizada con **MapLibre** en web, Android e iOS, sin depender de Google Maps ni proveedores comerciales de teselas.

---

## 1. Requisitos

- **Java 21 o superior** (comprobado con OpenJDK 25) para ejecutar Planetiler.
- **Node.js 22 o superior** (comprobado con Node v26.7.0) y **npm** para los scripts de generación, descarga de fuentes/iconos y servidor local.
- Conexión a internet para descargar el extracto de OpenStreetMap (Geofabrik) y los recursos iniciales en la primera generación.

---

## 2. Instalación y generación del mapa

Desde la carpeta `04_Codigo_Fuente/mapas/`:

```bash
# 1. Instalar dependencias locales (maplibre-gl y pmtiles)
npm install

# 2. Descargar fuentes (Noto Sans PBF) y sprites locales
npm run descargar-assets

# 3. Descargar Colombia OSM (Geofabrik), recortar al área metropolitana y generar PMTiles
npm run generar
```

### ¿Qué hace `npm run generar`?
1. Descarga `planetiler.jar` (`v0.10.2`) si no existe en `descargas/`.
2. Descarga el extracto de Colombia desde Geofabrik (`https://download.geofabrik.de/south-america/colombia-latest.osm.pbf`).
3. Ejecuta Planetiler recortando directamente al recuadro del área metropolitana de Bucaramanga (Bucaramanga, Floridablanca, Girón y Piedecuesta):
   - **Recuadro (`--bounds`):** `-73.35,6.85,-72.95,7.35` (coincide con la envolvente geográfica del backend).
   - **Niveles de zoom:** `0` a `14`.
4. Genera el archivo vectorial `descargas/amb.pmtiles` (ignorado por git).

### Tamaño y tiempos medidos (referencia real)

| Etapa / Archivo | Medición real |
| --- | --- |
| Descarga `colombia-latest.osm.pbf` (319,84 MB) | 3 min 23,2 s |
| Generación Planetiler (`amb.pmtiles`, incluye descarga inicial de fuentes auxiliares) | 3 min 34,9 s |
| Tiempo total en primera ejecución | 6 min 58,3 s |
| **Tamaño final de `descargas/amb.pmtiles`** | **4,97 MB** (`5.208.823 bytes`, 637 teselas, 366.823 elementos) |

*(Las descargas pesadas quedan en caché dentro de `descargas/`, por lo que regenerar el mapa reutilizando fuentes tarda ~1 min 20 s).*

---

## 3. Cómo actualizar los datos de OpenStreetMap

Para actualizar la cartografía con los últimos cambios publicados en OpenStreetMap:

```bash
npm run generar -- --refrescar
```

El flag `--refrescar` fuerza una nueva descarga de `colombia-latest.osm.pbf` desde Geofabrik y regenera `descargas/amb.pmtiles` sobrescribiendo el archivo anterior (`--force=true`).

---

## 4. Servidor local de desarrollo (puerto 8080)

Para levantar el servidor HTTP local con soporte de peticiones por rango (`Range` / HTTP `206 Partial Content`) y CORS para el frontend web (`http://localhost:5173`) y el emulador Android:

```bash
npm run servir
```

### Visor web de prueba
Abre en el navegador:
- `http://localhost:8080/`

La página de prueba carga **MapLibre GL JS**, alterna entre los estilos **claro** y **oscuro**, permite alternar entre **PMTiles (`Range`)** y **teselas `{z}/{x}/{y}`**, y dibuja encima las rutas y paradas ficticias de `04_Codigo_Fuente/simulador/datos/`.

### URLs de los estilos y recursos

El servidor reescribe dinámicamente la URL base dentro de los JSON de estilo según la cabecera `Host` recibida, de modo que funcionan sin cambios tanto en navegador web como en emulador Android:

| Cliente | Estilo Claro | Estilo Oscuro |
| --- | --- | --- |
| **Web (navegador local)** | `http://localhost:8080/estilos/claro.json` | `http://localhost:8080/estilos/oscuro.json` |
| **Emulador Android (`10.0.2.2`)** | `http://10.0.2.2:8080/estilos/claro.json` | `http://10.0.2.2:8080/estilos/oscuro.json` |
| **Modo alternativo `{z}/{x}/{y}` (web)** | `http://localhost:8080/estilos/claro.json?modo=zxy` | `http://localhost:8080/estilos/oscuro.json?modo=zxy` |
| **Modo alternativo `{z}/{x}/{y}` (Android)** | `http://10.0.2.2:8080/estilos/claro.json?modo=zxy` | `http://10.0.2.2:8080/estilos/oscuro.json?modo=zxy` |

- **Archivo PMTiles directo (HTTP Range):** `http://localhost:8080/amb.pmtiles` (o `http://10.0.2.2:8080/amb.pmtiles`).
- **Teselas MVT individuales:** `http://localhost:8080/tiles/{z}/{x}/{y}.mvt`.

---

## 4.1 Estilo del mapa (claro y oscuro)
Los estilos `estilos/claro.json` y `estilos/oscuro.json` se generan con `npm run estilos`
(`scripts/generar-estilos.mjs`), desde una sola lista de capas con una paleta por tema. No se editan a mano.

- **Claro:**
  - fondo crema cálido y calles blancas con borde suave;
  - autopistas en gris medio;
  - parques en verde, zonas comerciales en beige y agua celeste.
- **Oscuro:**
  - fondo azul pizarra y calles en azul grisáceo claro;
  - parques en verde azulado y agua en azul profundo.
- **En los dos temas:**
  - edificios desde el zoom 15;
  - sin límites administrativos.
- **Nombres en mayúsculas espaciadas:** la ciudad en la vista general; barrios desde el zoom 13; avenidas desde el 13
  y calles desde el 14,5; universidades, hospitales y parques desde el 15. Así destacan las rutas, las paradas y los
  buses que dibujan la web y las apps encima.
- **Lo que se conserva del estilo anterior:** fuentes, tipografías, sprites y la atribución
  `© OpenStreetMap contributors`, que es obligatoria (ODbL) y no se puede quitar.
- **Para cambiar colores:** se editan las paletas del script y se ejecuta de nuevo `npm run estilos`.

## 5. Compatibilidad de PMTiles en Web, Android e iOS

- **Web (`maplibre-gl` `6.20.0`):** No interpreta `pmtiles://` de forma aislada sin el protocolo JS; se registra `Protocol` de la librería oficial `pmtiles` (`4.5.0`) mediante `maplibregl.addProtocol('pmtiles', protocol.tile)` y consume `/amb.pmtiles` mediante peticiones HTTP `Range` (`206 Partial Content`).
- **Android (`MapLibre Native >= 11.7.0`):** Soporta `pmtiles://` de forma nativa (tanto remoto `pmtiles://http://10.0.2.2:8080/amb.pmtiles` con HTTP `Range`, como empaquetado local `pmtiles://file:///...`). Requiere URLs absolutas en el estilo JSON (resuelto automáticamente por el servidor).
- **iOS (`MapLibre Native >= 6.10.0`):** Soporta `pmtiles://` de forma nativa con las mismas reglas de URL absoluta o ruta de archivo local.
- **Salida alternativa `{z}/{x}/{y}`:** Si en algún entorno restringido o versión anterior no se desea usar `pmtiles://` ni peticiones `Range`, el servidor expone `/tiles/{z}/{x}/{y}.mvt` y los estilos con `?modo=zxy`.

---

## 6. Licencias y atribución

- **Datos cartográficos:** OpenStreetMap (`ODbL 1.0`). Todos los estilos incluyen la atribución obligatoria `"© OpenStreetMap contributors"` en la fuente vectorial.
- **Esquema de capas (OpenMapTiles):** `CC-BY 4.0`.
- **Fuentes (`Noto Sans Regular`, `Medium`, `Italic`):** `SIL OFL 1.1` (alojadas localmente mediante `npm run descargar-assets`).
- **Sprites (`light` / `dark`):** `MIT` (derivados de `tangrams/icons`).
- **Planetiler:** `Apache-2.0`; **MapLibre GL JS / `pmtiles`:** `BSD-3-Clause`; **MapLibre Native:** `BSD-2-Clause`.

*(Ver detalle completo en `08_Legal/LICENCIAS_Y_ATRIBUCIONES.md`).*
