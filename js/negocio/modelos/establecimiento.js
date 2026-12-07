/**
 * TuAntojo Ruta – Modelo Establecimiento (tienda de abarrotes).
 *
 * Almacenamiento: Cache API (TTL 24h) + IndexedDB (store "catalogos").
 * Atributos: idTienda, nombreTienda, propietario, direccion,
 *            latitudRef, longitudRef, limiteCredito, activo
 *
 * Requiere: enums.js, validadores.js
 */
(function (root) {
  'use strict';

  var TA = root.TuAntojo = root.TuAntojo || {};
  TA.Modelos = TA.Modelos || {};

  var CAMPOS = Object.freeze([
    'idTienda', 'nombreTienda', 'propietario', 'direccion',
    'latitudRef', 'longitudRef', 'limiteCredito', 'activo'
  ]);

  /** Formato del código de tienda: TDA-0001 */
  var PATRON_ID = /^TDA-\d{4,}$/;

  function validar(e) {
    var V = TA.Validadores;
    var errores = [];

    if (!e || typeof e !== 'object') {
      return V.resultado(['El establecimiento debe ser un objeto.']);
    }
    if (!V.esTexto(e.idTienda) || !PATRON_ID.test(e.idTienda)) {
      errores.push('idTienda inválido (formato esperado TDA-0001).');
    }
    if (!V.esTexto(e.nombreTienda)) { errores.push('nombreTienda es obligatorio.'); }
    if (!V.esTexto(e.propietario)) { errores.push('propietario es obligatorio.'); }
    if (!V.esTexto(e.direccion)) { errores.push('direccion es obligatoria.'); }
    if (!V.esLatitud(e.latitudRef)) { errores.push('latitudRef debe estar entre -90 y 90.'); }
    if (!V.esLongitud(e.longitudRef)) { errores.push('longitudRef debe estar entre -180 y 180.'); }
    if (!V.esNumeroNoNegativo(e.limiteCredito)) { errores.push('limiteCredito debe ser un número >= 0.'); }
    if (!V.esBooleano(e.activo)) { errores.push('activo debe ser booleano.'); }

    return V.resultado(errores);
  }

  /**
   * Normaliza datos crudos (API, JSON o formulario) a la estructura
   * oficial. No lanza excepciones: usar validar() sobre el resultado.
   */
  function crear(datos) {
    var V = TA.Validadores;
    var d = datos || {};
    return {
      idTienda: V.texto(d.idTienda).toUpperCase(),
      nombreTienda: V.texto(d.nombreTienda),
      propietario: V.texto(d.propietario),
      direccion: V.texto(d.direccion),
      latitudRef: V.numero(d.latitudRef),
      longitudRef: V.numero(d.longitudRef),
      limiteCredito: V.redondear2(V.numero(d.limiteCredito)),
      activo: d.activo === undefined ? true : d.activo === true || d.activo === 'true'
    };
  }

  TA.Modelos.Establecimiento = Object.freeze({
    CAMPOS: CAMPOS,
    PATRON_ID: PATRON_ID,
    crear: crear,
    validar: validar
  });
})(typeof globalThis !== 'undefined' ? globalThis : self);
