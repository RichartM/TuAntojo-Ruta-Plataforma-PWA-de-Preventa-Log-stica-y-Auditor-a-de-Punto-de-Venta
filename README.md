# TuAntojo Ruta – Plataforma PWA de Preventa, Logística y Auditoría de Punto de Venta

PWA offline-first en JavaScript Vanilla para preventistas de TuAntojo: levantamiento de pedidos, auditoría de exhibidores y evidencia de visita con sincronización en segundo plano.

## Estructura

```
assets/        Iconos e imágenes (productos, tiendas)
css/           Hojas de estilo
data/          Catálogos semilla (establecimientos.json, productos.json)
docs/          Documentación técnica
js/core/       App Shell e instalabilidad
js/helpers/    db-helper, camera-helper, geo-helper
js/negocio/    Enums, validadores, esquema de datos y modelos
js/sync/       Outbox y Background Sync
js/ui/         Vistas y componentes de interfaz
server/        Backend REST ligero
tests/         Pruebas (node --test)
views/         Vistas HTML
```

## Objetos de negocio

Las cinco entidades (Establecimientos, Productos, Pedidos, ObservacionesAnaquel y RegistroVisita), el documento del Outbox y el esquema de IndexedDB/Cache API están documentados en [docs/modelo-datos.md](docs/modelo-datos.md).

## Pruebas

```bash
npm test
```
