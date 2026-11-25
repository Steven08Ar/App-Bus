# Términos de uso (borrador)

> **BORRADOR.** Este documento es una propuesta inicial sujeta a revisión humana y asesoría legal antes de su aprobación o publicación.
> No constituye asesoría jurídica. Donde existen aspectos legales por confirmar se indica expresamente **"verificar con asesoría legal"**.

## 1. Objeto y naturaleza del servicio

**App Bus** es una plataforma digital no comercial (disponible mediante aplicación móvil para Android e iOS y aplicación web) orientada a facilitar a la comunidad universitaria la consulta en tiempo real de la ubicación de los buses universitarios, sus rutas, paradas, horas estimadas de llegada y el control de abordaje mediante código QR en el área metropolitana de Bucaramanga.

Al tratarse de un servicio **no comercial**, no conlleva acuerdos de nivel de servicio (SLA), garantías comerciales de disponibilidad ni cobros por el uso de la aplicación (*verificar con asesoría legal la redacción exacta de exención o limitación de responsabilidad aplicable en Colombia*).

---

## 2. Quién puede usar la aplicación y perfiles

El acceso al sistema requiere autenticación con cuenta personal y se divide en tres perfiles con permisos diferenciados:

1. **Perfil `USUARIO` (estudiantes y comunidad universitaria):**
   - Permite consultar rutas, paradas, la ubicación en curso de los buses autorizados y la hora estimada de llegada, configurar avisos de cercanía y mostrar el código QR dinámico personal al subir al vehículo.
   - Está sujeto a verificación de pertenencia a la comunidad universitaria según las reglas que defina la administración (*por definir*).
2. **Perfil `BUS` (conductores y personal operativo del transporte):**
   - Permite iniciar y finalizar viajes, transmitir la posición del vehículo desde el dispositivo celular autorizado durante el turno y escanear los códigos QR de los pasajeros que abordan.
   - El acceso está restringido exclusivamente al personal autorizado para operar los buses.
3. **Perfil `ADMIN` (administradores):**
   - Permite gestionar rutas, paradas, buses, cuentas de usuario, asignación de roles y consultar registros operativos de recorridos y abordajes bajo estricta confidencialidad.

Cada persona es responsable de custodiar sus credenciales de acceso y de no compartir su cuenta con terceros. Si se detecta un acceso no autorizado, debe reportarlo de inmediato al canal de soporte (*por definir*).

---

## 3. Reglas sobre el código QR dinámico de abordaje

- El código QR generado en la aplicación del perfil `USUARIO` es **personal, temporal e intransferible**, se encuentra firmado criptográficamente y caduca en pocos segundos.
- Queda estrictamente prohibido compartir el código QR con terceros, intentar utilizar capturas de pantalla, duplicar códigos o intentar manipular, falsificar o evadir los mecanismos de firma y validación.
- El uso fraudulento del código QR podrá dar lugar a la suspensión de la cuenta y a los reportes internos que correspondan (*verificar con asesoría legal e institucional el alcance disciplinario aplicable*).

---

## 4. Reglas operativas específicas para los perfiles `BUS` y `ADMIN`

### 4.1. Perfil `BUS` (seguridad vial y operación)
- **Prioridad a la seguridad vial:** el conductor u operador debe cumplir en todo momento las normas de tránsito y **no debe manipular el dispositivo móvil mientras el vehículo se encuentre en movimiento** *(si el escaneo de códigos QR se realiza al subir los pasajeros, debe efectuarse únicamente con el bus detenido o por personal auxiliar autorizado; confirmar procedimiento operativo con la administración del servicio)*.
- El perfil `BUS` debe iniciar el viaje únicamente al comenzar el recorrido real y finalizarlo al concluir la ruta o el turno, evitando transmisiones de ubicación ajenas al servicio.
- Los registros de abordaje capturados sin conexión que permanezcan temporalmente en el dispositivo móvil deben mantenerse protegidos hasta su sincronización y no deben copiarse ni consultarse para fines distintos al servicio.

### 4.2. Perfil `ADMIN`
- El administrador solo puede utilizar el panel y consultar registros de viajes o abordajes para fines operativos, de soporte o de seguridad del transporte universitario.
- Queda prohibido exportar, difundir o utilizar la información de ubicaciones o abordajes para propósitos personales o ajenos al servicio.

---

## 5. Uso aceptable y prohibiciones generales

El usuario se compromete a hacer un uso lícito y respetuoso del servicio. En particular, está prohibido:

- Intentar suplantar la identidad de un bus enviando ubicaciones falsas o alteradas.
- Realizar peticiones automatizadas masivas, ingeniería inversa maliciosa, pruebas de intrusión no autorizadas o acciones que degraden la disponibilidad de la API o del servicio WebSocket.
- Utilizar la información de ubicación de los buses para acosar, vigilar o interferir con la actividad de los conductores, operadores o estudiantes.

---

## 6. Carácter estimativo de la información y disponibilidad del servicio

- **Estimaciones orientativas:** la ubicación en pantalla y la hora estimada de llegada dependen de la cobertura celular, la precisión del GPS del dispositivo emisor, las condiciones de tránsito y posibles desvíos imprevistos. Por ello, son valores aproximados y **no garantizan puntualidad ni disponibilidad de cupo en el bus**.
- **Sin garantía de continuidad:** el servicio puede experimentar interrupciones temporales por mantenimiento, actualizaciones técnicas o fallas de conectividad, sin que ello genere obligación de indemnización (*verificar con asesoría legal*).

---

## 7. Datos personales y menores de edad

El tratamiento de la información personal se rige por la **Política de Privacidad** y la **Autorización para el Tratamiento de Datos Personales** disponibles en la aplicación. El uso del servicio por parte de menores de edad queda sujeto a las reglas de autorización y edad mínima que se establezcan tras la revisión jurídica correspondiente (*verificar con asesoría legal*).

---

## 8. Propiedad intelectual y licencias de terceros

- La cartografía mostrada en el mapa propio incorpora datos abiertos de **OpenStreetMap**, sujetos a la licencia **ODbL** y a la atribución visible exigida (*ver `LICENCIAS_Y_ATRIBUCIONES.md`*).
- Las licencias del código fuente del proyecto, logotipos, fuentes tipográficas y librerías de terceros se detallan en `LICENCIAS_Y_ATRIBUCIONES.md`. El uso de la aplicación no otorga derechos de propiedad intelectual distintos al permiso de uso personal conforme a estos términos.

---

## 9. Suspensión y cancelación de cuentas

El responsable del servicio podrá suspender o cancelar temporal o definitivamente el acceso de cualquier cuenta ante el incumplimiento de estos términos, suplantación de identidad, fraude en el uso del código QR, abuso técnico de la plataforma o pérdida de la condición de miembro de la comunidad universitaria, sin perjuicio de las acciones de defensa de derechos que correspondan al titular de los datos (*verificar con asesoría legal*).

---

## 10. Legislación aplicable, soporte y modificaciones

- **Ley aplicable:** estos términos se rigen por las leyes de la República de Colombia (*verificar con asesoría legal la jurisdicción y cláusulas aplicables en caso de controversia*).
- **Contacto y soporte:** *[Correo electrónico o canal de soporte por definir]*.
- **Modificaciones:** el responsable podrá actualizar estos términos cuando cambien las funciones del servicio o los requisitos legales, notificando previamente a los usuarios dentro de la aplicación o por correo.
