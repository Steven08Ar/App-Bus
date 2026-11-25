# Alcance del proyecto

## Objetivo
Que cualquier persona de la comunidad universitaria pueda ver, desde su celular o la web, **dónde está el bus
universitario**, **por dónde pasa**, **en qué paradas se detiene** y **cuánto falta para que llegue**.

## Decisiones tomadas
- App con **diseño nativo para cada plataforma**: Android e iOS, cada una con el aspecto y los gestos propios de su sistema.
- **Un solo backend** compartido por Android, iOS y la web.
- **Mapa propio**, sin depender de Google Maps ni de otros proveedores de pago.

## Dentro del alcance (candidato a primera versión, por validar)
- Ver el mapa del área metropolitana de Bucaramanga con las rutas y paradas del bus.
- Ver la ubicación del bus casi en tiempo real.
- Ver la hora estimada de llegada a una parada.
- Aplicación para el conductor que envía la posición del bus.
- Panel web de administración (rutas, paradas, buses, usuarios).
- Cuentas de usuario y protección de los datos personales.

## Fuera del alcance de la primera versión (candidato)
- Pagos, cobros o venta de tickets.
- Registro de pasajeros por QR o RFID.
- Predicción de retrasos con inteligencia artificial.
- Navegación por voz.

## Fuera del alcance en general
- No es un producto comercial: **no hay presupuesto de ventas, contrato con cliente, SLA ni acta de entrega**.

## Supuestos y preguntas abiertas
Ver las decisiones pendientes del proyecto. Pendientes importantes: cuántos buses y rutas hay, cómo se obtiene la
posición del bus (teléfono del conductor o dispositivo GPS) y quién puede ver la ubicación.
