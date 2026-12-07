# Objetos de Negocio y Estructura de Datos

TuAntojo Ruta gestiona cinco entidades que se sincronizan entre la PWA (IndexedDB + Cache API) y el backend REST propio.

Todos los modelos son scripts clásicos de JavaScript Vanilla (sin frameworks, sin `async/await`) que se registran en el namespace global `TuAntojo`, por lo que funcionan igual en la página (`<script>`) que en el Service Worker (`importScripts`).

Cada modelo expone:

| Función | Descripción |
|---|---|
| `crear(datos)` | Normaliza datos crudos (API, JSON o formulario) a la estructura oficial. No lanza excepciones. |
| `validar(obj)` | Devuelve `{ valido: boolean, errores: string[] }` para mostrar en la UI. |
| `CAMPOS` | Lista ordenada de atributos de la entidad. |

## Orden de carga

```html
<script src="./js/negocio/enums.js"></script>
<script src="./js/negocio/validadores.js"></script>
<script src="./js/negocio/esquema-datos.js"></script>
<script src="./js/negocio/modelos/establecimiento.js"></script>
<script src="./js/negocio/modelos/producto.js"></script>
<script src="./js/negocio/modelos/pedido.js"></script>
<script src="./js/negocio/modelos/observacion-anaquel.js"></script>
<script src="./js/negocio/modelos/registro-visita.js"></script>
<script src="./js/negocio/modelos/visita-outbox.js"></script>
```

## Entidades

| Entidad | Almacenamiento local | Archivo |
|---|---|---|
| Establecimientos | Cache API (TTL 24h) + IndexedDB `catalogos` | `js/negocio/modelos/establecimiento.js` |
| Productos | Cache API (TTL 12h) + IndexedDB `catalogos` | `js/negocio/modelos/producto.js` |
| Pedidos | IndexedDB `outbox_visitas` | `js/negocio/modelos/pedido.js` |
| ObservacionesAnaquel | IndexedDB `outbox_visitas` | `js/negocio/modelos/observacion-anaquel.js` |
| RegistroVisita | IndexedDB `outbox_visitas` | `js/negocio/modelos/registro-visita.js` |

### Establecimiento

| Atributo | Tipo | Regla |
|---|---|---|
| `idTienda` | string | Formato `TDA-0001` |
| `nombreTienda` | string | Obligatorio |
| `propietario` | string | Obligatorio |
| `direccion` | string | Obligatoria |
| `latitudRef` | number | -90 a 90 |
| `longitudRef` | number | -180 a 180 |
| `limiteCredito` | number | >= 0, 2 decimales |
| `activo` | boolean | `true` por defecto |

Datos semilla: `data/establecimientos.json`.

### Producto

| Atributo | Tipo | Regla |
|---|---|---|
| `sku` | string | Formato `TA-XXX-000` |
| `nombre` | string | Obligatorio |
| `categoria` | string | Valor de `Enums.CATEGORIA_PRODUCTO` |
| `precioUnitario` | number | > 0 |
| `precioMayoreo` | number | > 0 y <= `precioUnitario` |
| `minimoMayoreo` | integer | >= 2 |
| `imagenUrl` | string | URL absoluta o ruta relativa `./` |
| `stockDisponible` | integer | >= 0 |

Datos semilla: `data/productos.json`.

### Pedido

| Atributo | Tipo | Regla |
|---|---|---|
| `folioLocal` | string | Se genera offline: `PED-AAAAMMDD-HHMMSS-XXXX` |
| `idTienda` | string | Obligatorio |
| `fechaCreacion` | string | ISO 8601 |
| `items[]` | array | Al menos una partida, sin SKU repetido |
| `items[].sku` | string | Obligatorio |
| `items[].cantidad` | integer | > 0 |
| `items[].precioAplicado` | number | > 0 |
| `items[].subtotal` | number | `cantidad × precioAplicado` |
| `totalPedido` | number | Suma de subtotales |
| `metodoPago` | string | `contado` \| `credito` |

El modelo garantiza la coherencia aritmética. La elección del precio de mayoreo (RN-03) y el límite de crédito (RN-04) se aplican en la capa de reglas de negocio.

### ObservacionesAnaquel

| Atributo | Tipo | Regla |
|---|---|---|
| `estadoExhibidor` | string | `optimo` \| `parcial` \| `vacio` \| `invadido` |
| `comentarios` | string | Máximo 500 caracteres |
| `evidenciaFotoBase64` | string \| null | Data URL JPEG comprimido (canvas, máx. 800 px, calidad 0.7) |
| `requiereMantenimiento` | boolean | `false` por defecto |

### RegistroVisita

| Atributo | Tipo | Regla |
|---|---|---|
| `idVisita` | string | Se genera offline: `VIS-AAAAMMDD-HHMMSS-XXXX` |
| `idTienda` | string | Obligatorio |
| `coordenadas` | object \| null | `{ lat, lng, precisionMetros }`; `null` solo en validación manual |
| `validacionGeocerca` | string | `en_sitio` \| `fuera_rango` \| `manual` |
| `estatusSync` | string | `pendiente` \| `sincronizado` \| `error` |

`RegistroVisita.crearCoordenadas()` acepta directamente el `GeolocationPosition` que entrega `navigator.geolocation`.

## Documento del Outbox (`VisitaOutbox`)

Una visita de campo se guarda como un solo documento en `outbox_visitas` y se envía en un solo `POST`, para que pedido, observación y evidencia de presencia viajen juntos:

```json
{
  "idVisita": "VIS-20261207-101500-3A9F",
  "idTienda": "TDA-0001",
  "fechaCreacion": "2026-12-07T16:15:00.000Z",
  "estatusSync": "pendiente",
  "intentos": 0,
  "ultimoError": null,
  "fechaSincronizacion": null,
  "registroVisita": { "idVisita": "VIS-...", "idTienda": "TDA-0001", "coordenadas": { "lat": 18.8541, "lng": -99.2277, "precisionMetros": 10 }, "validacionGeocerca": "en_sitio", "estatusSync": "pendiente" },
  "pedido": { "folioLocal": "PED-...", "idTienda": "TDA-0001", "fechaCreacion": "...", "items": [{ "sku": "TA-CAJ-001", "cantidad": 12, "precioAplicado": 42, "subtotal": 504 }], "totalPedido": 504, "metodoPago": "contado" },
  "observacionAnaquel": { "estadoExhibidor": "parcial", "comentarios": "falta cajeta", "evidenciaFotoBase64": null, "requiereMantenimiento": false }
}
```

`VisitaOutbox.conEstatus(doc, estatus, error)` cambia el estatus de forma consistente en el documento y en su `registroVisita`, incrementa `intentos` en error y marca `fechaSincronizacion` al sincronizar.

## Esquema de IndexedDB (`js/negocio/esquema-datos.js`)

Base de datos `tuantojo-ruta`, versión 1.

| Store | keyPath | Índices |
|---|---|---|
| `catalogos` | `clave` (`producto:TA-CAJ-001`, `establecimiento:TDA-0001`) | `tipo` |
| `outbox_visitas` | `idVisita` | `estatusSync`, `idTienda`, `fechaCreacion` |
| `bitacora_local` | `idBitacora` (autoIncrement) | `idVisita`, `fecha`, `tipo` |

Cada índice se llama igual que su `keyPath`, que es el nombre que usan `db-helper.js`, `sw-sync.js` y `sync-manager.js`.

## Cache API

| Caché | Recurso | Política |
|---|---|---|
| `tuantojo-establecimientos-v1` | `./data/establecimientos.json` | TTL 24h |
| `tuantojo-productos-v1` | `./data/productos.json` | TTL 12h |
| `tuantojo-imagenes-v1` | Imágenes de productos | Máximo 30 elementos (FIFO) |

El tiempo de guardado se marca con la cabecera `x-sw-timestamp`. La etiqueta de Background Sync es `sync-visitas`.

## Pruebas

```bash
npm test
```

Usa el runner nativo de Node (`node --test`), sin dependencias.
