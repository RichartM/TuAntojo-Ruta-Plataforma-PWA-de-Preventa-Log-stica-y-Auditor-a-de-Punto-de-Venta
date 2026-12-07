/**
 * TuAntojo Ruta – Configuración global (Integrante 1: Arquitectura Base).
 *
 * Script clásico compartido por la página (<script>) y el Service Worker
 * (importScripts). Expone self.CONFIG. Todas las rutas son relativas (./)
 * para que funcione en GitHub Pages bajo /<repo>/.
 */
(function (global) {
  'use strict';

  var HORA_MS = 60 * 60 * 1000;

  /** URL del backend desplegado (server/). Reemplazar al publicarlo. */
  var API_PRODUCCION = 'https://tuantojo-api-production.up.railway.app/api';

  global.CONFIG = Object.freeze({
    APP_NOMBRE: 'TuAntojo Ruta',

    /**
     * Versión del App Shell. Subirla en cada despliegue que cambie
     * archivos precacheados: el evento activate borra las cachés viejas.
     */
    VERSION: 'v1.1.0',

    /** Backend REST propio (Integrante 2/3 lo consumen). */
    API_BASE: (function () {
      var host = global.location ? global.location.hostname : '';
      return (host === 'localhost' || host === '127.0.0.1')
        ? 'http://localhost:3000/api'
        : API_PRODUCCION;
    })(),

    /** Prefijo común de todas las cachés de la app. */
    CACHE_PREFIJO: 'tuantojo',

    /** Políticas de la Cache API. */
    CACHE: Object.freeze({
      APP_SHELL: 'app-shell',
      CATALOGOS: 'catalogos',
      IMAGENES: 'imagenes',
      HISTORIAL: 'historial'
    }),

    /** Tiempo de vida de cada catálogo (Cache First con TTL). */
    TTL: Object.freeze({
      ESTABLECIMIENTOS_MS: 24 * HORA_MS,
      PRODUCTOS_MS: 12 * HORA_MS,
      DEFAULT_MS: 12 * HORA_MS
    }),

    /** Máximo de imágenes en caché antes de expulsar la más antigua (FIFO). */
    MAX_IMAGENES: 30,

    /** Cabecera con el instante en que se guardó la respuesta. */
    HEADER_TIMESTAMP: 'x-sw-timestamp',

    /** Network First: tiempo máximo de espera de red antes de usar caché. */
    TIMEOUT_RED_MS: 4000,

    /** Uso de cuota a partir del cual se dispara la limpieza (0–1). */
    UMBRAL_CUOTA: 0.8
  });
})(typeof self !== 'undefined' ? self : this);
