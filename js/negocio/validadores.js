/**
 * TuAntojo Ruta – Validadores y utilidades compartidas por los modelos.
 *
 * Cada validador devuelve true/false; los modelos acumulan los mensajes
 * en un arreglo de errores para mostrarlos en la UI.
 */
(function (root) {
  'use strict';

  var TA = root.TuAntojo = root.TuAntojo || {};

  function esTexto(v) {
    return typeof v === 'string' && v.trim().length > 0;
  }

  function esNumero(v) {
    return typeof v === 'number' && isFinite(v);
  }

  function esNumeroNoNegativo(v) {
    return esNumero(v) && v >= 0;
  }

  function esNumeroPositivo(v) {
    return esNumero(v) && v > 0;
  }

  function esEntero(v) {
    return esNumero(v) && Math.floor(v) === v;
  }

  function esEnteroPositivo(v) {
    return esEntero(v) && v > 0;
  }

  function esBooleano(v) {
    return typeof v === 'boolean';
  }

  function esLatitud(v) {
    return esNumero(v) && v >= -90 && v <= 90;
  }

  function esLongitud(v) {
    return esNumero(v) && v >= -180 && v <= 180;
  }

  function esFechaIso(v) {
    return esTexto(v) && !isNaN(Date.parse(v));
  }

  function esValorEnum(v, enumObj) {
    return Object.keys(enumObj).some(function (k) { return enumObj[k] === v; });
  }

  /** Acepta URLs absolutas (http/https) o relativas (./ ../ /). */
  function esUrl(v) {
    return esTexto(v) && /^(https?:\/\/|\.{0,2}\/)/.test(v.trim());
  }

  /** Data URL de imagen JPEG (salida de canvas.toDataURL('image/jpeg', 0.7)). */
  function esImagenBase64(v) {
    return esTexto(v) && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(v);
  }

  /** Redondeo monetario a 2 decimales evitando errores de punto flotante. */
  function redondear2(n) {
    return Math.round((n + Number.EPSILON) * 100) / 100;
  }

  function texto(v) {
    return typeof v === 'string' ? v.trim() : '';
  }

  function numero(v) {
    var n = typeof v === 'string' ? parseFloat(v) : v;
    return esNumero(n) ? n : NaN;
  }

  function dosDigitos(n) {
    return (n < 10 ? '0' : '') + n;
  }

  /**
   * Genera un identificador local único y legible:
   * PREFIJO-AAAAMMDD-HHMMSS-XXXX  (ej. PED-20261207-153012-4F9A)
   */
  function generarId(prefijo, fecha) {
    var d = fecha || new Date();
    var aleatorio = Math.floor(Math.random() * 0x10000).toString(16).toUpperCase();
    while (aleatorio.length < 4) { aleatorio = '0' + aleatorio; }
    return [
      prefijo,
      '' + d.getFullYear() + dosDigitos(d.getMonth() + 1) + dosDigitos(d.getDate()),
      dosDigitos(d.getHours()) + dosDigitos(d.getMinutes()) + dosDigitos(d.getSeconds()),
      aleatorio
    ].join('-');
  }

  /** Estructura estándar de resultado de validación. */
  function resultado(errores) {
    return { valido: errores.length === 0, errores: errores };
  }

  TA.Validadores = Object.freeze({
    esTexto: esTexto,
    esNumero: esNumero,
    esNumeroNoNegativo: esNumeroNoNegativo,
    esNumeroPositivo: esNumeroPositivo,
    esEntero: esEntero,
    esEnteroPositivo: esEnteroPositivo,
    esBooleano: esBooleano,
    esLatitud: esLatitud,
    esLongitud: esLongitud,
    esFechaIso: esFechaIso,
    esValorEnum: esValorEnum,
    esUrl: esUrl,
    esImagenBase64: esImagenBase64,
    redondear2: redondear2,
    texto: texto,
    numero: numero,
    generarId: generarId,
    resultado: resultado
  });
})(typeof globalThis !== 'undefined' ? globalThis : self);
