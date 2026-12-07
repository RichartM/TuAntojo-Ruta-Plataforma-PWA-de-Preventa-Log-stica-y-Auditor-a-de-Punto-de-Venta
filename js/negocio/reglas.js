/**
 * reglas.js — Reglas de negocio de TuAntojo Ruta (Integrante 4).
 *
 * Funciones PURAS: no tocan el DOM, ni IndexedDB, ni la red.
 * Así se pueden probar aisladas y reutilizar desde la interfaz.
 *
 *   RN-01  validarPresencia / validarPlanB
 *   RN-02  evaluarGeocerca / validarMotivoFueraRango
 *   RN-03  precioAplicado
 *   RN-04  validarCredito
 *   RN-05  requiereFoto / validarEvidencia
 *   (RN-06 vive en camera-helper.js y RN-07 en db-helper.js)
 *
 * Los modelos de develop (TuAntojo.Modelos.*) validan la ESTRUCTURA de los
 * datos; este archivo valida las REGLAS COMERCIALES que esos modelos delegan.
 *
 * Se expone como self.Reglas (script clásico, sin módulos).
 */
(function (global) {
  'use strict';

  /* ---------- Constantes del negocio ---------- */

  var RADIO_GEOCERCA_M = 150;       // RN-02: distancia máxima a la tienda
  var PRECISION_MAXIMA_M = 50;      // RN-02: sólo se evalúa con accuracy <= 50 m
  var MIN_CARACTERES_MOTIVO = 10;   // RN-02: motivo "fuera de rango" con contenido real

  var ESTADOS_EXHIBIDOR = ['optimo', 'parcial', 'vacio', 'invadido'];
  var ESTADOS_CON_FOTO = ['vacio', 'invadido'];  // RN-05
  var METODOS_PAGO = ['contado', 'credito'];

  // RN-01: justificaciones válidas del Plan B manual
  var MOTIVOS_PLAN_B = [
    { valor: 'permiso_denegado', etiqueta: 'El permiso de ubicación fue rechazado' },
    { valor: 'gps_sin_senal', etiqueta: 'El GPS no obtuvo señal (tiempo agotado)' },
    { valor: 'precision_insuficiente', etiqueta: 'La precisión del GPS es insuficiente (> 50 m)' },
    { valor: 'dispositivo_sin_gps', etiqueta: 'El dispositivo no tiene geolocalización' }
  ];

  /* ---------- Utilidades ---------- */

  // Mismo redondeo que TuAntojo.Validadores.redondear2, para que los totales
  // coincidan con la validación de los modelos.
  function redondear(valor) {
    return Math.round((valor + Number.EPSILON) * 100) / 100;
  }

  function esNumero(valor) {
    return typeof valor === 'number' && isFinite(valor);
  }

  function texto(valor) {
    return typeof valor === 'string' ? valor.trim() : '';
  }

  // Distancia Haversine. Se prefiere la de geo-helper.js (Integrante 3);
  // esta copia local sólo se usa si el helper aún no está cargado (pruebas).
  function haversine(lat1, lng1, lat2, lng2) {
    var R = 6371000;
    var rad = Math.PI / 180;
    var dLat = (lat2 - lat1) * rad;
    var dLng = (lng2 - lng1) * rad;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * rad) * Math.cos(lat2 * rad) *
      Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function distanciaMetros(lat1, lng1, lat2, lng2) {
    if (global.GeoHelper && typeof global.GeoHelper.distanciaMetros === 'function') {
      return global.GeoHelper.distanciaMetros(lat1, lng1, lat2, lng2);
    }
    return haversine(lat1, lng1, lat2, lng2);
  }

  function esMotivoPlanB(valor) {
    return MOTIVOS_PLAN_B.some(function (m) { return m.valor === valor; });
  }

  function tieneCoordenadas(coords) {
    return !!coords && esNumero(coords.lat) && esNumero(coords.lng);
  }

  /* ---------- RN-01: Evidencia de presencia ---------- */

  /**
   * Valida el Plan B manual antes de aceptarlo: motivo de la lista y
   * código de tienda tecleado que coincida con una tienda activa seleccionada.
   * @returns {string[]} errores (vacío = válido)
   */
  function validarPlanB(motivo, codigoCapturado, tienda) {
    var errores = [];
    if (!esMotivoPlanB(motivo)) {
      errores.push('RN-01: selecciona una justificación válida para el registro manual.');
    }
    var codigo = texto(codigoCapturado).toUpperCase();
    if (!codigo) {
      errores.push('RN-01: captura el código de la tienda.');
    } else if (!tienda || codigo !== String(tienda.idTienda).toUpperCase()) {
      errores.push('RN-01: el código capturado no coincide con la tienda seleccionada.');
    } else if (!tienda.activo) {
      errores.push('RN-01: la tienda ' + tienda.idTienda + ' no está activa.');
    }
    return errores;
  }

  /**
   * Una visita sólo puede guardarse con coordenadas GPS o con un Plan B
   * manual justificado sobre una tienda válida.
   */
  function validarPresencia(visita, tienda) {
    var errores = [];
    if (!tienda) {
      errores.push('RN-01: la visita no tiene una tienda válida.');
      return errores;
    }
    if (!tienda.activo) {
      errores.push('RN-01: la tienda ' + tienda.idTienda + ' no está activa.');
    }
    if (tieneCoordenadas(visita.coordenadas)) {
      return errores;
    }
    if (visita.validacionGeocerca !== 'manual' || !esMotivoPlanB(visita.justificacionManual)) {
      errores.push('RN-01: registra tu ubicación o usa el Plan B manual con una justificación.');
    }
    return errores;
  }

  /* ---------- RN-02: Geocerca ---------- */

  /**
   * Evalúa la proximidad a la tienda.
   * @returns {{estado: string, distanciaMetros: (number|null), requiereMotivo: boolean}}
   *   estado: 'en_sitio' | 'fuera_rango' | 'precision_insuficiente'
   */
  function evaluarGeocerca(coords, tienda) {
    if (!tieneCoordenadas(coords) || !tienda) {
      throw new Error('evaluarGeocerca: coordenadas o tienda inválidas');
    }
    if (!esNumero(coords.precisionMetros) || coords.precisionMetros > PRECISION_MAXIMA_M) {
      return { estado: 'precision_insuficiente', distanciaMetros: null, requiereMotivo: false };
    }
    var distancia = Math.round(distanciaMetros(coords.lat, coords.lng, tienda.latitudRef, tienda.longitudRef));
    if (distancia > RADIO_GEOCERCA_M) {
      return { estado: 'fuera_rango', distanciaMetros: distancia, requiereMotivo: true };
    }
    return { estado: 'en_sitio', distanciaMetros: distancia, requiereMotivo: false };
  }

  /** Si la visita quedó 'fuera_rango', los comentarios deben explicar el motivo. */
  function validarMotivoFueraRango(visita) {
    if (visita.validacionGeocerca !== 'fuera_rango') { return []; }
    var comentarios = visita.observacion ? texto(visita.observacion.comentarios) : '';
    if (comentarios.length < MIN_CARACTERES_MOTIVO) {
      return ['RN-02: estás a más de ' + RADIO_GEOCERCA_M + ' m de la tienda; escribe el motivo en comentarios (mínimo ' +
        MIN_CARACTERES_MOTIVO + ' caracteres).'];
    }
    return [];
  }

  /* ---------- RN-03: Precio por volumen ---------- */

  /** Precio que corresponde por cantidad. El usuario nunca lo edita. */
  function precioAplicado(producto, cantidad) {
    if (!producto) { throw new Error('precioAplicado: producto requerido'); }
    return cantidad >= producto.minimoMayoreo ? producto.precioMayoreo : producto.precioUnitario;
  }

  function esMayoreo(producto, cantidad) {
    return cantidad >= producto.minimoMayoreo;
  }

  /* ---------- RN-04: Límite de crédito ---------- */

  /**
   * @returns {{permitido: boolean, limite: number, excedente: number}}
   */
  function validarCredito(totalPedido, tienda) {
    var limite = tienda && esNumero(tienda.limiteCredito) ? tienda.limiteCredito : 0;
    var excedente = redondear(totalPedido - limite);
    return { permitido: totalPedido <= limite && limite > 0, limite: limite, excedente: excedente > 0 ? excedente : 0 };
  }

  /* ---------- RN-05: Auditoría fotográfica ---------- */

  function requiereFoto(estadoExhibidor) {
    return ESTADOS_CON_FOTO.indexOf(estadoExhibidor) !== -1;
  }

  function validarEvidencia(observacion) {
    var errores = [];
    if (!observacion || ESTADOS_EXHIBIDOR.indexOf(observacion.estadoExhibidor) === -1) {
      errores.push('Selecciona el estado del exhibidor.');
      return errores;
    }
    if (requiereFoto(observacion.estadoExhibidor) && !observacion.evidenciaFotoBase64) {
      errores.push('RN-05: el exhibidor está "' + observacion.estadoExhibidor + '"; la fotografía es obligatoria.');
    }
    return errores;
  }

  /* ---------- Pedido ---------- */

  /** Revisa que los precios y totales del pedido sean los que dictan RN-03 y RN-04. */
  function validarPedido(pedido, tienda, productosPorSku) {
    var errores = [];
    if (!pedido) { return errores; } // una visita puede no tener pedido
    if (!pedido.items || pedido.items.length === 0) {
      errores.push('El pedido no tiene partidas.');
      return errores;
    }
    if (METODOS_PAGO.indexOf(pedido.metodoPago) === -1) {
      errores.push('Selecciona el método de pago.');
    }
    var suma = 0;
    pedido.items.forEach(function (item) {
      var producto = productosPorSku ? productosPorSku[item.sku] : null;
      if (!producto) {
        errores.push('Producto desconocido: ' + item.sku + '.');
        return;
      }
      if (!(item.cantidad > 0) || Math.floor(item.cantidad) !== item.cantidad) {
        errores.push('Cantidad inválida en ' + item.sku + '.');
      }
      if (item.cantidad > producto.stockDisponible) {
        errores.push('Stock insuficiente de ' + producto.nombre + ' (disponible: ' + producto.stockDisponible + ').');
      }
      if (item.precioAplicado !== precioAplicado(producto, item.cantidad)) {
        errores.push('RN-03: el precio de ' + producto.nombre + ' no corresponde a su volumen.');
      }
      if (item.subtotal !== redondear(item.precioAplicado * item.cantidad)) {
        errores.push('Subtotal incorrecto en ' + producto.nombre + '.');
      }
      suma += item.subtotal;
    });
    if (redondear(suma) !== pedido.totalPedido) {
      errores.push('El total del pedido no coincide con sus partidas.');
    }
    if (pedido.metodoPago === 'credito' && !validarCredito(pedido.totalPedido, tienda).permitido) {
      errores.push('RN-04: el total excede el límite de crédito; cambia a contado o reduce partidas.');
    }
    return errores;
  }

  /* ---------- Cierre de visita ---------- */

  /**
   * Reúne todas las reglas antes de permitir cerrar la visita.
   * @param {Object} visita  objeto VISITA del contrato
   * @param {Object} tienda  establecimiento del catálogo
   * @param {Object} productosPorSku  mapa sku → producto
   * @returns {{ok: boolean, errores: string[]}}
   */
  function validarCierre(visita, tienda, productosPorSku) {
    var errores = []
      .concat(validarPresencia(visita, tienda))
      .concat(validarMotivoFueraRango(visita))
      .concat(validarPedido(visita.pedido, tienda, productosPorSku))
      .concat(validarEvidencia(visita.observacion));
    return { ok: errores.length === 0, errores: errores };
  }

  /* ---------- Identificadores ---------- */

  // Usa el generador de los modelos (VIS-AAAAMMDD-HHMMSS-XXXX) si está cargado.
  function generarId(prefijo) {
    var TA = global.TuAntojo;
    if (TA && TA.Validadores && typeof TA.Validadores.generarId === 'function') {
      return TA.Validadores.generarId(prefijo);
    }
    return prefijo + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
  }

  function generarIdVisita() {
    return generarId('VIS');
  }

  function generarFolio() {
    return generarId('PED');
  }

  global.Reglas = {
    RADIO_GEOCERCA_M: RADIO_GEOCERCA_M,
    PRECISION_MAXIMA_M: PRECISION_MAXIMA_M,
    ESTADOS_EXHIBIDOR: ESTADOS_EXHIBIDOR,
    MOTIVOS_PLAN_B: MOTIVOS_PLAN_B,
    redondear: redondear,
    distanciaMetros: distanciaMetros,
    validarPlanB: validarPlanB,
    validarPresencia: validarPresencia,
    evaluarGeocerca: evaluarGeocerca,
    validarMotivoFueraRango: validarMotivoFueraRango,
    precioAplicado: precioAplicado,
    esMayoreo: esMayoreo,
    validarCredito: validarCredito,
    requiereFoto: requiereFoto,
    validarEvidencia: validarEvidencia,
    validarPedido: validarPedido,
    validarCierre: validarCierre,
    generarIdVisita: generarIdVisita,
    generarFolio: generarFolio
  };
})(typeof self !== 'undefined' ? self : globalThis);
