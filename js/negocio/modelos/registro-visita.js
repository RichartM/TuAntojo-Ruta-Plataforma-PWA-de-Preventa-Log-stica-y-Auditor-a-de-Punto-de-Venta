/**
 * TuAntojo Ruta – Modelo RegistroVisita (evidencia de presencia en tienda).
 *
 * Almacenamiento: IndexedDB (store "outbox_visitas").
 * Atributos: idVisita, idTienda,
 *            coordenadas (lat, lng, precisionMetros),
 *            validacionGeocerca (en_sitio | fuera_rango | manual),
 *            estatusSync (pendiente | sincronizado | error)
 *
 * coordenadas es null únicamente cuando validacionGeocerca = 'manual'
 * (Plan B por permiso rechazado o falla de GPS).
 *
 * Requiere: enums.js, validadores.js
 */
(function (root) {
  'use strict';

  var TA = root.TuAntojo = root.TuAntojo || {};
  TA.Modelos = TA.Modelos || {};

  var CAMPOS = Object.freeze([
    'idVisita', 'idTienda', 'coordenadas', 'validacionGeocerca', 'estatusSync'
  ]);
  var CAMPOS_COORDENADAS = Object.freeze(['lat', 'lng', 'precisionMetros']);
  var PREFIJO_VISITA = 'VIS';

  /**
   * Convierte un GeolocationPosition (o un objeto {lat, lng,
   * precisionMetros}) a la estructura de coordenadas del modelo.
   */
  function crearCoordenadas(origen) {
    var V = TA.Validadores;
    if (!origen) { return null; }
    var c = origen.coords || origen;
    return {
      lat: V.numero(c.lat !== undefined ? c.lat : c.latitude),
      lng: V.numero(c.lng !== undefined ? c.lng : c.longitude),
      precisionMetros: V.redondear2(V.numero(
        c.precisionMetros !== undefined ? c.precisionMetros : c.accuracy
      ))
    };
  }

  function crear(datos) {
    var V = TA.Validadores;
    var E = TA.Enums;
    var d = datos || {};
    var coords = crearCoordenadas(d.coordenadas);
    return {
      idVisita: V.esTexto(d.idVisita) ? V.texto(d.idVisita) : V.generarId(PREFIJO_VISITA),
      idTienda: V.texto(d.idTienda).toUpperCase(),
      coordenadas: coords,
      validacionGeocerca: V.texto(d.validacionGeocerca).toLowerCase() ||
        (coords ? '' : E.VALIDACION_GEOCERCA.MANUAL),
      estatusSync: V.texto(d.estatusSync).toLowerCase() || E.ESTATUS_SYNC.PENDIENTE
    };
  }

  function validarCoordenadas(c) {
    var V = TA.Validadores;
    var errores = [];
    if (!c || typeof c !== 'object') { return ['coordenadas debe ser un objeto {lat, lng, precisionMetros}.']; }
    if (!V.esLatitud(c.lat)) { errores.push('coordenadas.lat inválida.'); }
    if (!V.esLongitud(c.lng)) { errores.push('coordenadas.lng inválida.'); }
    if (!V.esNumeroNoNegativo(c.precisionMetros)) {
      errores.push('coordenadas.precisionMetros debe ser un número >= 0.');
    }
    return errores;
  }

  function validar(r) {
    var V = TA.Validadores;
    var E = TA.Enums;
    var errores = [];

    if (!r || typeof r !== 'object') {
      return V.resultado(['El registro de visita debe ser un objeto.']);
    }
    if (!V.esTexto(r.idVisita)) { errores.push('idVisita es obligatorio.'); }
    if (!V.esTexto(r.idTienda)) { errores.push('idTienda es obligatorio.'); }
    if (!V.esValorEnum(r.validacionGeocerca, E.VALIDACION_GEOCERCA)) {
      errores.push('validacionGeocerca debe ser en_sitio, fuera_rango o manual.');
    }
    if (r.coordenadas === null) {
      if (r.validacionGeocerca !== E.VALIDACION_GEOCERCA.MANUAL) {
        errores.push('Sin coordenadas la validacionGeocerca debe ser "manual".');
      }
    } else {
      errores = errores.concat(validarCoordenadas(r.coordenadas));
    }
    if (!V.esValorEnum(r.estatusSync, E.ESTATUS_SYNC)) {
      errores.push('estatusSync debe ser pendiente, sincronizado o error.');
    }

    return V.resultado(errores);
  }

  TA.Modelos.RegistroVisita = Object.freeze({
    CAMPOS: CAMPOS,
    CAMPOS_COORDENADAS: CAMPOS_COORDENADAS,
    PREFIJO_VISITA: PREFIJO_VISITA,
    crear: crear,
    crearCoordenadas: crearCoordenadas,
    validar: validar
  });
})(typeof globalThis !== 'undefined' ? globalThis : self);
