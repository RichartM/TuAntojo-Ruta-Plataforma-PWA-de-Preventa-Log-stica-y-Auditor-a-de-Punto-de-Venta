/**
 * calculo-pedido.js — Cálculo del pedido de una visita (Integrante 4).
 *
 * Mantiene un objeto pedido con la forma del contrato:
 *   { folioLocal, items: [{ sku, cantidad, precioAplicado, subtotal }], totalPedido, metodoPago }
 *
 * - El precio de cada partida SIEMPRE lo calcula Reglas.precioAplicado (RN-03);
 *   no existe ninguna función para fijar un precio a mano.
 * - Cada cambio de partidas revisa el crédito (RN-04): si el total ya no cabe
 *   en el límite, el pago se cambia automáticamente a 'contado'.
 *
 * La estructura final la valida el modelo TuAntojo.Modelos.Pedido (develop);
 * aquí vive la lógica comercial que ese modelo delega a la capa de reglas.
 *
 * Depende de: reglas.js. Se expone como self.CalculoPedido.
 */
(function (global) {
  'use strict';

  var Reglas = global.Reglas;

  function crear() {
    return { folioLocal: Reglas.generarFolio(), items: [], totalPedido: 0, metodoPago: 'contado' };
  }

  function buscarIndice(pedido, sku) {
    for (var i = 0; i < pedido.items.length; i++) {
      if (pedido.items[i].sku === sku) { return i; }
    }
    return -1;
  }

  function recalcular(pedido) {
    var total = 0;
    pedido.items.forEach(function (item) { total += item.subtotal; });
    pedido.totalPedido = Reglas.redondear(total);
    return pedido;
  }

  /**
   * Si el pago es a crédito y el total ya excede el límite, lo cambia a contado.
   * @returns {boolean} true si hubo que cambiar el método de pago.
   */
  function ajustarCredito(pedido, tienda) {
    if (pedido.metodoPago === 'credito' && !Reglas.validarCredito(pedido.totalPedido, tienda).permitido) {
      pedido.metodoPago = 'contado';
      return true;
    }
    return false;
  }

  /**
   * Fija la cantidad de un producto (0 = quitarlo). Recalcula precio, subtotal y total.
   * @returns {{ok: boolean, error: (string|null), creditoRevocado: boolean}}
   */
  function fijarCantidad(pedido, producto, cantidad, tienda) {
    var n = Number(cantidad);
    if (!isFinite(n) || n < 0 || Math.floor(n) !== n) {
      return { ok: false, error: 'La cantidad debe ser un número entero mayor o igual a 0.', creditoRevocado: false };
    }
    if (n > producto.stockDisponible) {
      return { ok: false, error: 'Sólo hay ' + producto.stockDisponible + ' piezas de ' + producto.nombre + '.', creditoRevocado: false };
    }

    var indice = buscarIndice(pedido, producto.sku);
    if (n === 0) {
      if (indice !== -1) { pedido.items.splice(indice, 1); }
    } else {
      var precio = Reglas.precioAplicado(producto, n); // RN-03
      var item = { sku: producto.sku, cantidad: n, precioAplicado: precio, subtotal: Reglas.redondear(precio * n) };
      if (indice === -1) { pedido.items.push(item); } else { pedido.items[indice] = item; }
    }
    recalcular(pedido);
    return { ok: true, error: null, creditoRevocado: ajustarCredito(pedido, tienda) };
  }

  function cantidadDe(pedido, sku) {
    var indice = buscarIndice(pedido, sku);
    return indice === -1 ? 0 : pedido.items[indice].cantidad;
  }

  function partidaDe(pedido, sku) {
    var indice = buscarIndice(pedido, sku);
    return indice === -1 ? null : pedido.items[indice];
  }

  /**
   * Cambia el método de pago respetando RN-04.
   * @returns {{ok: boolean, error: (string|null)}}
   */
  function fijarMetodoPago(pedido, metodo, tienda) {
    if (metodo !== 'contado' && metodo !== 'credito') {
      return { ok: false, error: 'Método de pago inválido.' };
    }
    if (metodo === 'credito') {
      var credito = Reglas.validarCredito(pedido.totalPedido, tienda);
      if (!credito.permitido) {
        return { ok: false, error: mensajeCredito(credito) };
      }
    }
    pedido.metodoPago = metodo;
    return { ok: true, error: null };
  }

  function mensajeCredito(credito) {
    if (credito.limite <= 0) { return 'RN-04: esta tienda no tiene crédito autorizado.'; }
    return 'RN-04: el total excede el límite de crédito ($' + credito.limite.toFixed(2) +
      ') por $' + credito.excedente.toFixed(2) + '. Cobra de contado o reduce partidas.';
  }

  /** Copia limpia para guardar en la visita; null si el pedido está vacío. */
  function paraVisita(pedido) {
    if (!pedido || pedido.items.length === 0) { return null; }
    return {
      folioLocal: pedido.folioLocal,
      items: pedido.items.map(function (i) {
        return { sku: i.sku, cantidad: i.cantidad, precioAplicado: i.precioAplicado, subtotal: i.subtotal };
      }),
      totalPedido: pedido.totalPedido,
      metodoPago: pedido.metodoPago
    };
  }

  global.CalculoPedido = {
    crear: crear,
    fijarCantidad: fijarCantidad,
    cantidadDe: cantidadDe,
    partidaDe: partidaDe,
    fijarMetodoPago: fijarMetodoPago,
    mensajeCredito: mensajeCredito,
    recalcular: recalcular,
    paraVisita: paraVisita
  };
})(typeof self !== 'undefined' ? self : globalThis);
