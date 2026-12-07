/**
 * TuAntojo Ruta – Catálogos de valores permitidos (enums) del dominio.
 *
 * Archivo clásico (sin módulos ES) para que funcione igual en la página
 * (<script>) y en el Service Worker (importScripts). Todo cuelga del
 * namespace global TuAntojo.
 */
(function (root) {
  'use strict';

  var TA = root.TuAntojo = root.TuAntojo || {};

  function congelar(obj) {
    return Object.freeze(obj);
  }

  TA.Enums = congelar({
    /** Pedidos.metodoPago */
    METODO_PAGO: congelar({
      CONTADO: 'contado',
      CREDITO: 'credito'
    }),

    /** ObservacionesAnaquel.estadoExhibidor */
    ESTADO_EXHIBIDOR: congelar({
      OPTIMO: 'optimo',
      PARCIAL: 'parcial',
      VACIO: 'vacio',
      INVADIDO: 'invadido'
    }),

    /** RegistroVisita.validacionGeocerca */
    VALIDACION_GEOCERCA: congelar({
      EN_SITIO: 'en_sitio',
      FUERA_RANGO: 'fuera_rango',
      MANUAL: 'manual'
    }),

    /** Estado de sincronización de los registros del Outbox */
    ESTATUS_SYNC: congelar({
      PENDIENTE: 'pendiente',
      SINCRONIZADO: 'sincronizado',
      ERROR: 'error'
    }),

    /** Categorías del catálogo de dulces */
    CATEGORIA_PRODUCTO: congelar({
      DULCE_DE_LECHE: 'dulce_de_leche',
      CACAHUATE: 'cacahuate',
      TAMARINDO: 'tamarindo',
      AMARANTO: 'amaranto',
      COCO: 'coco',
      CRISTALIZADO: 'cristalizado',
      CHOCOLATE: 'chocolate',
      OTROS: 'otros'
    }),

    /** Devuelve los valores de un enum como arreglo. */
    valores: function (enumObj) {
      return Object.keys(enumObj).map(function (k) { return enumObj[k]; });
    }
  });
})(typeof globalThis !== 'undefined' ? globalThis : self);
