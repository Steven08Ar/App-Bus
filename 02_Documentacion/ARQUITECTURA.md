# Arquitectura

## Decidido
- Un **backend único** que atiende a Android, iOS y la web.
- Aplicaciones móviles con **diseño nativo** por plataforma.
- Tres perfiles: **Usuario**, **Administrador** y **Bus** (escaneo del QR de abordaje).

## Pendiente de decidir
- Cómo se construyen las apps: dos apps nativas (Kotlin y Swift) o un framework multiplataforma adaptado a cada sistema.
- Tecnología del backend, de la base de datos y del servicio de tiempo real.
- Motor del mapa propio y de rutas.
- Cómo se obtiene la posición del bus.

## Esquema general (a completar)
```
[Bus: escaneo QR / posición] --> [Backend: API + tiempo real] <-- [Usuario: Android, iOS, web]
                                              |              <-- [Administrador: panel web]
                                       [Base de datos]   [Mapa propio]
```

Cuando se decida, se añaden aquí el diagrama detallado, los componentes y el flujo de datos.
