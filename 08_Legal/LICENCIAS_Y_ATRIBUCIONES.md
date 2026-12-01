# Licencias y atribuciones (borrador)

> **BORRADOR.** Documento sujeto a revisión humana y asesoría legal antes de publicar o distribuir cualquier versión.
> **Mantenimiento obligatorio:** este inventario debe actualizarse cada vez que se añadan, eliminen o cambien dependencias, imágenes de contenedor, fuentes, iconos o servicios cartográficos.

---

## 1. Datos geográficos, base de datos, infraestructura y código propio

| Componente | Versión / Referencia | Licencia comprobada | Uso | Obligación y estado |
| --- | --- | --- | --- | --- |
| **Datos de OpenStreetMap** | Cartografía del área metropolitana de Bucaramanga | `ODbL 1.0` | Producción y pruebas (si se elige mapa propio) | **⚠️ ALERTA (no permisiva / copyleft de base de datos):** exige **atribución visible** (`"© OpenStreetMap contributors"`) en el mapa y obliga a compartir bajo `ODbL` cualquier base de datos derivada que se publique o redistribuya. *Verificar obligaciones con asesoría legal antes de publicar teselas o recortes propios.* |
| **PostgreSQL** | `17.12` (comprobado en imagen `postgis/postgis:17-3.7-alpine`) | `PostgreSQL` | Producción y desarrollo (motor de BD) | Licencia permisiva tipo MIT/BSD: conservar el aviso de copyright y la licencia `PostgreSQL` en caso de redistribución de binarios o código fuente. |
| **PostGIS** | `3.7.0` (comprobado en `/usr/local/share/postgresql/contrib/postgis-3.7/postgis.sql` y repositorio oficial) | `GPL-2.0-or-later` | Producción y desarrollo (extensión geoespacial en BD) | **⚠️ ALERTA (no permisiva / copyleft fuerte):** ejecutar consultas SQL desde el backend mediante el driver `pg` (`MIT`) no contagia la licencia al código del backend, pero cualquier modificación a PostGIS o redistribución del binario/imagen obliga a entregar el código correspondiente bajo `GPL-2.0-or-later`. *Verificar con asesoría legal si se distribuyen contenedores o instaladores a terceros.* |
| **Imagen Docker `postgis/postgis`** | `postgis/postgis:17-3.7-alpine` (`04_Codigo_Fuente/backend/compose.yaml`) | Scripts de construcción `MIT` (`postgis/docker-postgis`); contenido mixto con `PostgreSQL`, `GPL-2.0-or-later` (`PostGIS`), `LGPL-2.1-or-later` (`geos 3.14.1`), `MIT` (`proj 9.8.1`, `gdal 3.13.3`) | Desarrollo, pruebas E2E y despliegue en contenedor | **⚠️ ALERTA (empaqueta componentes `GPL-2.0-or-later` y `LGPL-2.1-or-later`):** usarla como servicio interno en servidor propio no obliga a liberar el código del backend, pero redistribuir o publicar imágenes derivadas exige cumplir los avisos, código fuente u oferta escrita aplicables a `GPL-2.0-or-later` y `LGPL-2.1-or-later`. |
| **Fuentes tipográficas del mapa (`Noto Sans Regular/Medium/Italic` PBF)** | `protomaps/basemaps-assets` (`fonts/`) | `SIL OFL 1.1` (comprobado en `fonts/OFL.txt`) | Mapa propio (glyphs vectoriales) | Licencia libre para fuentes tipográficas: permite uso, modificación y redistribución embebida en la app o servidor de mapas; prohíbe vender las fuentes aisladas y exige conservar el aviso de licencia `OFL.txt`. |
| **Iconos / sprites del mapa (`light` y `dark`)** | `protomaps/basemaps-assets` (`sprites/v4/`, derivados de `tangrams/icons`) | `MIT` (comprobado en `README.md` y `tangrams/icons`) | Mapa propio (iconografía de estilo) | Licencia permisiva: conservar aviso de copyright y licencia `MIT` en redistribuciones. |
| **Fuentes tipográficas e iconos de interfaz (apps)** | Por incorporar | Por comprobar | Interfaz (web, Android, iOS) | Regla: no se incorporan fuentes, iconos ni imágenes de terceros sin comprobar y anotar su licencia en este archivo. |
| **Código propio del proyecto (este repositorio)** | `App Bus` (`private: true`, `"license": "UNLICENSED"` en `package.json`) | **Por decidir** | Todo el repositorio | Pendiente de decisión del dueño: elegir una licencia (o mantenerlo propietario/sin licencia abierta) y crear el archivo `LICENSE` en la raíz si corresponde. |

---

## 2. Dependencias directas del Backend (`04_Codigo_Fuente/backend/package.json`)

Licencias comprobadas directamente en el `package.json` instalado dentro de `node_modules` de `04_Codigo_Fuente/backend/` (total: **19** dependencias de producción y **28** de solo desarrollo; todas permisivas).

| Paquete | Versión declarada | Versión instalada verificada | Licencia comprobada | Uso | Obligación |
| --- | --- | --- | --- | --- | --- |
| `@nestjs/common` | `^12.0.1` | `12.6.2` | `MIT` | Producción | Conservar aviso de copyright y licencia `MIT` en redistribuciones / SBOM. |
| `@nestjs/config` | `^12.1.1` | `12.1.1` | `MIT` | Producción | Conservar aviso de copyright y licencia `MIT` en redistribuciones / SBOM. |
| `@nestjs/core` | `^12.0.1` | `12.6.2` | `MIT` | Producción | Conservar aviso de copyright y licencia `MIT` en redistribuciones / SBOM. |
| `@nestjs/jwt` | `^12.0.5` | `12.0.5` | `MIT` | Producción | Conservar aviso de copyright y licencia `MIT` en redistribuciones / SBOM. |
| `@nestjs/platform-express` | `^12.0.1` | `12.6.2` | `MIT` | Producción | Conservar aviso de copyright y licencia `MIT` en redistribuciones / SBOM. |
| `@nestjs/platform-ws` | `^12.6.2` | `12.6.2` | `MIT` | Producción | Conservar aviso de copyright y licencia `MIT` en redistribuciones / SBOM. |
| `@nestjs/swagger` | `^12.1.2` | `12.1.2` | `MIT` | Producción | Conservar aviso de copyright y licencia `MIT` en redistribuciones / SBOM. |
| `@nestjs/throttler` | `^6.8.0` | `6.8.0` | `MIT` | Producción | Conservar aviso de copyright y licencia `MIT` en redistribuciones / SBOM. |
| `@nestjs/websockets` | `^12.6.2` | `12.6.2` | `MIT` | Producción | Conservar aviso de copyright y licencia `MIT` en redistribuciones / SBOM. |
| `argon2` | `^0.45.2` | `0.45.2` | `MIT` | Producción | Conservar aviso de copyright y licencia `MIT` (atender también licencias de binarios/compilación C incluidos si se redistribuye). |
| `class-transformer` | `^0.5.1` | `0.5.1` | `MIT` | Producción | Conservar aviso de copyright y licencia `MIT` en redistribuciones / SBOM. |
| `class-validator` | `^0.15.1` | `0.15.1` | `MIT` | Producción | Conservar aviso de copyright y licencia `MIT` en redistribuciones / SBOM. |
| `drizzle-orm` | `^0.45.4` | `0.45.4` | `Apache-2.0` | Producción | Conservar aviso de copyright, texto `Apache-2.0` y archivo `NOTICE` (si existe) y documentar cambios si se modifica la librería. |
| `helmet` | `^8.3.0` | `8.3.0` | `MIT` | Producción | Conservar aviso de copyright y licencia `MIT` en redistribuciones / SBOM. |
| `pg` | `^8.23.1` | `8.23.1` | `MIT` | Producción | Conservar aviso de copyright y licencia `MIT` en redistribuciones / SBOM. |
| `reflect-metadata` | `^0.2.2` | `0.2.2` | `Apache-2.0` | Producción | Conservar aviso de copyright, texto `Apache-2.0` y archivo `NOTICE` (si existe). |
| `rxjs` | `^7.8.1` | `7.8.2` | `Apache-2.0` | Producción | Conservar aviso de copyright, texto `Apache-2.0` y archivo `NOTICE` (si existe). |
| `ws` | `^8.23.0` | `8.23.0` | `MIT` | Producción | Conservar aviso de copyright y licencia `MIT` en redistribuciones / SBOM. |
| `yaml` | `^2.9.1` | `2.9.1` | `ISC` | Producción | Conservar aviso de copyright y licencia `ISC` en redistribuciones / SBOM. |
| `@eslint/js` | `^10.0.1` | `10.0.1` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen herramientas de desarrollo. |
| `@nestjs/cli` | `^12.0.0` | `12.0.15` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen herramientas de desarrollo. |
| `@nestjs/mau` | `^0.2.6` | `0.2.9` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen herramientas de desarrollo. |
| `@nestjs/schematics` | `^12.0.0` | `12.0.16` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen herramientas de desarrollo. |
| `@nestjs/testing` | `^12.0.1` | `12.6.2` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen herramientas de desarrollo. |
| `@types/express` | `^5.0.0` | `5.0.6` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen definiciones de tipos. |
| `@types/jest` | `^30.0.0` | `30.0.0` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen definiciones de tipos. |
| `@types/node` | `^24.0.0` | `24.19.4` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen definiciones de tipos. |
| `@types/pg` | `^8.23.1` | `8.23.1` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen definiciones de tipos. |
| `@types/supertest` | `^7.0.0` | `7.2.1` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen definiciones de tipos. |
| `@types/ws` | `^8.18.2` | `8.18.2` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen definiciones de tipos. |
| `drizzle-kit` | `^0.31.11` | `0.31.11` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen herramientas de desarrollo. |
| `eslint` | `^10.15.0` | `10.15.0` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen herramientas de desarrollo. |
| `eslint-config-prettier` | `^10.1.8` | `10.1.8` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen herramientas de desarrollo. |
| `eslint-plugin-prettier` | `^5.5.7` | `5.5.7` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen herramientas de desarrollo. |
| `globals` | `^17.14.0` | `17.14.0` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen herramientas de desarrollo. |
| `jest` | `^30.0.0` | `30.5.2` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen herramientas de desarrollo. |
| `oxlint` | `^1.58.0` | `1.95.0` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen herramientas de desarrollo. |
| `oxlint-tsgolint` | `^7.0.2001` | `7.0.2008` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen herramientas de desarrollo. |
| `prettier` | `^3.4.2` | `3.10.1` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen herramientas de desarrollo. |
| `source-map-support` | `^0.5.21` | `0.5.21` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen herramientas de desarrollo. |
| `supertest` | `^7.0.0` | `7.3.2` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen herramientas de desarrollo. |
| `ts-jest` | `^29.4.0` | `29.4.15` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen herramientas de desarrollo. |
| `ts-loader` | `^9.5.2` | `9.6.2` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen herramientas de desarrollo. |
| `ts-node` | `^10.9.2` | `10.9.2` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen herramientas de desarrollo. |
| `tsconfig-paths` | `^4.2.0` | `4.2.0` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen herramientas de desarrollo. |
| `typescript` | `^6.0.2` | `6.0.3` | `Apache-2.0` | Solo desarrollo | Conservar aviso de copyright, texto `Apache-2.0` y archivo `NOTICE` (si existe). |
| `typescript-eslint` | `^8.74.0` | `8.74.0` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen herramientas de desarrollo. |

---

## 3. Dependencias directas del Simulador (`04_Codigo_Fuente/simulador/package.json`)

Licencias comprobadas en los manifiestos `package.json` de cada dependencia instalada en `node_modules` del simulador (total: **1** dependencia de producción y **7** de solo desarrollo; todas permisivas).

| Paquete | Versión declarada | Versión instalada verificada | Licencia comprobada | Uso | Obligación |
| --- | --- | --- | --- | --- | --- |
| `ws` | `^8.23.0` | `8.23.0` | `MIT` | Producción (ejecución del simulador y cliente de carga) | Conservar aviso de copyright y licencia `MIT`. |
| `@types/jest` | `^30.0.0` | `30.0.0` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen definiciones de tipos. |
| `@types/node` | `^26.6.10` | `26.6.10` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen definiciones de tipos. |
| `@types/ws` | `^8.18.2` | `8.18.2` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen definiciones de tipos. |
| `jest` | `^30.5.2` | `30.5.2` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen herramientas de desarrollo. |
| `ts-jest` | `^29.4.15` | `29.4.15` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen herramientas de desarrollo. |
| `tsx` | `^4.23.1` | `4.23.15` | `MIT` | Solo desarrollo | Conservar aviso de copyright y licencia `MIT` si se distribuyen herramientas de desarrollo. |
| `typescript` | `6.0.3` | `6.0.3` | `Apache-2.0` | Solo desarrollo | Conservar aviso de copyright, texto `Apache-2.0` y archivo `NOTICE` (si existe). |

---

## 4. Herramientas y librerías del Mapa Propio (`04_Codigo_Fuente/mapas/`)

Licencias comprobadas en los repositorios oficiales y manifiestos `package.json` instalados en `04_Codigo_Fuente/mapas/`:

| Componente / Paquete | Versión verificada | Licencia comprobada | Uso | Obligación |
| --- | --- | --- | --- | --- |
| **Planetiler** (`onthegomap/planetiler`) | `v0.10.2` (`planetiler.jar`) | `Apache-2.0` | Generación offline de teselas vectoriales en PMTiles | Conservar aviso de copyright y texto `Apache-2.0` si se redistribuye la herramienta; no afecta la licencia de las teselas generadas (que heredan `ODbL 1.0` de los datos OSM). |
| **Esquema OpenMapTiles** (perfil por defecto de Planetiler) | `OpenMapTiles` | `CC-BY 4.0` | Estructura de capas de las teselas vectoriales | Exige atribución `"© OpenMapTiles"` en caso de redistribuir o reutilizar el esquema/teselas en productos públicos (*verificar junto con `ODbL 1.0`*). |
| **Especificación PMTiles** (`protomaps/PMTiles`) | `v3` | Dominio público / `CC0` | Formato de archivo de teselas | Sin restricciones de copyright sobre la especificación del formato. |
| **`pmtiles`** (librería JS/TS npm) | `4.5.0` | `BSD-3-Clause` | Protocolo PMTiles en web y lectura `{z}/{x}/{y}` en servidor local | Conservar aviso de copyright y condiciones `BSD-3-Clause` en redistribuciones. |
| **`maplibre-gl`** (MapLibre GL JS npm) | `6.20.0` | `BSD-3-Clause` | Renderizado del mapa en web y visor de pruebas | Conservar aviso de copyright y condiciones `BSD-3-Clause` en redistribuciones. |
| **MapLibre Native** (`maplibre/maplibre-native`) | Android `>= 11.7.0` / iOS `>= 6.10.0` | `BSD-2-Clause` | Renderizado del mapa en apps nativas Android e iOS | Conservar aviso de copyright y condiciones `BSD-2-Clause` en redistribuciones binarias o de código. |
| **Bouncy Castle** (`org.bouncycastle:bcprov-jdk18on`) | `1.87` | Bouncy Castle Licence (tipo `MIT`) | Verificación sin conexión de la firma `Ed25519` del QR en la app Android del conductor | Conservar el aviso de copyright y el texto de la licencia en la app publicada (pantalla o archivo de avisos de terceros). |
| **CameraX** (`androidx.camera:camera-*`) | `1.7.0` | `Apache-2.0` | Cámara para leer el QR en la app Android del conductor | Conservar aviso de copyright y texto `Apache-2.0` en redistribuciones. |

---

## 5. Resumen de alertas y acciones previas a publicación

1. **Alertas de licencias no permisivas detectadas (3):**
   - **OpenStreetMap (`ODbL 1.0`):** exige atribución visible en todas las interfaces cliente que muestren el mapa (`"© OpenStreetMap contributors"`) y cumplimiento de obligaciones `Share-Alike` sobre bases de datos derivadas si se publican recortes o datos derivados (*verificar con asesoría legal*).
   - **PostGIS (`GPL-2.0-or-later`):** licencia copyleft fuerte. Como servicio consultado por red desde el backend vía SQL no contamina la licencia del código del backend, pero exige no redistribuir binarios/extensiones modificadas sin código fuente bajo GPL (*verificar con asesoría legal* si se empaquetan instaladores o contenedores para terceros).
   - **Imagen Docker `postgis/postgis:17-3.7-alpine`:** contiene `PostGIS` (`GPL-2.0-or-later`) y `geos` (`LGPL-2.1-or-later`) además de `PostgreSQL` (`PostgreSQL`), `proj` (`MIT`) y `gdal` (`MIT`). Aplican las mismas cautelas ante cualquier redistribución de la imagen.
2. **Dependencias directas de Node.js:** el 100 % de las 47 dependencias directas del backend y de las 8 dependencias directas del simulador utilizan licencias permisivas (`MIT`, `Apache-2.0` o `ISC`). Queda pendiente generar el inventario completo de **dependencias transitivas (SBOM)** antes de cada publicación en producción y revisar las librerías de web, Android e iOS cuando se definan e incorporen.
3. **Regla general:** no se usan mapas, teselas, fuentes, iconos ni imágenes de terceros sin comprobar y anotar su licencia en este inventario.
