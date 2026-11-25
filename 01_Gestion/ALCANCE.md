# Alcance del proyecto

## Objetivo
Que cualquier persona de la comunidad universitaria pueda ver, desde su celular o la web, **dónde está el bus
universitario**, **por dónde pasa**, **en qué paradas se detiene** y **cuánto falta para que llegue**.

## Decisiones tomadas
- App con **diseño nativo para cada plataforma**: Android e iOS, cada una con el aspecto y los gestos propios de su sistema.
- **Un solo backend** compartido por Android, iOS y la web.
- **Tres perfiles**: Usuario, Administrador y Bus (ver abajo).
- **Objetivo de mapa propio**, sin depender de Google Maps ni de otros proveedores de pago. Se está evaluando cómo
  hacerlo y si conviene frente a las alternativas.

## Perfiles
| Perfil | Quién es | Qué hace |
| --- | --- | --- |
| **Usuario** | Estudiantes y comunidad universitaria | Ve la ubicación, las paradas y las rutas de los diferentes buses. Presenta su código QR al subir al bus. |
| **Administrador** | Responsables del servicio | Administra todo: rutas, paradas, buses, usuarios, roles y configuración general. |
| **Bus** | El bus y su personal (conductor u operador) | Escanea el QR de cada estudiante que entra al bus para el registro de abordaje. |

## Dentro del alcance (candidato a primera versión, por validar)
- Ver el mapa del área metropolitana de Bucaramanga con las rutas y paradas de los diferentes buses.
- Ver la ubicación de los buses casi en tiempo real.
- Ver la hora estimada de llegada a una parada.
- Aplicación del Bus: escaneo del QR de los estudiantes y, según se decida, envío de la posición del bus.
- Registro de abordaje por QR (detalles por definir: quién escanea, qué se guarda y por cuánto tiempo).
- Panel web de administración (rutas, paradas, buses, usuarios y roles).
- Cuentas de usuario y protección de los datos personales.

## Fuera del alcance de la primera versión (candidato)
- Pagos, cobros o venta de tickets.
- Registro de pasajeros por RFID.
- Predicción de retrasos con inteligencia artificial.
- Navegación por voz.

## Fuera del alcance en general
- No es un producto comercial: **no hay presupuesto de ventas, contrato con cliente, SLA ni acta de entrega**.

## Supuestos y preguntas abiertas
Ver las decisiones pendientes del proyecto. Pendientes importantes: cuántos buses y rutas hay, cómo se obtiene la
posición del bus (teléfono del conductor o dispositivo GPS) y quién puede ver la ubicación.
