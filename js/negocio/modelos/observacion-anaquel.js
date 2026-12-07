/**
 * TuAntojo Ruta – Modelo ObservacionesAnaquel (auditoría del exhibidor).
 *
 * Almacenamiento: IndexedDB (store "outbox_visitas").
 * Atributos: estadoExhibidor (optimo | parcial | vacio | invadido),
 *            comentarios, evidenciaFotoBase64 (comprimida),
 *            requiereMantenimiento
 *
 * evidenciaFotoBase64 es null cuando no se capturó foto; si existe debe
 * ser un data URL JPEG (salida del canvas de camera-helper.js). La
 * obligatoriedad de la foto (RN-05) vive en la capa de reglas de negocio.
 *
 * Requiere: enums.js, validadores.js
 */
(function (root) {
  'use strict';

  var TA = root.TuAntojo = root.TuAntojo || {};
  TA.Modelos = TA.Modelos || {};

  var CAMPOS = Object.freeze([
    'estadoExhibidor', 'comentarios', 'evidenciaFotoBase64', 'requiereMantenimiento'
  ]);

  var MAX_COMENTARIOS = 500;

  function crear(datos) {
    var V = TA.Validadores;
    var d = datos || {};
    var foto = V.texto(d.evidenciaFotoBase64);
    return {
      estadoExhibidor: V.texto(d.estadoExhibidor).toLowerCase(),
      comentarios: V.texto(d.comentarios),
      evidenciaFotoBase64: foto.length ? foto : null,
      requiereMantenimiento: d.requiereMantenimiento === true || d.requiereMantenimiento === 'true'
    };
  }

  function validar(o) {
    var V = TA.Validadores;
    var errores = [];

    if (!o || typeof o !== 'object') {
      return V.resultado(['La observación de anaquel debe ser un objeto.']);
    }
    if (!V.esValorEnum(o.estadoExhibidor, TA.Enums.ESTADO_EXHIBIDOR)) {
      errores.push('estadoExhibidor debe ser optimo, parcial, vacio o invadido.');
    }
    if (typeof o.comentarios !== 'string') {
      errores.push('comentarios debe ser texto (puede ir vacío).');
    } else if (o.comentarios.length > MAX_COMENTARIOS) {
      errores.push('comentarios no puede exceder ' + MAX_COMENTARIOS + ' caracteres.');
    }
    if (o.evidenciaFotoBase64 !== null && !V.esImagenBase64(o.evidenciaFotoBase64)) {
      errores.push('evidenciaFotoBase64 debe ser null o un data URL JPEG comprimido.');
    }
    if (!V.esBooleano(o.requiereMantenimiento)) {
      errores.push('requiereMantenimiento debe ser booleano.');
    }

    return V.resultado(errores);
  }

  /** Indica si la observación ya trae evidencia fotográfica. */
  function tieneEvidencia(o) {
    return !!(o && TA.Validadores.esImagenBase64(o.evidenciaFotoBase64));
  }

  TA.Modelos.ObservacionAnaquel = Object.freeze({
    CAMPOS: CAMPOS,
    MAX_COMENTARIOS: MAX_COMENTARIOS,
    crear: crear,
    validar: validar,
    tieneEvidencia: tieneEvidencia
  });
})(typeof globalThis !== 'undefined' ? globalThis : self);
