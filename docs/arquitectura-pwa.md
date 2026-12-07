# Arquitectura Base, Cache API e Instalabilidad

Módulo del Integrante 1. Todo es JavaScript Vanilla, sin `async/await` y con rutas relativas (`./`) para funcionar en GitHub Pages bajo `https://<usuario>.github.io/<repo>/`.

## Archivos

| Archivo | Responsabilidad |
|---|---|
| `index.html` | App Shell: encabezado, selector de rol, vistas, navegación inferior y contenedores para los demás módulos |
| `css/app.css` | Estilos mobile first con *safe areas* de iPhone |
| `manifest.json` | Instalabilidad: `standalone`, `start_url: ./index.html`, `scope: ./`, iconos 192/512 y maskable |
| `assets/icons/` | `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png` (180), `favicon-32.png` |
| `js/config.js` | `CONFIG` compartido por la página y `sw.js` (versión, API, cachés, TTL, FIFO, umbral de cuota) |
| `js/app.js` | Router por hash y rol, indicador online/offline, avisos (`App.avisar`) y registro del Service Worker |
| `js/core/instalacion.js` | `beforeinstallprompt` en Android/Chrome e instrucciones para iOS/Safari |
| `js/core/almacenamiento.js` | `storage.persist()`, `storage.estimate()` y limpieza automática |
| `sw.js` | Precache, control de versiones y estrategias de caché |
| `views/offline.html` | Respaldo de navegación sin red |

## Vistas y roles

| Vista (`#hash`) | Rol | Contenedores para otros módulos |
|---|---|---|
| `#ruta` | Preventista | `#lista-tiendas` |
| `#visita` | Preventista | `#contenedor-prepermiso`, `#estado-ubicacion`, `#form-pedido`, `#form-anaquel`, `video#camara-preview`, `#btn-cerrar-visita` |
| `#historial` | Preventista | `#lista-historial`, `#btn-purgar` |
| `#panel` | Supervisor | `#panel-indicadores` |
| `#ajustes` | Ambos | `#estado-cuota`, `#btn-limpiar-cache` |

Eventos que emite el App Shell en `window`: `app-lista`, `vista-cambiada` (`{ vista, rol }`) y `rol-cambiado` (`{ rol }`).

API pública: `App.avisar(mensaje, { accion, alAccionar, duracionMs })`, `App.mostrarVista(nombre)`, `App.obtenerRol()`, `App.serviceWorkerListo()`.

## Estrategias de caché (`sw.js`)

| Recurso | Estrategia | Caché |
|---|---|---|
| App Shell (HTML, CSS, JS, iconos) | Precache en `install` + Cache First | `tuantojo-app-shell-<versión>` |
| `data/establecimientos.json`, `/api/establecimientos` | Cache First con TTL de 24 h | `tuantojo-catalogos-<versión>` |
| `data/productos.json`, `/api/productos` | Cache First con TTL de 12 h | `tuantojo-catalogos-<versión>` |
| Imágenes de productos y tiendas | Cache First, máximo 30 elementos con expulsión FIFO | `tuantojo-imagenes-<versión>` |
| `/api/visitas`, `/api/historial` (GET) | Network First (4 s) con respaldo en caché | `tuantojo-historial-<versión>` |
| `POST` | No se intercepta: lo maneja el Outbox y Background Sync | — |

### TTL

Al guardar una respuesta se clona con la cabecera `x-sw-timestamp` (milisegundos). Al leerla, si `Date.now() - x-sw-timestamp` supera el TTL se pide a la red; si no hay red se sirve la copia vencida para no dejar al preventista sin catálogo.

### FIFO

`Cache.keys()` devuelve las entradas en orden de inserción. Después de cada imagen nueva se eliminan las primeras hasta quedar en `CONFIG.MAX_IMAGENES` (30). Una imagen que se refresca se borra antes de reinsertarse para que pase al final de la fila.

### Control de versiones

Todas las cachés llevan `CONFIG.VERSION`. En `activate` se borran con `Promise.all()` las de versiones anteriores y se llama a `clients.claim()`. Cuando hay una versión nueva en espera, la app muestra el aviso **Actualizar**, que envía `ACTIVAR_NUEVA_VERSION` al SW (`skipWaiting`).

> Al desplegar cambios en archivos precacheados, o al integrar los módulos de otros integrantes, hay que subir `CONFIG.VERSION` en `js/config.js`.

### Módulos de otros integrantes

`sw.js` hace `importScripts('./js/config.js')` y, si existen, `./js/helpers/db-helper.js` y `./js/sync/sw-sync.js` (en ese orden, como lo requiere `sw-sync.js`). También precachea `db-helper.js`, `geo-helper.js`, `camera-helper.js`, `sync-manager.js` y `sw-sync.js` solo si ya están en la rama desplegada, así la instalación no se rompe mientras se integran.

## Instalabilidad

- **Android/Chrome:** `beforeinstallprompt` se captura con `preventDefault()` y se muestra el botón propio **Instalar**; `appinstalled` lo oculta.
- **iOS/Safari:** se detecta iPhone/iPad (incluido iPadOS que se anuncia como Mac) y se muestran instrucciones visuales: Compartir → Agregar a inicio. Se incluyen `apple-touch-icon`, `apple-mobile-web-app-capable` y `<video autoplay playsinline muted>` para la vista de cámara.
- En modo `standalone` no se ofrece instalar.

## Cuota de almacenamiento

`js/core/almacenamiento.js` pide almacenamiento persistente, muestra uso y cuota en **Ajustes** y, si el uso supera `CONFIG.UMBRAL_CUOTA` (80%), envía `LIMPIAR_CACHE` al SW. El SW recorta imágenes en orden FIFO, borra catálogos vencidos y responde por `MessageChannel` con `{ imagenesEliminadas, catalogosEliminados }`.

## Checklist de despliegue en GitHub Pages

1. Settings → Pages → rama `main` (o `develop` para pruebas), carpeta `/ (root)`.
2. Abrir la URL HTTPS, DevTools → Application: Manifest sin advertencias y Service Worker activo.
3. Network → Offline y recargar: la app debe abrir desde caché.
4. En Android instalar con el botón **Instalar**; en iPhone con Safari → Compartir → Agregar a inicio.
