/**
 * TuAntojo Ruta – Service Worker (Integrante 1: App Shell y Cache API).
 *
 * Sin async/await: toda la asincronía usa Promise, .then(), .catch()
 * y Promise.all(). Rutas relativas a la ubicación de sw.js (./).
 */
'use strict';

importScripts('./js/config.js');

/* --------------------------------------------------------------------------
 * Módulos opcionales de otros integrantes. Si aún no existen en la rama
 * desplegada, el SW sigue funcionando (no se rompe la instalación).
 * Orden exigido por sw-sync.js: config.js → db-helper.js → sw-sync.js
 * ------------------------------------------------------------------------ */
['./js/helpers/db-helper.js', './js/sync/sw-sync.js'].forEach(function (ruta) {
  try {
    importScripts(ruta);
  } catch (error) {
    console.warn('[SW] Módulo opcional no disponible:', ruta);
  }
});

var VERSION = CONFIG.VERSION;

function nombreCache(tipo) {
  return CONFIG.CACHE_PREFIJO + '-' + tipo + '-' + VERSION;
}

var CACHE_APP_SHELL = nombreCache(CONFIG.CACHE.APP_SHELL);

/** Archivos indispensables: si uno falla, la instalación falla. */
var APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './css/app.css',
  './js/config.js',
  './js/app.js',
  './views/offline.html',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
  './assets/icons/apple-touch-icon.png',
  './assets/icons/favicon-32.png',
  './js/negocio/enums.js',
  './js/negocio/validadores.js',
  './js/negocio/esquema-datos.js',
  './js/negocio/modelos/establecimiento.js',
  './js/negocio/modelos/producto.js',
  './js/negocio/modelos/pedido.js',
  './js/negocio/modelos/observacion-anaquel.js',
  './js/negocio/modelos/registro-visita.js',
  './js/negocio/modelos/visita-outbox.js'
];

/**
 * Módulos de los demás integrantes: se precachean si existen. Al
 * integrarlos solo hay que subir CONFIG.VERSION para refrescar la caché.
 */
var APP_SHELL_OPCIONAL = [
  './js/helpers/db-helper.js',
  './js/helpers/geo-helper.js',
  './js/helpers/camera-helper.js',
  './js/sync/sync-manager.js',
  './js/sync/sw-sync.js'
];

/* ================================ INSTALL ================================ */

function precacheOpcional(cache) {
  return Promise.all(APP_SHELL_OPCIONAL.map(function (ruta) {
    return cache.add(ruta).catch(function () {
      console.warn('[SW] No se precacheó (aún no existe):', ruta);
    });
  }));
}

self.addEventListener('install', function (evento) {
  evento.waitUntil(
    caches.open(CACHE_APP_SHELL)
      .then(function (cache) {
        return cache.addAll(APP_SHELL).then(function () {
          return precacheOpcional(cache);
        });
      })
      .then(function () {
        console.log('[SW] App Shell precacheado', VERSION);
      })
  );
});

/* =============================== ACTIVATE =============================== */

/**
 * Control de versiones: borra en paralelo (Promise.all) todas las cachés
 * de la app que no pertenezcan a la versión actual.
 */
self.addEventListener('activate', function (evento) {
  evento.waitUntil(
    caches.keys()
      .then(function (nombres) {
        return Promise.all(nombres
          .filter(function (nombre) {
            return nombre.indexOf(CONFIG.CACHE_PREFIJO + '-') === 0 &&
              nombre.slice(-VERSION.length - 1) !== '-' + VERSION;
          })
          .map(function (nombre) {
            console.log('[SW] Eliminando caché obsoleta:', nombre);
            return caches.delete(nombre);
          }));
      })
      .then(function () {
        return self.clients.claim();
      })
  );
});

/* ================================ FETCH ================================= */

/** App Shell: Cache First; navegaciones sin red caen a index.html u offline. */
function cacheFirstAppShell(request) {
  return caches.match(request, { ignoreSearch: request.mode === 'navigate' })
    .then(function (enCache) {
      return enCache || fetch(request);
    })
    .catch(function () {
      if (request.mode === 'navigate') {
        return caches.match('./index.html').then(function (shell) {
          return shell || caches.match('./views/offline.html');
        });
      }
      return Response.error();
    });
}

self.addEventListener('fetch', function (evento) {
  var request = evento.request;
  if (request.method !== 'GET') { return; }

  var url = new URL(request.url);
  if (url.origin !== self.location.origin) { return; }

  evento.respondWith(cacheFirstAppShell(request));
});

/* =============================== MENSAJES =============================== */

self.addEventListener('message', function (evento) {
  var datos = evento.data || {};
  if (datos.tipo === 'ACTIVAR_NUEVA_VERSION') {
    self.skipWaiting();
  }
});
