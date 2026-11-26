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
| **Fuentes tipográficas e iconos** | Por incorporar | Por comprobar | Interfaz (web, Android, iOS) y mapa | Regla: no se incorporan fuentes, iconos ni imágenes de terceros sin comprobar y anotar su licencia en este archivo. |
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

## 4. Resumen de alertas y acciones previas a publicación

1. **Alertas de licencias no permisivas detectadas (3):**
   - **OpenStreetMap (`ODbL 1.0`):** exige atribución visible en todas las interfaces cliente que muestren el mapa (`"© OpenStreetMap contributors"`) y cumplimiento de obligaciones `Share-Alike` sobre bases de datos derivadas si se publican recortes o datos derivados (*verificar con asesoría legal*).
   - **PostGIS (`GPL-2.0-or-later`):** licencia copyleft fuerte. Como servicio consultado por red desde el backend vía SQL no contamina la licencia del código del backend, pero exige no redistribuir binarios/extensiones modificadas sin código fuente bajo GPL (*verificar con asesoría legal* si se empaquetan instaladores o contenedores para terceros).
   - **Imagen Docker `postgis/postgis:17-3.7-alpine`:** contiene `PostGIS` (`GPL-2.0-or-later`) y `geos` (`LGPL-2.1-or-later`) además de `PostgreSQL` (`PostgreSQL`), `proj` (`MIT`) y `gdal` (`MIT`). Aplican las mismas cautelas ante cualquier redistribución de la imagen.
2. **Dependencias directas de Node.js:** el 100 % de las 47 dependencias directas del backend y de las 8 dependencias directas del simulador utilizan licencias permisivas (`MIT`, `Apache-2.0` o `ISC`). Queda pendiente generar el inventario completo de **dependencias transitivas (SBOM)** antes de cada publicación en producción y revisar las librerías de web, Android e iOS cuando se definan e incorporen.
3. **Regla general:** no se usan mapas, teselas, fuentes, iconos ni imágenes de terceros sin comprobar y anotar su licencia en este inventario.
