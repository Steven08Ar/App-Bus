# Pendientes legales y de privacidad (borrador)

> **BORRADOR.** Lista de trabajo para revisar con asesoría legal antes de usar el servicio con personas reales.
> No constituye asesoría jurídica. Reúne lo que los demás documentos de `08_Legal/` dejan marcado como
> "por definir" o "verificar con asesoría legal".

**Estado:** nada de lo siguiente está resuelto. Ninguno bloquea el desarrollo técnico, porque el backend ya deja
configurables los plazos y los textos. Pero **todos deben resolverse antes de publicar el servicio o de usarlo con
datos reales**.

---

## 1. Decisiones del dueño del proyecto que necesita lo legal

| # | Qué hay que decidir | Dónde se usa | Bloquea |
| --- | --- | --- | --- |
| L-01 | **Responsable del tratamiento**: persona natural, grupo académico o la universidad | Política de privacidad, autorización, términos | Publicar cualquier documento legal |
| L-02 | **Canal de contacto** de privacidad y soporte (correo o formulario) | Política, autorización, términos, tiendas | Publicar; atender solicitudes |
| L-03 | **Quién puede usar la app**: solo comunidad universitaria y cómo se verifica la pertenencia | Términos de uso (§ alcance) | Abrir el registro al público |
| L-04 | **Quién ve la ubicación del bus**: con sesión (supuesto actual), por ruta o pública (decisión #6) | Política, arquitectura | Publicar la app |
| L-05 | **Dónde se aloja** el servidor y si los servicios de notificaciones están fuera de Colombia (decisión #5) | Política (transferencias) | Desplegar en producción |
| L-06 | **Licencia del código** del proyecto (decisión #12) | `LICENSE`, licencias y atribuciones | Publicar el repositorio como abierto |
| L-07 | **Avisos de cercanía** (RF-05) en la v1 y su canal (notificaciones push) | Inventario de datos, política | Implementar avisos |

## 2. Preguntas para la asesoría legal

Copiadas de `POLITICA_PRIVACIDAD.md` §10, con lo que el sistema hace hoy mientras tanto:

| # | Pregunta | Qué hace el sistema mientras tanto |
| --- | --- | --- |
| P-01 | Qué obligaciones concretas de la normativa colombiana de datos personales (Ley 1581 de 2012 y su reglamentación, *verificar*) aplican al responsable que se elija en L-01 | Privacidad desde el diseño: datos mínimos, consentimiento con prueba, exportación y supresión |
| P-02 | Si hay que inscribir las bases de datos en el Registro Nacional de Bases de Datos o aplica alguna exención | Nada todavía |
| P-03 | Condiciones laborales o de aviso para que el **conductor** autorice enviar su ubicación durante el turno; límites al monitoreo continuo | Consentimiento `BUS_LOCATION` obligatorio antes de cada viaje; solo se envía con viaje activo; los usuarios nunca ven datos del conductor |
| P-04 | Si registrar cada abordaje por QR es proporcional y cuánto tiempo conservarlo | Se guarda quién sube, a qué bus y cuándo; plazo configurable (`RETENTION_BOARDINGS_DAYS`, hoy 30 días) |
| P-05 | Requisitos para los escaneos guardados temporalmente en el teléfono del Bus sin conexión | La app aún no existe; el backend rechaza escaneos de más de 72 h (`QR_OFFLINE_MAX_SYNC_HOURS`) |
| P-06 | **Menores de edad**: si basta su autorización o se necesita la de sus padres y cómo hacerlo en el registro | El registro no pregunta la edad |
| P-07 | **Transferencias internacionales** si el servidor, la base o las notificaciones están fuera de Colombia | Depende de L-05 |
| P-08 | **Plazos** para responder consultas y reclamos, y cuánto conservar la evidencia de autorizaciones y respuestas | La exportación y la supresión son inmediatas; la evidencia se guarda 365 días (`RETENTION_PRIVACY_REQUESTS_DAYS`) |
| P-09 | Si la ubicación del bus puede mostrarse **sin cuenta** | Hoy exige sesión iniciada (relacionada con L-04) |
| P-10 | Qué debe incluir la política para las **tiendas** (URL pública, borrado de cuenta dentro de la app y por web) | El backend ya permite borrar la cuenta (`POST /me/privacy/delete`); falta la página pública |

## 3. Plazos de retención por confirmar (decisión #15c)

Todos son variables de entorno del backend; cambiarlos no requiere tocar código. Las opciones están en
`INVENTARIO_DATOS_PERSONALES.md` §4 y `05_Base_de_Datos/README.md` §5.

| Dato | Variable | Valor actual | Opciones a decidir |
| --- | --- | --- | --- |
| Posiciones del bus | `RETENTION_BUS_POSITIONS_DAYS` | 30 días | 7–30 días (mínimo) o 90–180 días (análisis de puntualidad) |
| Vínculo del conductor con viajes cerrados | `RETENTION_TRIP_OPERATOR_DAYS` | 30 días | Igual que posiciones o menor |
| Abordajes por QR | `RETENTION_BOARDINGS_DAYS` | 30 días | 24–72 horas, 30 días o un semestre (ver P-04) |
| Registros de auditoría | `RETENTION_AUDIT_LOGS_DAYS` | 90 días | 30–90 o 180 días |
| Sesiones vencidas o revocadas | `RETENTION_REFRESH_TOKENS_DAYS` | 7 días | Higiene técnica; sin requisito especial |
| Evidencia de solicitudes de privacidad | `RETENTION_PRIVACY_REQUESTS_DAYS` | 365 días | Según plazos de prueba y prescripción (ver P-08) |

## 4. Puntos abiertos sobre lo que ya está construido

| # | Tema | Qué hace hoy el sistema | Pregunta |
| --- | --- | --- | --- |
| S-01 | Consentimientos de una cuenta eliminada | Quedan revocados y ligados a la cuenta anonimizada | ¿Se conservan como prueba de que hubo autorización o se borran? ¿Por cuánto tiempo? |
| S-02 | Motivo de la supresión | No se guarda nunca (lo pide el contrato) | ¿Hace falta conservarlo un tiempo? |
| S-03 | Versión de la política aceptada | Se guarda versión y fecha; al cambiar la política, la persona debe aceptar la nueva | ¿Cómo se avisa de los cambios y qué pasa si alguien no acepta la nueva versión? |
| S-04 | Cuentas inactivas (egresados) | Se conservan hasta que la persona pide borrarlas | ¿Hay que borrarlas o anonimizarlas tras un tiempo sin uso? |
| S-05 | Copias de seguridad | Aún no hay plan aprobado (`12_Mantenimiento/PLAN_RECUPERACION.md` pendiente) | Cómo evitar que restaurar una copia "resucite" datos ya suprimidos |
| S-06 | Uso indebido del QR | Los términos prevén suspender la cuenta | Alcance disciplinario y si se puede informar a la universidad |

## 5. Textos con espacios por llenar

| Documento | Qué falta |
| --- | --- |
| `POLITICA_PRIVACIDAD.md` | Responsable (L-01), canal (L-02), procedimiento y plazos de atención (P-08), menores (P-06) |
| `AUTORIZACION_TRATAMIENTO_DATOS.md` | Nombre del responsable en los tres textos (Usuario, Bus, Administrador); forma y plazo de conservar la prueba de aceptación |
| `TERMINOS_DE_USO.md` | Verificación de pertenencia (L-03), canal de soporte (L-02), alcance disciplinario (S-06), ley y jurisdicción aplicables |
| `LICENCIAS_Y_ATRIBUCIONES.md` | Licencia del código (L-06); inventario de dependencias transitivas (SBOM) antes de publicar |

## 6. Licencias y atribuciones

| # | Tema | Obligación o pregunta |
| --- | --- | --- |
| LI-01 | Datos de OpenStreetMap (ODbL 1.0) | Atribución visible "© OpenStreetMap contributors" en todo mapa. Si se publica una base de datos derivada, compartirla con la misma licencia (verificar) |
| LI-02 | PostGIS (GPL-2.0-or-later) y GEOS (LGPL-2.1-or-later) en la imagen de base de datos | Sin efecto mientras solo se use en el servidor; revisar si alguna vez se distribuye la imagen o se modifica PostGIS |
| LI-03 | Teselas, fuentes e iconos del mapa y de las apps | Comprobar la licencia de cada recurso antes de usarlo (aún no se ha elegido ninguno) |
| LI-04 | Dependencias transitivas | Generar el inventario completo (SBOM) antes de publicar |

## 7. Requisitos de las tiendas (si se publican las apps, decisión #11)

- URL pública y permanente de la política de privacidad y de soporte.
- Forma de borrar la cuenta desde la app y desde la web (el backend ya lo permite).
- Formularios de declaración de datos recopilados de Google Play y App Store, coherentes con el inventario de datos.
- Clasificación por edades, relacionada con P-06.
- Cuenta de prueba para los revisores, con datos inventados.

---

## Orden sugerido
1. Decidir **L-01 y L-02**: sin responsable ni canal no se puede publicar ningún documento.
2. Llevar a la asesoría las preguntas **P-01 a P-10** junto con los cuatro borradores de `08_Legal/`.
3. Fijar los **plazos de retención** (§3) con la respuesta de la asesoría y actualizar las variables de entorno.
4. Completar los textos (§5) y preparar las páginas públicas para las tiendas (§7).
