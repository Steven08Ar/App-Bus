# Autorización para el tratamiento de datos personales (borrador)

> **BORRADOR.** Este documento es una propuesta inicial sujeta a revisión humana y asesoría legal antes de implementarse en la aplicación.
> No constituye asesoría jurídica. Donde existen aspectos por confirmar se indica expresamente **"verificar con asesoría legal"**.

Los textos incluidos aquí deben presentarse al titular **antes** de activar su cuenta o de ejecutar funciones que recolecten datos personales, de modo que la autorización sea previa, expresa e informada *(verificar con asesoría legal los requisitos exactos de validez de la firma o aceptación electrónica en Colombia, así como el flujo aplicable si existen estudiantes menores de edad)*.

---

## 1. Autorización para el perfil `USUARIO` (estudiantes y comunidad universitaria)

**Momento de presentación:** durante el registro de cuenta (`POST /api/v1/auth/register`) o en el primer inicio de sesión previo al uso de la plataforma (web, Android o iOS).

> **Texto propuesto (casilla de aceptación no premarcada):**
>
> Autorizo de manera previa, expresa e informada a *[Nombre del responsable por definir]* para tratar mis datos personales de acuerdo con la Política de Privacidad de **App Bus**, con las siguientes finalidades:
> 1. Crear, autenticar y administrar mi cuenta de **Usuario** (nombre, correo electrónico y credenciales protegidas).
> 2. Permitirme consultar en tiempo real la ubicación de los buses universitarios, sus rutas, paradas y horas estimadas de llegada.
> 3. Generar y validar mi **código QR dinámico firmado** (`ab1`) al abordar un bus universitario, y registrar la fecha, hora, vehículo, ruta y viaje en el historial de abordaje con fines operativos y estadísticos del servicio.
> 4. Enviarme avisos o notificaciones sobre la cercanía de un bus o novedades del servicio, únicamente si decido activarlos.
> 5. Garantizar la seguridad informática, prevenir suplantaciones o copias de códigos QR y atender mis solicitudes de consulta, exportación o supresión como titular.
>
> Entiendo que el permiso de ubicación de mi propio teléfono o navegador es opcional y se solicita aparte mediante el control del sistema operativo (Android, iOS o navegador) para centrar el mapa o buscar paradas cercanas. Si la consulta se procesa contra el servidor, mis coordenadas se usan únicamente en ese instante para calcular la distancia y **no se guardan en la base de datos ni en registros de la aplicación**.
>
> Conozco que tengo derecho a conocer, actualizar, rectificar, exportar y solicitar la supresión de mis datos personales (incluyendo las herramientas de exportación y eliminación disponibles en mi cuenta), así como a revocar esta autorización (salvo en los casos en que exista una obligación legal o contractual de conservación, *verificar con asesoría legal*), escribiendo a *[correo o canal de privacidad por definir]*.

---

## 2. Autorización específica para el perfil `BUS` (conductores y personal operativo)

**Momento de presentación:** al asignar el rol `BUS` a la cuenta y antes de iniciar el primer turno o viaje (`POST /api/v1/trips/start`) desde la aplicación móvil del conductor u operador.

> **Texto propuesto (casilla de aceptación específica para el perfil `BUS`):**
>
> En mi calidad de conductor u operador autorizado del vehículo asignado, autorizo de manera previa, expresa, específica e informada a *[Nombre del responsable por definir]* para tratar mis datos personales conforme a la Política de Privacidad de **App Bus**, con las siguientes finalidades:
> 1. Administrar mi cuenta con perfil **Bus**, autenticar el dispositivo empleado durante la operación y vincularlo con el vehículo y viaje asignados.
> 2. **Recoger y transmitir en tiempo real la ubicación geográfica (GPS) de mi dispositivo celular mientras mantenga un viaje iniciado activamente**, con el único fin de mostrar la posición del bus a los usuarios autorizados (sin revelar mi nombre, correo ni identificador personal a los pasajeros) y calcular los tiempos estimados de llegada a las paradas.
> 3. Registrar las marcas de inicio y finalización de cada viaje, así como las lecturas de códigos QR de los estudiantes que aborden el vehículo.
> 4. Almacenar de forma temporal y cifrada en el dispositivo móvil los registros de abordaje capturados sin conexión a internet, exclusivamente hasta que se complete su sincronización con el servidor y se eliminen de la memoria local del teléfono.
>
> **Alcance temporal y límites del seguimiento:** declaro conocer que el envío y aceptación de mi ubicación se encuentran estrictamente limitados a la duración de un viaje activo iniciado por mí en la aplicación, y se detendrán al finalizar o cancelar el recorrido. Se me ha informado que estos registros tendrán un tiempo limitado de conservación conforme a las reglas definidas en la Política de Privacidad y que puedo exportar mis registros o solicitar la supresión de mi cuenta cuando no tenga un viaje en curso.
>
> Conozco mis derechos a conocer, actualizar, rectificar y solicitar la supresión de mis datos, así como a revocar esta autorización o consultar las condiciones aplicables a mi relación con el servicio escribiendo a *[correo o canal de privacidad por definir]*. *(Verificar con asesoría legal las implicaciones laborales o contractuales si el celular utilizado es personal del conductor frente a un equipo institucional).*

---

## 3. Declaración y autorización para el perfil `ADMIN` (administradores)

**Momento de presentación:** al habilitar el rol `ADMIN` a un miembro del equipo responsable.

> **Texto propuesto:**
>
> Autorizo el tratamiento de mis datos de cuenta y autenticación (nombre, correo electrónico y registros de actividad administrativa en la bitácora de auditoría) para acceder y operar el panel de administración de **App Bus**.
>
> Asimismo, me comprometo a mantener estricta confidencialidad sobre la información personal a la que tenga acceso en virtud de mi rol (cuentas, asignaciones de buses, viajes, solicitudes de privacidad y registros de abordaje por QR), sabiendo que las consultas a registros de abordaje quedan auditadas, a utilizarla únicamente para fines legítimos de gestión del transporte universitario y a no descargar, compartir ni divulgar ubicaciones ni historiales de abordaje fuera de los canales autorizados.

---

## 4. Requisitos técnicos para conservar la prueba de la autorización

Para poder demostrar que cada persona otorgó su consentimiento antes del tratamiento (*verificar con asesoría legal la forma y plazo exacto de conservación de esta evidencia*):

- El flujo de registro (`POST /api/v1/auth/register`) y el de activación o primer viaje del perfil `BUS` (`POST /api/v1/trips/start`) deben validar y registrar en base de datos la versión exacta del texto aceptado, la marca de tiempo en `UTC` y el canal (web, Android o iOS).
- La casilla de aceptación nunca debe aparecer marcada por defecto.
- La autorización del perfil `BUS` sobre transmisión de ubicación durante el turno debe quedar registrada de forma diferenciada respecto a la autorización general de cuenta de usuario.
- Si se realizan cambios sustanciales en las finalidades o en los plazos de conservación, se deberá solicitar una nueva aceptación antes de continuar usando las funciones afectadas.
