# Motor de Persistencia (IndexedDB + Patrón Outbox)

Módulo del Integrante 2. `js/helpers/db-helper.js` es un mini-wrapper propio sobre IndexedDB, sin librerías y sin `async/await`, que comparten la página y el Service Worker. `js/helpers/catalogo.js` lo usa para tener tiendas y productos disponibles en Modo Avión.

## Base de datos

`tuantojo-ruta`, versión 1. Stores e índices salen de `TuAntojo.Esquema` (`js/negocio/esquema-datos.js`); cada índice se llama igual que su `keyPath`.

| Store | Llave | Índices | Contenido |
|---|---|---|---|
| `catalogos` | `clave` (`producto:TA-CAJ-001`) | `tipo` | `{ clave, tipo, idNegocio, datos, actualizadoEn }` |
| `outbox_visitas` | `idVisita` | `estatusSync`, `idTienda`, `fechaCreacion` | Visitas de campo (documento `VisitaOutbox`) |
| `bitacora_local` | `idBitacora` (autoIncrement) | `idVisita`, `fecha`, `tipo` | `{ tipo, detalle, idVisita?, fecha }` |

## Cómo funciona el wrapper

1. `abrir()` hace `indexedDB.open()` una sola vez por contexto y guarda la promesa. `onupgradeneeded` crea los stores e índices que falten, así que subir `DB_VERSION` sirve como migración.
2. `transaccion(stores, modo, trabajo)` envuelve cada operación en `new Promise`. **Resuelve en `tx.oncomplete`**, no en `request.onsuccess`: hasta ese evento los datos no están garantizados. Rechaza en `tx.onerror` y `tx.onabort`.
3. Leer y escribir una visita ocurre en la misma transacción (`actualizarEstado`, `guardar`, `eliminar`), así la página y el SW no se pisan.
4. `onversionchange` cierra la conexión para no bloquear una versión nueva abierta por otra pestaña o por el SW.

## API (`self.DB`)

| Función | Resuelve | Notas |
|---|---|---|
| `guardar(store, obj)` | llave | En `outbox_visitas` rechaza si la visita ya está `sincronizado` (RN-07) |
| `guardarVarios(store, lista)` | cantidad | Una sola transacción |
| `obtener(store, llave)` | objeto o `null` | |
| `obtenerTodos(store)` | arreglo | |
| `obtenerPorIndice(store, índice, valor)` | arreglo | `('outbox_visitas', 'estatusSync', 'pendiente')` |
| `contar(store, índice?, valor?)` | número | |
| `eliminar(store, llave)` | `true` / `false` | En `outbox_visitas` respeta RN-07 |
| `actualizarEstado(idVisita, estatus, error?)` | visita actualizada | `error` suma `intentos` y guarda `ultimoError`; `sincronizado` pone `fechaSincronizacion` |
| `obtenerPendientes()` | arreglo | Atajo del índice `estatusSync` |
| `contarPorEstatus()` | `{ pendiente, sincronizado, error }` | Para el panel |
| `purgarSincronizados()` | cantidad | Única forma de quitar visitas sincronizadas (RN-07) |
| `registrarBitacora(tipo, detalle)` | llave | `detalle` texto u objeto; indexa `idVisita` si lo trae |
| `obtenerBitacora(límite)` | arreglo | Más reciente primero |
| `guardarCatalogo(tipo, lista, campoId)` | cantidad | Reemplaza el catálogo de ese tipo en una transacción |
| `obtenerCatalogo(tipo)` | arreglo | |

## Estados del Outbox

| Estatus | Cuándo | Qué se puede hacer |
|---|---|---|
| `pendiente` | Al guardar la visita; falla de red o 5xx | Reintentar (Background Sync o respaldo `online`), descartar |
| `error` | El servidor rechazó los datos (4xx) | Revisar `ultimoError`, descartar |
| `sincronizado` | El servidor confirmó | Nada (RN-07); solo **Purgar historial sincronizado** |

## Catálogos (`self.Catalogo`)

- `cargar()`: descarga tiendas y productos en paralelo (el SW aplica Cache First con TTL), los normaliza con los modelos y los guarda. Sin red resuelve con lo guardado (`{ origen: 'local' }`); solo rechaza si no hay red ni datos.
- `tiendas()` y `productos()`: leen de IndexedDB.
- Las URLs están en `Catalogo.FUENTES`; para usar otro archivo se pone al inicio de la lista.

## Orden de carga

Página: `config.js` → modelos de `js/negocio/` → `db-helper.js` → `catalogo.js` → módulos de sync y UI → `app.js`.

Service Worker: `importScripts('./js/config.js')`, luego `esquema-datos.js`, `db-helper.js` y `sw-sync.js`.
