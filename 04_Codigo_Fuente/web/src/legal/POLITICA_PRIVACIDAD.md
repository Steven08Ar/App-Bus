# Política de privacidad (borrador)

> **BORRADOR.** Este documento es una propuesta preliminar sujeta a revisión humana y asesoría legal antes de su aprobación, publicación o puesta en producción.
> No constituye asesoría jurídica. Donde existen aspectos normativos por confirmar se indica expresamente **"verificar con asesoría legal"**.

## 1. Identificación del responsable y alcance

- **Nombre provisional del servicio:** App Bus (aplicación web y móvil nativa para Android e iOS, con un único backend compartido).
- **Naturaleza del proyecto:** Servicio no comercial de seguimiento del transporte universitario en el área metropolitana de Bucaramanga (Bucaramanga, Floridablanca, Girón y Piedecuesta).
- **Responsable del tratamiento:** *[Por definir: persona natural, grupo académico o institución universitaria responsable]* · **Correo / canal de privacidad:** *[Por definir]* · **Domicilio:** Área metropolitana de Bucaramanga, Santander, Colombia. *(Verificar con asesoría legal quién debe figurar formalmente como responsable del tratamiento y qué datos de identificación son obligatorios).*

En Colombia existe un marco general de protección de datos personales (referencia general: Ley 1581 de 2012; *verificar con asesoría legal* las normas reglamentarias, circulares y obligaciones concretas aplicables según la naturaleza del responsable y la escala del proyecto).

Esta política aplica a los tres perfiles del sistema:
1. **Usuario (`USUARIO`):** estudiantes y miembros de la comunidad universitaria que consultan rutas, paradas, ubicación en tiempo real de los buses, horas estimadas de llegada y presentan su código QR dinámico al abordar.
2. **Bus (`BUS`):** conductores o personal operativo del vehículo que inician y finalizan viajes, envían la ubicación del bus desde su dispositivo celular durante el recorrido activo y escanean el código QR de los pasajeros.
3. **Administrador (`ADMIN`):** personal autorizado que gestiona rutas, paradas, vehículos, cuentas de usuario, roles, claves de verificación QR y consulta operativa de viajes y abordajes.

---

## 2. Datos personales que se tratan (ver `INVENTARIO_DATOS_PERSONALES.md`)

Dependiendo del perfil utilizado, el sistema puede tratar las siguientes categorías de datos:

- **Datos de cuenta y autenticación (`USUARIO`, `ADMIN`, `BUS`):** nombre, correo electrónico institucional o registrado, contraseña protegida mediante hash criptográfico (`Argon2id`), rol asignado, estado de la cuenta y tokens de sesión (JWT de acceso de corta duración con identificadores mínimos sin nombre ni correo, y token de refresco rotativo almacenado únicamente mediante hash `SHA-256`).
- **Ubicación del bus vinculada al perfil `BUS`:** coordenadas geográficas (`lat`, `lng`), velocidad, rumbo, fecha y hora (`UTC`) e identificador del viaje activo enviados desde el teléfono móvil del conductor o personal del bus únicamente mientras el viaje está en curso (`EN_CURSO`). Esta información constituye un dato personal del operador/conductor durante su turno porque refleja su desplazamiento físico.
- **Ubicación opcional del dispositivo del perfil `USUARIO`:** si el pasajero concede el permiso en su sistema operativo (Android, iOS o navegador), la posición se procesa localmente para centrar el mapa o identificar paradas cercanas. Cuando la consulta de paradas cercanas se realiza contra el servidor (`GET /api/v1/stops?lat=...&lng=...`), las coordenadas se utilizan exclusivamente en memoria durante la consulta geográfica transitoria y **no se almacenan en base de datos ni se registran en las bitácoras de la aplicación**.
- **Código QR dinámico firmado y registro de abordaje:** el perfil `USUARIO` muestra un código QR temporal en formato `ab1` firmado criptográficamente (`Ed25519`), cuyo contenido incluye únicamente identificadores internos (`sub`, `jti`, `kid`) y marcas de validez de pocos segundos (`60` s por defecto) sin incluir nombre ni correo. Cuando el perfil `BUS` lo escanea, se registra el identificador del estudiante, el bus, la ruta, el viaje, la parada aproximada (opcional), la fecha y hora exacta del escaneo (`UTC`) y si se realizó sin conexión. Si el escaneo ocurre sin conexión a internet, el registro permanece cifrado temporalmente en el dispositivo `BUS` hasta sincronizarse (máximo dentro de la ventana operativa configurada, por defecto `72` horas) y se elimina del teléfono al confirmarse la sincronización.
- **Avisos y preferencias:** identificador o token de notificaciones del dispositivo (cuando esté habilitado) y rutas o paradas seleccionadas por el usuario para recibir alertas de cercanía.
- **Registros técnicos y de auditoría de seguridad:** eventos de seguridad sin datos sensibles en texto libre (intentos fallidos de acceso, reutilización de tokens o códigos QR repetidos, rotaciones de claves y consultas administrativas al historial de abordajes), registrando la dirección IP únicamente mediante resumen criptográfico truncado (`ip_hash`) y nunca contraseñas, tokens completos ni coordenadas personales.
- **Solicitudes de privacidad:** registro de las solicitudes de exportación o supresión realizadas desde la aplicación o por los canales de atención, conservando un identificador disociado (`subject_ref_hash`) cuando la cuenta haya sido eliminada para evitar guardar el correo del titular suprimido.

---

## 3. Finalidades del tratamiento

Los datos personales se utilizan exclusivamente para:

1. **Gestionar cuentas y accesos:** autenticar a los usuarios según su rol (`USUARIO`, `ADMIN` o `BUS`) y restringir la consulta de ubicaciones y registros de abordaje a quienes cuenten con sesión y permisos válidos.
2. **Prestar el servicio de seguimiento en tiempo real:** recibir la posición del vehículo enviada desde el dispositivo del perfil `BUS` durante el viaje activo, proyectarla en el mapa para los usuarios autorizados (omitiendo por diseño el identificador, nombre y correo del conductor) y calcular horas estimadas de llegada.
3. **Controlar y registrar el abordaje mediante QR dinámico:** verificar en línea o sin conexión que el código `ab1` presentado por el estudiante es auténtico, vigente y no repetido, y registrar quién aborda, en qué bus/viaje y en qué momento, con fines operativos y estadísticos del transporte universitario (si este módulo está activo).
4. **Enviar avisos operativos:** notificar al usuario cuando el bus se acerque a una parada elegida o ante novedades del servicio, siempre que haya habilitado las notificaciones.
5. **Seguridad y auditoría:** prevenir suplantaciones, abuso de la API, reutilización indebida de sesiones o códigos QR, pérdida de información o fallos del sistema, y auditar los accesos administrativos a registros de abordaje.
6. **Atender solicitudes de los titulares:** facilitar la exportación portable y la supresión o anonimización de datos mediante funciones de autoservicio en la plataforma o a través del canal de atención.

---

## 4. Lo que NO se hace con los datos

- **No se venden, alquilan ni ceden datos personales** a terceros con fines comerciales, publicitarios o de mercadeo.
- **No se realiza seguimiento continuo fuera de servicio:** el servidor rechaza posiciones si el perfil `BUS` no tiene un viaje iniciado activamente, y la aplicación `BUS` detiene el envío al cerrar o finalizar el recorrido.
- **No se almacena la ubicación personal del pasajero:** la posición del dispositivo del `USUARIO` no se guarda en base de datos ni en registros de la aplicación.
- **No se expone al conductor ante los pasajeros:** las vistas y transmisiones en vivo para el perfil `USUARIO` no incluyen datos personales del conductor ni del dispositivo emisor.
- **Sin entrega de ubicación a mapas comerciales:** el proyecto contempla infraestructura cartográfica propia basada en datos abiertos para evitar enviar ubicaciones de usuarios a proveedores comerciales de mapas *(confirmar al finalizar la definición de arquitectura y mapas)*.
- **Sin datos reales en pruebas ni código:** no se usan ubicaciones ni registros reales en entornos de desarrollo, pruebas o repositorios.

---

## 5. Conservación y retención de la información

El sistema aplica una tarea programada de limpieza con plazos limitados configurables por variables de entorno (`RETENTION_BUS_POSITIONS_DAYS`, `RETENTION_BOARDINGS_DAYS`, `RETENTION_AUDIT_LOGS_DAYS`, `RETENTION_REFRESH_TOKENS_DAYS`). Los plazos definitivos (por ejemplo, conservación efímera de 24 a 72 horas frente a retención operativa de 7 a 30 días o agregación estadística sin datos personales) están **pendientes de decisión del responsable y validación jurídica** (ver opciones detalladas en `INVENTARIO_DATOS_PERSONALES.md`).

---

## 6. Medidas de seguridad y privacidad desde el diseño

- Cifrado de las comunicaciones en tránsito (`HTTPS` y WebSocket seguro `WSS`, sin enviar tokens JWT en la URL).
- Contraseñas almacenadas únicamente como hash `Argon2id`, tokens de refresco rotativos guardados con hash `SHA-256` y claves privadas de firma QR cifradas con `AES-256-GCM`.
- Firmas criptográficas `Ed25519` con expiración de pocos segundos (`60` s por defecto) y control anti-repetición para evitar la reutilización o falsificación de códigos QR.
- Control de acceso estricto por perfil: solo `BUS` registra abordajes, solo `ADMIN` puede consultar el historial de abordajes (quedando cada lectura auditada) y los usuarios finales solo ven el vehículo y su ruta.
- Protección cifrada temporal de registros pendientes de sincronización cuando el dispositivo `BUS` opera sin conexión y eliminación local tras confirmar la sincronización.

---

## 7. Derechos de los titulares y mecanismos de ejercicio

Los titulares de los datos (estudiantes, conductores, personal operativo y administradores) tienen derecho a conocer, actualizar, rectificar y solicitar la supresión de sus datos personales, así como a revocar la autorización otorgada, en los términos que establezca la normativa aplicable (*verificar con asesoría legal los alcances, excepciones cuando exista deber legal o contractual de conservar ciertos registros, y plazos legales de respuesta*).

Dentro de la plataforma se prevén las siguientes funciones directas (sin perjuicio del canal de atención humana):
- **Actualización y rectificación de perfil:** el usuario puede actualizar sus datos básicos desde su cuenta (`PATCH /api/v1/me`).
- **Exportación portable de datos (`GET /api/v1/me/privacy/export`):** permite descargar en formato JSON sus datos de cuenta, sus registros de abordaje (perfil `USUARIO`) o sus viajes operados (perfil `BUS`) y el historial de sus solicitudes de privacidad vigentes dentro del plazo de retención.
- **Supresión / eliminación de cuenta (`POST /api/v1/me/privacy/delete`):** tras confirmar su contraseña, revoca las sesiones activas, reemplaza los identificadores de cuenta por valores anonimizados, desvincula referencias personales conforme a la política de retención y deja constancia técnica disociada sin conservar el correo electrónico eliminado *(sujeto a que no exista un viaje actualmente en curso en el perfil `BUS` ni se trate del último administrador activo)*.
- **Canal para consultas, reclamos y solicitudes de privacidad:** *[Correo electrónico / formulario institucional por definir]*.
- **Procedimiento y plazos de atención:** *[Por definir y verificar con asesoría legal]*.

---

## 8. Menores de edad

Parte de la comunidad estudiantil universitaria puede incluir menores de edad (adolescentes entre 14 y 17 años). El tratamiento de datos de menores de edad cuenta con protección reforzada en la normativa colombiana y requiere validar condiciones especiales de autorización y representación (*verificar con asesoría legal antes de habilitar el registro a menores de edad*).

---

## 9. Cambios a esta política

Cualquier modificación sustancial a esta política (incluyendo cambios en las finalidades, plazos de conservación o responsable del tratamiento) será informada oportunamente a los usuarios antes de entrar en vigor, indicando la fecha de la última actualización.

---

## 10. Preguntas para la asesoría legal (pendientes antes de producción)

Antes de aprobar este documento y lanzar el servicio a usuarios reales, se deben resolver las siguientes cuestiones con asesoría jurídica en Colombia:

1. **Responsable del tratamiento y alcance normativo:** ¿Quién actuará jurídicamente como responsable del tratamiento (una persona natural, un equipo estudiantil/proyecto académico o la institución universitaria) y qué obligaciones concretas de la Ley 1581 de 2012 y su reglamentación le son exigibles?
2. **Registro Nacional de Bases de Datos (RNBD):** Según la naturaleza y tamaño del responsable (público, privado sin ánimo de lucro, universidad o persona natural), ¿existe obligación de inscribir las bases de datos ante la Superintendencia de Industria y Comercio (SIC) o aplica alguna causal de exención?
3. **Ubicación del conductor en tiempo real (perfil `BUS`):** ¿Qué condiciones laborales, contractuales o de aviso previo deben incluirse para que el conductor autorice el envío de su ubicación desde su teléfono celular (propio o institucional) durante el turno? ¿Existe alguna limitación específica frente al monitoreo continuo durante la jornada?
4. **Proporcionalidad y retención del registro de abordaje (QR):** ¿Es legalmente proporcional registrar cada abordaje individual (quién sube, a qué bus y a qué hora) para un servicio universitario no comercial, y cuál es el plazo máximo recomendable de conservación (24–72 horas, 30 días o semestre) frente al principio de minimización y finalidad?
5. **Escaneo sin conexión en el dispositivo del perfil `BUS`:** ¿Qué requisitos de seguridad o custodia documental exige la ley sobre los registros de abordaje almacenados temporalmente en el teléfono del operador/conductor mientras recupera conexión?
6. **Menores de edad en la universidad:** Si ingresan estudiantes universitarios menores de 18 años, ¿basta su propia autorización o es obligatorio recabar autorización verificable de padres o representantes legales, y cómo debe implementarse en el flujo de registro?
7. **Transferencia o transmisión internacional de datos:** Si el servidor/VPS, la base de datos o los servicios de entrega de notificaciones push (Apple APNs / Google FCM) se alojan fuera de Colombia, ¿qué cláusulas contractuales, autorizaciones expresas del titular o verificaciones de país con nivel adecuado de protección se requieren?
8. **Plazos de atención de consultas y reclamos:** ¿Cuáles son los términos legales exactos (días hábiles y prórrogas) para responder consultas y reclamos de titulares en Colombia, y cuánto tiempo debe conservarse la evidencia de la autorización aceptada y de las respuestas emitidas (incluido el registro en `privacy_requests`)?
9. **Acceso público vs. autenticado a la ubicación del bus:** Si la ubicación del bus es en tiempo real enviada por un conductor identificable, ¿es obligatorio exigir sesión iniciada (`USUARIO`) para consultar el mapa o podría mostrarse públicamente sin cuenta?
10. **Publicación en tiendas de aplicaciones:** ¿Qué información adicional debe reflejar esta política pública (URL pública permanente, mecanismo de borrado de cuenta dentro de la app y vía web) para cumplir las políticas de revisión de Google Play y Apple App Store en coherencia con la ley colombiana?
