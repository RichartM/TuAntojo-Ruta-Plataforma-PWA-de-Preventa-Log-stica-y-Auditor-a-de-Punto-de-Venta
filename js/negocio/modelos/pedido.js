/**
 * TuAntojo Ruta – Modelo Pedido (levantamiento de pedido en visita).
 *
 * Almacenamiento: IndexedDB (store "outbox_visitas").
 * Atributos: folioLocal, idTienda, fechaCreacion,
 *            items[] (sku, cantidad, precioAplicado, subtotal),
 *            totalPedido, metodoPago (contado | credito)
 *
 * El modelo solo garantiza la ESTRUCTURA y la coherencia aritmética
 * (subtotal = cantidad × precioAplicado; total = Σ subtotales). La
 * selección de precio por volumen (RN-03) y el límite de crédito (RN-04)
 * se resuelven en la capa de reglas de negocio.
 *
 * Requiere: enums.js, validadores.js
 */
(function (root) {
  'use strict';

  var TA = root.TuAntojo = root.TuAntojo || {};
  TA.Modelos = TA.Modelos || {};

  var CAMPOS = Object.freeze([
    'folioLocal', 'idTienda', 'fechaCreacion', 'items', 'totalPedido', 'metodoPago'
  ]);
  var CAMPOS_ITEM = Object.freeze(['sku', 'cantidad', 'precioAplicado', 'subtotal']);
  var PREFIJO_FOLIO = 'PED';

  function crearItem(datos) {
    var V = TA.Validadores;
    var d = datos || {};
    var cantidad = V.numero(d.cantidad);
    var precio = V.redondear2(V.numero(d.precioAplicado));
    return {
      sku: V.texto(d.sku).toUpperCase(),
      cantidad: cantidad,
      precioAplicado: precio,
      subtotal: V.redondear2(cantidad * precio)
    };
  }

  function calcularTotal(items) {
    var V = TA.Validadores;
    return V.redondear2((items || []).reduce(function (acc, it) {
      return acc + (V.esNumero(it.subtotal) ? it.subtotal : 0);
    }, 0));
  }

  /**
   * Crea un pedido nuevo. Si no se recibe folioLocal / fechaCreacion se
   * generan en el dispositivo (funciona 100% offline).
   */
  function crear(datos) {
    var V = TA.Validadores;
    var d = datos || {};
    var items = (Array.isArray(d.items) ? d.items : []).map(crearItem);
    return {
      folioLocal: V.esTexto(d.folioLocal) ? V.texto(d.folioLocal) : V.generarId(PREFIJO_FOLIO),
      idTienda: V.texto(d.idTienda).toUpperCase(),
      fechaCreacion: V.esFechaIso(d.fechaCreacion) ? d.fechaCreacion : new Date().toISOString(),
      items: items,
      totalPedido: calcularTotal(items),
      metodoPago: V.texto(d.metodoPago).toLowerCase() || TA.Enums.METODO_PAGO.CONTADO
    };
  }

  /** Devuelve un pedido nuevo con los subtotales y el total recalculados. */
  function recalcular(pedido) {
    var copia = Object.assign({}, pedido);
    copia.items = (pedido.items || []).map(crearItem);
    copia.totalPedido = calcularTotal(copia.items);
    return copia;
  }

  function validarItem(it, i) {
    var V = TA.Validadores;
    var errores = [];
    var pref = 'items[' + i + ']: ';
    if (!it || typeof it !== 'object') { return [pref + 'debe ser un objeto.']; }
    if (!V.esTexto(it.sku)) { errores.push(pref + 'sku es obligatorio.'); }
    if (!V.esEnteroPositivo(it.cantidad)) { errores.push(pref + 'cantidad debe ser un entero > 0.'); }
    if (!V.esNumeroPositivo(it.precioAplicado)) { errores.push(pref + 'precioAplicado debe ser > 0.'); }
    if (V.esNumero(it.cantidad) && V.esNumero(it.precioAplicado) &&
        it.subtotal !== V.redondear2(it.cantidad * it.precioAplicado)) {
      errores.push(pref + 'subtotal no coincide con cantidad × precioAplicado.');
    }
    return errores;
  }

  function validar(p) {
    var V = TA.Validadores;
    var errores = [];

    if (!p || typeof p !== 'object') {
      return V.resultado(['El pedido debe ser un objeto.']);
    }
    if (!V.esTexto(p.folioLocal)) { errores.push('folioLocal es obligatorio.'); }
    if (!V.esTexto(p.idTienda)) { errores.push('idTienda es obligatorio.'); }
    if (!V.esFechaIso(p.fechaCreacion)) { errores.push('fechaCreacion debe ser fecha ISO 8601.'); }
    if (!V.esValorEnum(p.metodoPago, TA.Enums.METODO_PAGO)) {
      errores.push('metodoPago debe ser "contado" o "credito".');
    }

    if (!Array.isArray(p.items) || p.items.length === 0) {
      errores.push('El pedido debe tener al menos una partida.');
    } else {
      var vistos = {};
      p.items.forEach(function (it, i) {
        errores = errores.concat(validarItem(it, i));
        if (it && vistos[it.sku]) {
          errores.push('items[' + i + ']: sku ' + it.sku + ' duplicado; agrupa la cantidad en una sola partida.');
        }
        if (it) { vistos[it.sku] = true; }
      });
      if (p.totalPedido !== calcularTotal(p.items)) {
        errores.push('totalPedido no coincide con la suma de subtotales.');
      }
    }

    return V.resultado(errores);
  }

  TA.Modelos.Pedido = Object.freeze({
    CAMPOS: CAMPOS,
    CAMPOS_ITEM: CAMPOS_ITEM,
    PREFIJO_FOLIO: PREFIJO_FOLIO,
    crear: crear,
    crearItem: crearItem,
    calcularTotal: calcularTotal,
    recalcular: recalcular,
    validar: validar
  });
})(typeof globalThis !== 'undefined' ? globalThis : self);
