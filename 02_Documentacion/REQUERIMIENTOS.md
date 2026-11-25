# Requerimientos

> Lista inicial **por validar**. Se confirma o se descarta con el dueño del proyecto.

## Perfiles
- **Usuario:** ve la ubicación, las paradas y las rutas de los diferentes buses.
- **Administrador:** administra todo: rutas, paradas, buses, usuarios, roles y configuración.
- **Bus:** escanea el QR de los estudiantes que suben al bus para el registro de abordaje.

## Funcionales
| Id | Requerimiento | Perfil | Prioridad |
| --- | --- | --- | --- |
| RF-01 | Mostrar el mapa con las rutas y paradas de los diferentes buses | Usuario | Alta |
| RF-02 | Mostrar la ubicación de los buses casi en tiempo real | Usuario | Alta |
| RF-03 | Mostrar la hora estimada de llegada a cada parada | Usuario | Alta |
| RF-04 | Iniciar sesión y gestionar la cuenta | Todos | Media |
| RF-05 | Avisar cuando el bus esté cerca de una parada elegida | Usuario | Media |
| RF-06 | Enviar la posición del bus (según cómo se obtenga) | Bus | Alta |
| RF-07 | Panel de administración de rutas, paradas, buses, usuarios y roles | Administrador | Alta |
| RF-08 | Historial de recorridos | Administrador | Baja |
| RF-09 | Mostrar el código QR personal del estudiante para subir al bus | Usuario | Por definir |
| RF-10 | Escanear el QR de cada estudiante que entra al bus y dejar el registro de abordaje | Bus | Por definir |
| RF-11 | Consultar los registros de abordaje, con acceso restringido | Administrador | Por definir |

## No funcionales
| Id | Requerimiento | Meta (a definir) |
| --- | --- | --- |
| RNF-01 | Diseño nativo en Android e iOS | Cumplir las guías de cada sistema |
| RNF-02 | Un solo backend para todas las plataformas | Una API única |
| RNF-03 | Retraso de la ubicación en pantalla | Por definir (segundos) |
| RNF-04 | Usuarios simultáneos | Por definir (el ejemplo inicial pensaba en unos 500) |
| RNF-05 | Disponibilidad | Por definir |
| RNF-06 | Funcionar con mala conexión | Mostrar la última posición conocida y avisarlo |
| RNF-07 | Protección de datos personales | Ver 08_Legal y 07_Seguridad |
| RNF-08 | Accesibilidad (textos grandes, contraste, lector de pantalla) | Por definir |
