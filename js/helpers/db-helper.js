/**
 * TuAntojo Ruta – db-helper.js (Integrante 2: Motor de Persistencia).
 *
 * Mini-wrapper propio sobre IndexedDB, multi-store:
 *   catalogos       tiendas y productos para trabajar sin red
 *   outbox_visitas  cola de visitas (patrón Outbox)
 *   bitacora_local  registro de eventos
 *
 * Reglas del enunciado:
 *   - Sin librerías (Dexie, idb, PouchDB) y sin async/await: solo
 *     new Promise, .then(), .catch() y Promise.all().
 *   - onupgradeneeded crea stores e índices; cada escritura se da por
 *     terminada en tx.oncomplete (no en request.onsuccess) y los fallos
 *     se rechazan desde tx.onerror / tx.onabort.
 *   - RN-07: una visita 'sincronizado' no se edita ni se elimina sola;
 *     solo sale con purgarSincronizados().
 *
 * Funciona en la página y dentro de sw.js (importScripts): usa self,
 * nunca window ni document. Expone self.DB.
 *
 * Toma nombres, versión, stores e índices de TuAntojo.Esquema
 * (js/negocio/esquema-datos.js) si está cargado; si no, usa la copia
 * mínima de abajo para no depender del orden de carga en el SW.
 */
(function (global) {
  'use strict';

  var ESQUEMA_RESPALDO = {
    DB_NOMBRE: 'tuantojo-ruta',
    DB_VERSION: 1,
    OBJECT_STORES: [
      { nombre: 'catalogos', opciones: { keyPath: 'clave' },
        indices: [{ nombre: 'tipo', keyPath: 'tipo', opciones: { unique: false } }] },
      { nombre: 'outbox_visitas', opciones: { keyPath: 'idVisita' },
        indices: [
          { nombre: 'estatusSync', keyPath: 'estatusSync', opciones: { unique: false } },
          { nombre: 'idTienda', keyPath: 'idTienda', opciones: { unique: false } },
          { nombre: 'fechaCreacion', keyPath: 'fechaCreacion', opciones: { unique: false } }
        ] },
      { nombre: 'bitacora_local', opciones: { keyPath: 'idBitacora', autoIncrement: true },
        indices: [
          { nombre: 'idVisita', keyPath: 'idVisita', opciones: { unique: false } },
          { nombre: 'fecha', keyPath: 'fecha', opciones: { unique: false } },
          { nombre: 'tipo', keyPath: 'tipo', opciones: { unique: false } }
        ] }
    ]
  };

  var OUTBOX = 'outbox_visitas';
  var BITACORA = 'bitacora_local';
  var CATALOGOS = 'catalogos';

  var ESTATUS = { PENDIENTE: 'pendiente', SINCRONIZADO: 'sincronizado', ERROR: 'error' };

  var conexion = null; // Promise<IDBDatabase> compartida por todas las operaciones

  function esquema() {
    return (global.TuAntojo && global.TuAntojo.Esquema) || ESQUEMA_RESPALDO;
  }

  function errorRN07(idVisita) {
    var e = new Error('RN-07: la visita ' + idVisita + ' ya está sincronizada y no puede modificarse ni eliminarse. Usa "Purgar historial sincronizado".');
    e.name = 'VisitaInmutableError';
    return e;
  }

  /* ------------------------------ Apertura ----------------------------- */

  /**
   * Crea los stores e índices que falten. Se ejecuta dentro de la
   * transacción versionchange de onupgradeneeded, así que también sirve
   * para migrar: al subir DB_VERSION solo se agrega lo nuevo.
   */
  function crearEstructura(db, txUpgrade) {
    esquema().OBJECT_STORES.forEach(function (def) {
      var store = db.objectStoreNames.contains(def.nombre)
        ? txUpgrade.objectStore(def.nombre)
        : db.createObjectStore(def.nombre, def.opciones);
      (def.indices || []).forEach(function (ind) {
        if (!store.indexNames.contains(ind.nombre)) {
          store.createIndex(ind.nombre, ind.keyPath, ind.opciones);
        }
      });
    });
  }

  /** Resuelve la conexión (una sola por contexto: página o SW). */
  function abrir() {
    if (conexion) { return conexion; }

    conexion = new Promise(function (resolve, reject) {
      if (!global.indexedDB) {
        reject(new Error('Este navegador no soporta IndexedDB.'));
        return;
      }
      var cfg = esquema();
      var peticion = global.indexedDB.open(cfg.DB_NOMBRE, cfg.DB_VERSION);

      peticion.onupgradeneeded = function (evento) {
        crearEstructura(evento.target.result, evento.target.transaction);
      };

      peticion.onsuccess = function (evento) {
        var db = evento.target.result;
        // Otra pestaña o el SW abrió una versión nueva: cerramos para no bloquearla
        db.onversionchange = function () {
          db.close();
          conexion = null;
        };
        resolve(db);
      };

      peticion.onerror = function (evento) {
        conexion = null;
        reject(evento.target.error || new Error('No se pudo abrir IndexedDB.'));
      };

      peticion.onblocked = function () {
        console.warn('[DB] Apertura bloqueada: cierra otras pestañas de TuAntojo Ruta.');
      };
    });

    return conexion;
  }

  /**
   * Núcleo del wrapper. Abre una transacción sobre `stores` y entrega los
   * object stores a `trabajo`, que guarda su resultado en `salida.valor`.
   * La promesa resuelve SOLO en tx.oncomplete: hasta ese momento los
   * datos no están garantizados en disco.
   */
  function transaccion(stores, modo, trabajo) {
    return abrir().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx;
        try {
          tx = db.transaction(stores, modo);
        } catch (e) {
          reject(e);
          return;
        }
        var salida = { valor: undefined, error: null };

        tx.oncomplete = function () { resolve(salida.valor); };
        tx.onerror = function (evento) {
          reject(salida.error || (evento.target && evento.target.error) || tx.error);
        };
        tx.onabort = function () {
          reject(salida.error || tx.error || new Error('Transacción abortada.'));
        };

        var acceso = {};
        (Array.isArray(stores) ? stores : [stores]).forEach(function (nombre) {
          acceso[nombre] = tx.objectStore(nombre);
        });

        /** Aborta la transacción con un error propio (p. ej. RN-07). */
        function abortar(error) {
          salida.error = error;
          tx.abort();
        }

        try {
          trabajo(acceso, salida, abortar);
        } catch (e) {
          abortar(e);
        }
      });
    });
  }

  /* ------------------------- Operaciones básicas ------------------------ */

  function obtener(store, clave) {
    return transaccion(store, 'readonly', function (s, salida) {
      s[store].get(clave).onsuccess = function (e) { salida.valor = e.target.result || null; };
    });
  }

  function obtenerTodos(store) {
    return transaccion(store, 'readonly', function (s, salida) {
      s[store].getAll().onsuccess = function (e) { salida.valor = e.target.result || []; };
    });
  }

  function obtenerPorIndice(store, indice, valor) {
    return transaccion(store, 'readonly', function (s, salida) {
      s[store].index(indice).getAll(valor).onsuccess = function (e) { salida.valor = e.target.result || []; };
    });
  }

  function contar(store, indice, valor) {
    return transaccion(store, 'readonly', function (s, salida) {
      var origen = indice ? s[store].index(indice) : s[store];
      origen.count(valor).onsuccess = function (e) { salida.valor = e.target.result; };
    });
  }

  /**
   * Inserta o reemplaza (put). En outbox_visitas aplica RN-07: si ya
   * existe y está 'sincronizado', aborta. Resuelve la llave guardada.
   */
  function guardar(store, objeto) {
    return transaccion(store, 'readwrite', function (s, salida, abortar) {
      var os = s[store];
      function escribir() {
        os.put(objeto).onsuccess = function (e) { salida.valor = e.target.result; };
      }
      if (store !== OUTBOX) { escribir(); return; }

      os.get(objeto.idVisita).onsuccess = function (e) {
        var actual = e.target.result;
        if (actual && actual.estatusSync === ESTATUS.SINCRONIZADO) {
          abortar(errorRN07(objeto.idVisita));
          return;
        }
        escribir();
      };
    });
  }

  /** Guarda varios objetos en UNA transacción (todo o nada). */
  function guardarVarios(store, objetos) {
    return transaccion(store, 'readwrite', function (s, salida) {
      salida.valor = 0;
      objetos.forEach(function (obj) {
        s[store].put(obj).onsuccess = function () { salida.valor++; };
      });
    });
  }

  /** Elimina por llave. En outbox_visitas respeta RN-07. */
  function eliminar(store, clave) {
    return transaccion(store, 'readwrite', function (s, salida, abortar) {
      var os = s[store];
      if (store !== OUTBOX) {
        os.delete(clave);
        salida.valor = true;
        return;
      }
      os.get(clave).onsuccess = function (e) {
        var actual = e.target.result;
        if (!actual) { salida.valor = false; return; }
        if (actual.estatusSync === ESTATUS.SINCRONIZADO) {
          abortar(errorRN07(clave));
          return;
        }
        os.delete(clave);
        salida.valor = true;
      };
    });
  }

  /* ------------------------------ Outbox -------------------------------- */

  /**
   * Cambia el estatus de una visita dentro de UNA transacción (leer y
   * escribir juntos evita que la página y el SW se pisen):
   *   'sincronizado' -> fechaSincronizacion, sin ultimoError
   *   'error'        -> intentos + 1 y ultimoError
   * Copia el estatus también a registroVisita si existe. RN-07: una
   * visita ya sincronizada no cambia. Resuelve la visita actualizada.
   */
  function actualizarEstado(idVisita, estatus, mensajeError) {
    return transaccion(OUTBOX, 'readwrite', function (s, salida, abortar) {
      var os = s[OUTBOX];
      os.get(idVisita).onsuccess = function (e) {
        var visita = e.target.result;
        if (!visita) {
          abortar(new Error('No existe la visita ' + idVisita + ' en el Outbox.'));
          return;
        }
        if (visita.estatusSync === ESTATUS.SINCRONIZADO) {
          if (estatus === ESTATUS.SINCRONIZADO) { salida.valor = visita; return; } // idempotente
          abortar(errorRN07(idVisita));
          return;
        }

        var nueva = Object.assign({}, visita, { estatusSync: estatus });
        if (visita.registroVisita) {
          nueva.registroVisita = Object.assign({}, visita.registroVisita, { estatusSync: estatus });
        }
        if (estatus === ESTATUS.SINCRONIZADO) {
          nueva.fechaSincronizacion = new Date().toISOString();
          nueva.ultimoError = null;
        }
        if (estatus === ESTATUS.ERROR) {
          nueva.intentos = (visita.intentos || 0) + 1;
          nueva.ultimoError = mensajeError ? String(mensajeError) : (visita.ultimoError || 'Error al sincronizar');
        }

        os.put(nueva).onsuccess = function () { salida.valor = nueva; };
      };
    });
  }

  /** Visitas con estatus 'pendiente' (lo que falta mandar al servidor). */
  function obtenerPendientes() {
    return obtenerPorIndice(OUTBOX, 'estatusSync', ESTATUS.PENDIENTE);
  }

  /** Conteo por estatus para indicadores: { pendiente, sincronizado, error }. */
  function contarPorEstatus() {
    return Promise.all([
      contar(OUTBOX, 'estatusSync', ESTATUS.PENDIENTE),
      contar(OUTBOX, 'estatusSync', ESTATUS.SINCRONIZADO),
      contar(OUTBOX, 'estatusSync', ESTATUS.ERROR)
    ]).then(function (n) {
      return { pendiente: n[0], sincronizado: n[1], error: n[2] };
    });
  }

  /**
   * RN-07: única forma de sacar visitas sincronizadas de la bandeja.
   * Recorre el índice estatusSync con un cursor y borra en la misma
   * transacción. Resuelve cuántas se eliminaron.
   */
  function purgarSincronizados() {
    return transaccion(OUTBOX, 'readwrite', function (s, salida) {
      salida.valor = 0;
      var rango = global.IDBKeyRange.only(ESTATUS.SINCRONIZADO);
      s[OUTBOX].index('estatusSync').openCursor(rango).onsuccess = function (e) {
        var cursor = e.target.result;
        if (!cursor) { return; }
        cursor.delete();
        salida.valor++;
        cursor.continue();
      };
    });
  }

  /* ------------------------------ Bitácora ------------------------------ */

  /**
   * Agrega un evento. `detalle` puede ser texto u objeto; si trae
   * idVisita (o el texto empieza con un id VIS-…), se indexa.
   */
  function registrarBitacora(tipo, detalle) {
    var idVisita = null;
    if (detalle && typeof detalle === 'object' && detalle.idVisita) {
      idVisita = detalle.idVisita;
    } else if (typeof detalle === 'string') {
      var m = detalle.match(/\b[A-Z]{2,4}-\d{8}-\d{6}-[0-9A-F]{4}\b/);
      if (m) { idVisita = m[0]; }
    }
    var registro = {
      tipo: String(tipo),
      detalle: detalle === undefined ? null : detalle,
      fecha: new Date().toISOString()
    };
    if (idVisita) { registro.idVisita = idVisita; }
    return guardar(BITACORA, registro);
  }

  /** Últimos `limite` eventos de la bitácora, del más reciente al más viejo. */
  function obtenerBitacora(limite) {
    return transaccion(BITACORA, 'readonly', function (s, salida) {
      var max = limite || 50;
      salida.valor = [];
      s[BITACORA].index('fecha').openCursor(null, 'prev').onsuccess = function (e) {
        var cursor = e.target.result;
        if (!cursor || salida.valor.length >= max) { return; }
        salida.valor.push(cursor.value);
        cursor.continue();
      };
    });
  }

  /* ------------------------------ Catálogos ----------------------------- */

  function claveCatalogo(tipo, id) { return tipo + ':' + id; }

  /**
   * Reemplaza el catálogo de un tipo ('establecimiento' | 'producto') en
   * UNA transacción: borra los registros viejos de ese tipo y guarda los
   * nuevos, para que nunca quede un catálogo a medias.
   */
  function guardarCatalogo(tipo, lista, campoId) {
    var ahora = new Date().toISOString();
    return transaccion(CATALOGOS, 'readwrite', function (s, salida) {
      var os = s[CATALOGOS];
      salida.valor = 0;
      os.index('tipo').openCursor(global.IDBKeyRange.only(tipo)).onsuccess = function (e) {
        var cursor = e.target.result;
        if (cursor) {
          cursor.delete();
          cursor.continue();
          return;
        }
        lista.forEach(function (item) {
          var id = item[campoId];
          os.put({ clave: claveCatalogo(tipo, id), tipo: tipo, idNegocio: id, datos: item, actualizadoEn: ahora });
          salida.valor++;
        });
      };
    });
  }

  /** Resuelve el arreglo de datos guardados de un tipo de catálogo. */
  function obtenerCatalogo(tipo) {
    return obtenerPorIndice(CATALOGOS, 'tipo', tipo).then(function (registros) {
      return registros.map(function (r) { return r.datos; });
    });
  }

  /* ------------------------------ Utilidades ---------------------------- */

  /** Cierra la conexión (útil antes de borrar la base o en pruebas). */
  function cerrar() {
    if (!conexion) { return Promise.resolve(); }
    var pendiente = conexion;
    conexion = null;
    return pendiente.then(function (db) { db.close(); }, function () { /* nunca abrió */ });
  }

  global.DB = {
    ESTATUS: ESTATUS,
    abrir: abrir,
    cerrar: cerrar,
    // genéricas
    obtener: obtener,
    obtenerTodos: obtenerTodos,
    obtenerPorIndice: obtenerPorIndice,
    contar: contar,
    guardar: guardar,
    guardarVarios: guardarVarios,
    eliminar: eliminar,
    // outbox
    actualizarEstado: actualizarEstado,
    obtenerPendientes: obtenerPendientes,
    contarPorEstatus: contarPorEstatus,
    purgarSincronizados: purgarSincronizados,
    // bitácora
    registrarBitacora: registrarBitacora,
    obtenerBitacora: obtenerBitacora,
    // catálogos
    guardarCatalogo: guardarCatalogo,
    obtenerCatalogo: obtenerCatalogo
  };
})(self);
