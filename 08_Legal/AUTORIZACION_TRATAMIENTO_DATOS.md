# Autorización para el tratamiento de datos personales (borrador)

> **BORRADOR.** Este documento es una propuesta inicial sujeta a revisión humana y asesoría legal antes de implementarse en la aplicación.
> No constituye asesoría jurídica. Donde existen aspectos por confirmar se indica expresamente **"verificar con asesoría legal"**.

Los textos incluidos aquí deben presentarse al titular **antes** de activar su cuenta o de ejecutar funciones que recolecten datos personales, de modo que la autorización sea previa, expresa e informada *(verificar con asesoría legal los requisitos exactos de validez de la firma o aceptación electrónica en Colombia, así como el flujo aplicable si existen estudiantes menores de edad)*.

---

## 1. Autorización para el perfil `USUARIO` (estudiantes y comunidad universitaria)

**Momento de presentación:** durante el registro de cuenta o en el primer inicio de sesión previo al uso de la plataforma (web, Android o iOS).

> **Texto propuesto (casilla de aceptación no premarcada):**
>
> Autorizo de manera previa, expresa e informada a *[Nombre del responsable por definir]* para tratar mis datos personales de acuerdo con la Política de Privacidad de **App Bus**, con las siguientes finalidades:
> 1. Crear, autenticar y administrar mi cuenta de **Usuario** (nombre, correo electrónico y credenciales de acceso).
> 2. Permitirme consultar en tiempo real la ubicación de los buses universitarios, sus rutas, paradas y horas estimadas de llegada.
> 3. Generar y validar mi **código QR dinámico firmado** al abordar un bus universitario, y registrar la fecha, hora, vehículo y viaje en el historial de abordaje con fines operativos y estadísticos del servicio.
> 4. Enviarme avisos o notificaciones sobre la cercanía de un bus o novedades del servicio, únicamente si decido activarlos.
> 5. Garantizar la seguridad informática, prevenir suplantaciones o copias de códigos QR y atender mis solicitudes como titular.
>
> Entiendo que el permiso de ubicación de mi propio teléfono o navegador es opcional, se solicita aparte mediante el control del sistema operativo (Android, iOS o navegador) para mostrar paradas cercanas y **no se envía ni se almacena en el servidor**.
>
> Conozco que tengo derecho a conocer, actualizar, rectificar y solicitar la supresión de mis datos personales, así como a revocar esta autorización (salvo en los casos en que exista una obligación legal o contractual de conservación, *verificar con asesoría legal*), escribiendo a *[correo o canal de privacidad por definir]*.

---

## 2. Autorización específica para el perfil `BUS` (conductores y personal operativo)

**Momento de presentación:** al asignar el rol `BUS` a la cuenta y antes de iniciar el primer turno o recorrido desde la aplicación móvil del conductor u operador.

> **Texto propuesto (casilla de aceptación específica para el perfil `BUS`):**
>
> En mi calidad de conductor u operador autorizado del vehículo asignado, autorizo de manera previa, expresa, específica e informada a *[Nombre del responsable por definir]* para tratar mis datos personales conforme a la Política de Privacidad de **App Bus**, con las siguientes finalidades:
> 1. Administrar mi cuenta con perfil **Bus**, autenticar el dispositivo empleado durante la operación y vincularlo con el vehículo y viaje asignados.
> 2. **Recoger y transmitir en tiempo real la ubicación geográfica (GPS) de mi dispositivo celular mientras mantenga un turno o viaje iniciado activamente**, con el único fin de mostrar la posición del bus a los usuarios autorizados (sin mostrar mi identidad personal a los pasajeros) y calcular los tiempos estimados de llegada a las paradas.
> 3. Registrar las marcas de inicio y finalización de cada viaje, así como las lecturas de códigos QR de los estudiantes que aborden el vehículo.
> 4. Almacenar de forma temporal y protegida en el dispositivo móvil los registros de abordaje capturados sin conexión a internet, exclusivamente hasta que se complete su sincronización automática con el servidor y se eliminen de la memoria local del teléfono.
>
> **Alcance temporal y límites del seguimiento:** declaro conocer que la transmisión de mi ubicación se encuentra estrictamente limitada a la duración de mi turno o viaje activo en la aplicación, y se detendrá al finalizar el recorrido o cerrar sesión. Se me ha informado que estos registros tendrán un tiempo limitado de conservación conforme a las reglas definidas en la Política de Privacidad.
>
> Conozco mis derechos a conocer, actualizar, rectificar y solicitar la supresión de mis datos, así como a revocar esta autorización o consultar las condiciones aplicables a mi relación con el servicio escribiendo a *[correo o canal de privacidad por definir]*. *(Verificar con asesoría legal las implicaciones laborales o contractuales si el celular utilizado es personal del conductor frente a un equipo institucional).*

---

## 3. Declaración y autorización para el perfil `ADMIN` (administradores)

**Momento de presentación:** al habilitar el rol `ADMIN` a un miembro del equipo responsable.

> **Texto propuesto:**
>
> Autorizo el tratamiento de mis datos de cuenta y autenticación (nombre, correo electrónico y registros de actividad administrativa) para acceder y operar el panel de administración de **App Bus**.
>
> Asimismo, me comprometo a mantener estricta confidencialidad sobre la información personal a la que tenga acceso en virtud de mi rol (cuentas, asignaciones de buses y registros de abordaje por QR), a consultarla únicamente para fines legítimos de gestión del transporte universitario y a no descargar, compartir ni divulgar ubicaciones ni historiales de abordaje fuera de los canales autorizados.

---

## 4. Requisitos técnicos para conservar la prueba de la autorización

Para poder demostrar que cada persona otorgó su consentimiento antes del tratamiento (*verificar con asesoría legal la forma y plazo exacto de conservación de esta evidencia*):

- El sistema debe registrar en la base de datos: identificador de la cuenta (`uuid`), versión exacta del texto de autorización y de la política aceptada, marca de tiempo en `UTC` y canal (web, Android o iOS).
- La casilla de aceptación nunca debe aparecer marcada por defecto.
- La autorización del perfil `BUS` sobre transmisión de ubicación durante el turno debe quedar registrada de forma diferenciada respecto a la autorización general de cuenta de usuario.
- Si se realizan cambios sustanciales en las finalidades o en los plazos de conservación, se deberá solicitar una nueva aceptación antes de continuar usando las funciones afectadas.
