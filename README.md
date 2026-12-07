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

## Arquitectura base PWA

App Shell, `manifest.json`, Service Worker con estrategias de caché (Cache First con TTL, FIFO de imágenes, Network First para historial), instalación en Android/iOS y gestión de cuota: ver [docs/arquitectura-pwa.md](docs/arquitectura-pwa.md).

Para probar en local (el SW necesita HTTPS o `localhost`):

```bash
python3 -m http.server 8080
# abrir http://localhost:8080/
```

## Persistencia offline

IndexedDB con mini-wrapper propio (`js/helpers/db-helper.js`), patrón Outbox, RN-07 y catálogos sin conexión (`js/helpers/catalogo.js`): ver [docs/persistencia.md](docs/persistencia.md).

## Objetos de negocio

Las cinco entidades (Establecimientos, Productos, Pedidos, ObservacionesAnaquel y RegistroVisita), el documento del Outbox y el esquema de IndexedDB/Cache API están documentados en [docs/modelo-datos.md](docs/modelo-datos.md).

## Pruebas

```bash
npm test
```

## Reglas de negocio y panel

Reglas RN-01 a RN-05 como funciones puras (`js/negocio/reglas.js`), cálculo de pedidos con mayoreo y crédito (`js/negocio/calculo-pedido.js`), flujo de visita (`js/ui/visita.js`) e historial/panel de supervisión (`js/ui/panel.js`): ver [docs/reglas-negocio.md](docs/reglas-negocio.md).
