/**
 * TuAntojo Ruta – Documento VisitaOutbox.
 *
 * Es el registro que se guarda en el store "outbox_visitas" y se envía
 * por POST al backend. Agrupa en una sola unidad atómica las tres
 * entidades levantadas en campo:
 *
 *   {
 *     idVisita, idTienda, fechaCreacion, estatusSync,   <- copiados para índices
 *     intentos, ultimoError, fechaSincronizacion,       <- control del Outbox
 *     registroVisita,                                   <- RegistroVisita
 *     pedido,                                           <- Pedido | null
 *     observacionAnaquel                                <- ObservacionesAnaquel | null
 *   }
 *
 * Requiere: enums.js, validadores.js, modelos/pedido.js,
 *           modelos/observacion-anaquel.js, modelos/registro-visita.js
 */
(function (root) {
  'use strict';

  var TA = root.TuAntojo = root.TuAntojo || {};
  TA.Modelos = TA.Modelos || {};

  var CAMPOS = Object.freeze([
    'idVisita', 'idTienda', 'fechaCreacion', 'estatusSync', 'intentos',
    'ultimoError', 'fechaSincronizacion', 'registroVisita', 'pedido', 'observacionAnaquel'
  ]);

  function crear(datos) {
    var M = TA.Modelos;
    var d = datos || {};
    var registro = M.RegistroVisita.crear(d.registroVisita);
    var pedido = d.pedido ? M.Pedido.crear(Object.assign({ idTienda: registro.idTienda }, d.pedido)) : null;
    var observacion = d.observacionAnaquel ? M.ObservacionAnaquel.crear(d.observacionAnaquel) : null;

    return {
      idVisita: registro.idVisita,
      idTienda: registro.idTienda,
      fechaCreacion: pedido ? pedido.fechaCreacion : new Date().toISOString(),
      estatusSync: registro.estatusSync,
      intentos: 0,
      ultimoError: null,
      fechaSincronizacion: null,
      registroVisita: registro,
      pedido: pedido,
      observacionAnaquel: observacion
    };
  }

  function validar(doc) {
    var V = TA.Validadores;
    var M = TA.Modelos;
    var errores = [];

    if (!doc || typeof doc !== 'object') {
      return V.resultado(['El documento de visita debe ser un objeto.']);
    }

    function agregar(prefijo, res) {
      res.errores.forEach(function (e) { errores.push(prefijo + e); });
    }

    agregar('registroVisita: ', M.RegistroVisita.validar(doc.registroVisita));
    if (doc.pedido !== null) { agregar('pedido: ', M.Pedido.validar(doc.pedido)); }
    if (doc.observacionAnaquel !== null) {
      agregar('observacionAnaquel: ', M.ObservacionAnaquel.validar(doc.observacionAnaquel));
    }
    if (doc.pedido === null && doc.observacionAnaquel === null) {
      errores.push('La visita debe incluir un pedido, una observación de anaquel o ambos.');
    }

    var rv = doc.registroVisita || {};
    if (doc.idVisita !== rv.idVisita) { errores.push('idVisita no coincide con registroVisita.'); }
    if (doc.idTienda !== rv.idTienda) { errores.push('idTienda no coincide con registroVisita.'); }
    if (doc.estatusSync !== rv.estatusSync) { errores.push('estatusSync no coincide con registroVisita.'); }
    if (doc.pedido && doc.pedido.idTienda !== doc.idTienda) {
      errores.push('El pedido pertenece a otra tienda.');
    }
    if (!V.esEntero(doc.intentos) || doc.intentos < 0) { errores.push('intentos debe ser un entero >= 0.'); }

    return V.resultado(errores);
  }

  /**
   * Devuelve una copia con el nuevo estatus de sincronización aplicado
   * de forma consistente en el documento y en su registroVisita.
   */
  function conEstatus(doc, estatus, error) {
    var E = TA.Enums.ESTATUS_SYNC;
    var copia = Object.assign({}, doc);
    copia.registroVisita = Object.assign({}, doc.registroVisita, { estatusSync: estatus });
    copia.estatusSync = estatus;
    if (estatus === E.SINCRONIZADO) {
      copia.fechaSincronizacion = new Date().toISOString();
      copia.ultimoError = null;
    }
    if (estatus === E.ERROR) {
      copia.intentos = (doc.intentos || 0) + 1;
      copia.ultimoError = error ? String(error) : 'Error desconocido';
    }
    return copia;
  }

  TA.Modelos.VisitaOutbox = Object.freeze({
    CAMPOS: CAMPOS,
    crear: crear,
    validar: validar,
    conEstatus: conEstatus
  });
})(typeof globalThis !== 'undefined' ? globalThis : self);
