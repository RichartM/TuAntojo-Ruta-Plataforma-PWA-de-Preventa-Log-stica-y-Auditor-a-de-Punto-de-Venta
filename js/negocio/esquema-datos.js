/**
 * TuAntojo Ruta – Esquema de almacenamiento local (IndexedDB + Cache API).
 *
 * Contrato compartido entre el motor de persistencia (db-helper.js), el
 * Service Worker (sw.js) y la lógica de negocio. Aquí NO se abre la base
 * de datos: solo se describe su forma para que todos usen los mismos
 * nombres de stores, índices, cachés y tiempos de vida.
 */
(function (root) {
  'use strict';

  var TA = root.TuAntojo = root.TuAntojo || {};

  var HORA_MS = 60 * 60 * 1000;

  var STORES = Object.freeze({
    CATALOGOS: 'catalogos',
    OUTBOX_VISITAS: 'outbox_visitas',
    BITACORA_LOCAL: 'bitacora_local'
  });

  /** Tipos de registro que viven en el store "catalogos". */
  var TIPO_CATALOGO = Object.freeze({
    ESTABLECIMIENTO: 'establecimiento',
    PRODUCTO: 'producto'
  });

  TA.Esquema = Object.freeze({
    DB_NOMBRE: 'tuantojo-ruta',
    DB_VERSION: 1,
    STORES: STORES,
    TIPO_CATALOGO: TIPO_CATALOGO,

    /**
     * Definición de object stores para onupgradeneeded.
     * Cada índice se llama igual que su keyPath (contrato del equipo:
     * DB.obtenerPorIndice('outbox_visitas', 'estatusSync', 'pendiente')).
     * catalogos      -> { clave: 'producto:TA-CAJ-001', tipo, idNegocio, datos, actualizadoEn }
     * outbox_visitas -> documento de VisitaOutbox (ver modelos/visita-outbox.js)
     * bitacora_local -> { idBitacora (auto), tipo, detalle, idVisita, fecha }
     */
    OBJECT_STORES: Object.freeze([
      Object.freeze({
        nombre: STORES.CATALOGOS,
        opciones: Object.freeze({ keyPath: 'clave' }),
        indices: Object.freeze([
          Object.freeze({ nombre: 'tipo', keyPath: 'tipo', opciones: Object.freeze({ unique: false }) })
        ])
      }),
      Object.freeze({
        nombre: STORES.OUTBOX_VISITAS,
        opciones: Object.freeze({ keyPath: 'idVisita' }),
        indices: Object.freeze([
          Object.freeze({ nombre: 'estatusSync', keyPath: 'estatusSync', opciones: Object.freeze({ unique: false }) }),
          Object.freeze({ nombre: 'idTienda', keyPath: 'idTienda', opciones: Object.freeze({ unique: false }) }),
          Object.freeze({ nombre: 'fechaCreacion', keyPath: 'fechaCreacion', opciones: Object.freeze({ unique: false }) })
        ])
      }),
      Object.freeze({
        nombre: STORES.BITACORA_LOCAL,
        opciones: Object.freeze({ keyPath: 'idBitacora', autoIncrement: true }),
        indices: Object.freeze([
          Object.freeze({ nombre: 'idVisita', keyPath: 'idVisita', opciones: Object.freeze({ unique: false }) }),
          Object.freeze({ nombre: 'fecha', keyPath: 'fecha', opciones: Object.freeze({ unique: false }) }),
          Object.freeze({ nombre: 'tipo', keyPath: 'tipo', opciones: Object.freeze({ unique: false }) })
        ])
      })
    ]),

    /** Cachés de la Cache API y su tiempo de vida. */
    CACHES: Object.freeze({
      ESTABLECIMIENTOS: Object.freeze({ nombre: 'tuantojo-establecimientos-v1', ttlMs: 24 * HORA_MS, recurso: './data/establecimientos.json' }),
      PRODUCTOS: Object.freeze({ nombre: 'tuantojo-productos-v1', ttlMs: 12 * HORA_MS, recurso: './data/productos.json' }),
      IMAGENES: Object.freeze({ nombre: 'tuantojo-imagenes-v1', maxElementos: 30 })
    }),

    /** Cabecera con el estampado de tiempo para el control de TTL. */
    HEADER_TIMESTAMP: 'x-sw-timestamp',

    /** Etiqueta de Background Sync del Outbox. */
    SYNC_TAG: 'sync-visitas',

    /** Construye la clave primaria de un registro del store catalogos. */
    claveCatalogo: function (tipo, idNegocio) {
      return tipo + ':' + idNegocio;
    },

    /** Envuelve un Establecimiento/Producto para guardarlo en catalogos. */
    registroCatalogo: function (tipo, idNegocio, datos, fecha) {
      return {
        clave: tipo + ':' + idNegocio,
        tipo: tipo,
        idNegocio: idNegocio,
        datos: datos,
        actualizadoEn: (fecha || new Date()).toISOString()
      };
    }
  });
})(typeof globalThis !== 'undefined' ? globalThis : self);
