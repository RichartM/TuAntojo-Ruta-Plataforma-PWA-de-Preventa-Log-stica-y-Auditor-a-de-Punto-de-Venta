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
 * Orden: config.js → esquema-datos.js → db-helper.js → sw-sync.js
 * ------------------------------------------------------------------------ */
['./js/negocio/esquema-datos.js', './js/helpers/db-helper.js', './js/sync/sw-sync.js'].forEach(function (ruta) {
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
  './js/core/instalacion.js',
  './js/core/almacenamiento.js',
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
  './js/negocio/modelos/visita-outbox.js',
  // Integrante 4: reglas de negocio, cálculo de pedidos y vistas
  './css/negocio.css',
  './js/negocio/reglas.js',
  './js/negocio/calculo-pedido.js',
  './js/ui/visita.js',
  './js/ui/panel.js'
];

/**
 * Módulos de los demás integrantes: se precachean si existen. Al
 * integrarlos solo hay que subir CONFIG.VERSION para refrescar la caché.
 */
var APP_SHELL_OPCIONAL = [
  './js/helpers/db-helper.js',
  './js/helpers/catalogo.js',
  './js/helpers/geo-helper.js',
  './js/helpers/camera-helper.js',
  './js/sync/sync-manager.js',
  './js/sync/sw-sync.js'
];

/* ================================ INSTALL ================================ */

/**
 * Petición que ignora la caché HTTP del navegador (cache: 'reload').
 * GitHub Pages responde con max-age=600: sin esto, una versión nueva del SW
 * podía precachear archivos viejos que el navegador aún tenía guardados.
 */
function sinCacheHttp(ruta) {
  return new Request(ruta, { cache: 'reload' });
}

function precacheOpcional(cache) {
  return Promise.all(APP_SHELL_OPCIONAL.map(function (ruta) {
    return cache.add(sinCacheHttp(ruta)).catch(function () {
      console.warn('[SW] No se precacheó (aún no existe):', ruta);
    });
  }));
}

self.addEventListener('install', function (evento) {
  evento.waitUntil(
    caches.open(CACHE_APP_SHELL)
      .then(function (cache) {
        return cache.addAll(APP_SHELL.map(sinCacheHttp)).then(function () {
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

var CACHE_CATALOGOS = nombreCache(CONFIG.CACHE.CATALOGOS);
var CACHE_IMAGENES = nombreCache(CONFIG.CACHE.IMAGENES);
var CACHE_HISTORIAL = nombreCache(CONFIG.CACHE.HISTORIAL);

/** TTL por recurso de catálogo (Cache First con expiración). */
function ttlDe(url) {
  if (/establecimientos(\.json)?$/.test(url.pathname)) { return CONFIG.TTL.ESTABLECIMIENTOS_MS; }
  if (/productos(\.json)?$/.test(url.pathname)) { return CONFIG.TTL.PRODUCTOS_MS; }
  return CONFIG.TTL.DEFAULT_MS;
}

function esCatalogo(url) {
  return /\/data\/[^/]+\.json$/.test(url.pathname) ||
    /\/api\/(establecimientos|productos)\/?$/.test(url.pathname);
}

function esImagen(request, url) {
  return request.destination === 'image' ||
    /\.(png|jpe?g|webp|gif|svg)$/i.test(url.pathname);
}

function esHistorial(url) {
  return /\/api\/visitas/.test(url.pathname) || /\/api\/historial/.test(url.pathname);
}

/**
 * Copia la respuesta agregando la cabecera x-sw-timestamp con la hora de
 * guardado. Resuelve la nueva Response lista para cache.put().
 */
function estampar(respuesta) {
  return respuesta.clone().blob().then(function (cuerpo) {
    var cabeceras = new Headers(respuesta.headers);
    cabeceras.set(CONFIG.HEADER_TIMESTAMP, String(Date.now()));
    return new Response(cuerpo, {
      status: respuesta.status,
      statusText: respuesta.statusText,
      headers: cabeceras
    });
  });
}

function haExpirado(respuesta, ttlMs) {
  var guardado = parseInt(respuesta.headers.get(CONFIG.HEADER_TIMESTAMP), 10);
  return !guardado || (Date.now() - guardado) > ttlMs;
}

/** Guarda en caché una respuesta válida (status 200 o opaca) con timestamp. */
function guardar(nombre, request, respuesta) {
  if (!respuesta || (!respuesta.ok && respuesta.type !== 'opaque')) {
    return Promise.resolve(respuesta);
  }
  var paraCache = respuesta.type === 'opaque' ? Promise.resolve(respuesta.clone()) : estampar(respuesta);
  return Promise.all([caches.open(nombre), paraCache]).then(function (r) {
    return r[0].put(request, r[1]);
  }).then(function () {
    return respuesta;
  });
}

/**
 * Expulsión FIFO: Cache.keys() devuelve las entradas en orden de inserción,
 * así que se eliminan las primeras hasta quedar en `maximo`.
 */
function recortarFIFO(nombre, maximo) {
  return caches.open(nombre).then(function (cache) {
    return cache.keys().then(function (llaves) {
      var sobrantes = llaves.slice(0, Math.max(0, llaves.length - maximo));
      return Promise.all(sobrantes.map(function (llave) {
        return cache.delete(llave);
      })).then(function () {
        return sobrantes.length;
      });
    });
  });
}

/**
 * Catálogos: Cache First con TTL. Si la copia está vigente se usa; si
 * expiró se pide a la red y, si no hay red, se sirve la copia vencida.
 */
function cacheFirstConTTL(request, url) {
  var ttl = ttlDe(url);
  return caches.open(CACHE_CATALOGOS).then(function (cache) {
    return cache.match(request).then(function (enCache) {
      if (enCache && !haExpirado(enCache, ttl)) {
        return enCache;
      }
      return fetch(request)
        .then(function (deRed) {
          return guardar(CACHE_CATALOGOS, request, deRed);
        })
        .catch(function (error) {
          if (enCache) {
            console.warn('[SW] Sin red: se sirve catálogo vencido', url.pathname);
            return enCache;
          }
          throw error;
        });
    });
  });
}

/** Imágenes: Cache First con TTL y límite FIFO de CONFIG.MAX_IMAGENES. */
function cacheFirstImagen(request) {
  return caches.open(CACHE_IMAGENES).then(function (cache) {
    return cache.match(request).then(function (enCache) {
      if (enCache && !haExpirado(enCache, CONFIG.TTL.PRODUCTOS_MS)) {
        return enCache;
      }
      return fetch(request)
        .then(function (deRed) {
          if (enCache) {
            // Se borra antes de reinsertar para que pase al final de la fila FIFO
            return cache.delete(request).then(function () { return deRed; });
          }
          return deRed;
        })
        .then(function (deRed) {
          return guardar(CACHE_IMAGENES, request, deRed);
        })
        .then(function (deRed) {
          return recortarFIFO(CACHE_IMAGENES, CONFIG.MAX_IMAGENES).then(function () {
            return deRed;
          });
        })
        .catch(function (error) {
          if (enCache) { return enCache; }
          throw error;
        });
    });
  });
}

/** fetch con tiempo límite para no dejar esperando al preventista. */
function fetchConTiempo(request, ms) {
  return new Promise(function (resolve, reject) {
    var temporizador = setTimeout(function () {
      reject(new Error('Tiempo de espera de red agotado'));
    }, ms);
    fetch(request).then(function (respuesta) {
      clearTimeout(temporizador);
      resolve(respuesta);
    }, function (error) {
      clearTimeout(temporizador);
      reject(error);
    });
  });
}

/** Historial: Network First; si no hay red, la última copia guardada. */
function networkFirst(request) {
  return fetchConTiempo(request, CONFIG.TIMEOUT_RED_MS)
    .then(function (deRed) {
      return guardar(CACHE_HISTORIAL, request, deRed);
    })
    .catch(function () {
      return caches.open(CACHE_HISTORIAL).then(function (cache) {
        return cache.match(request);
      }).then(function (enCache) {
        return enCache || new Response(JSON.stringify({ sinConexion: true, visitas: [] }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' }
        });
      });
    });
}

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

/** Rutas del App Shell precacheadas (para no tratarlas como imágenes). */
var RUTAS_APP_SHELL = APP_SHELL.concat(APP_SHELL_OPCIONAL).map(function (ruta) {
  return new URL(ruta, self.location.href).pathname;
});

self.addEventListener('fetch', function (evento) {
  var request = evento.request;
  if (request.method !== 'GET') { return; } // POST del Outbox: lo maneja sync

  var url = new URL(request.url);
  var mismoOrigen = url.origin === self.location.origin;
  var esApi = url.href.indexOf(CONFIG.API_BASE) === 0;

  if (esApi && esHistorial(url)) {
    evento.respondWith(networkFirst(request));
  } else if ((mismoOrigen || esApi) && esCatalogo(url)) {
    evento.respondWith(cacheFirstConTTL(request, url));
  } else if (mismoOrigen && RUTAS_APP_SHELL.indexOf(url.pathname) !== -1) {
    evento.respondWith(cacheFirstAppShell(request));
  } else if (esImagen(request, url)) {
    evento.respondWith(cacheFirstImagen(request));
  } else if (mismoOrigen) {
    evento.respondWith(cacheFirstAppShell(request));
  }
});

/* =============================== MENSAJES =============================== */

/** Borra del caché de catálogos las entradas cuyo TTL ya venció. */
function borrarCatalogosVencidos() {
  return caches.open(CACHE_CATALOGOS).then(function (cache) {
    return cache.keys().then(function (llaves) {
      return Promise.all(llaves.map(function (llave) {
        return cache.match(llave).then(function (respuesta) {
          if (respuesta && haExpirado(respuesta, ttlDe(new URL(llave.url)))) {
            return cache.delete(llave);
          }
          return false;
        });
      }));
    }).then(function (resultados) {
      return resultados.filter(Boolean).length;
    });
  });
}

function responder(evento, datos) {
  if (evento.ports && evento.ports[0]) { evento.ports[0].postMessage(datos); }
}

self.addEventListener('message', function (evento) {
  var datos = evento.data || {};

  if (datos.tipo === 'ACTIVAR_NUEVA_VERSION') {
    self.skipWaiting();
  }

  // Gestión de cuota: limpieza FIFO solicitada por js/core/almacenamiento.js
  if (datos.tipo === 'LIMPIAR_CACHE') {
    var conservar = typeof datos.conservarImagenes === 'number' ? datos.conservarImagenes : CONFIG.MAX_IMAGENES;
    evento.waitUntil(
      Promise.all([recortarFIFO(CACHE_IMAGENES, conservar), borrarCatalogosVencidos()])
        .then(function (r) {
          responder(evento, { ok: true, imagenesEliminadas: r[0], catalogosEliminados: r[1] });
        })
        .catch(function (error) {
          responder(evento, { ok: false, imagenesEliminadas: 0, catalogosEliminados: 0, error: String(error) });
        })
    );
  }
});
