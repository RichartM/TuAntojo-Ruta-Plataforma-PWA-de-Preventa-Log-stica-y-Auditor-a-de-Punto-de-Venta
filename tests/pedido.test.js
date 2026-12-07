'use strict';

var test = require('node:test');
var assert = require('node:assert');
var cargar = require('./cargar');

var TA = cargar([
  'js/negocio/enums.js',
  'js/negocio/validadores.js',
  'js/negocio/modelos/pedido.js'
]);
var Pedido = TA.Modelos.Pedido;

test('crear genera folio, fecha y calcula subtotales/total', function () {
  var p = Pedido.crear({
    idTienda: 'tda-0001',
    items: [
      { sku: 'TA-CAJ-001', cantidad: 12, precioAplicado: 42 },
      { sku: 'TA-TAM-001', cantidad: 3, precioAplicado: 38.1 }
    ]
  });
  assert.match(p.folioLocal, /^PED-\d{8}-\d{6}-[0-9A-F]{4}$/);
  assert.strictEqual(p.idTienda, 'TDA-0001');
  assert.strictEqual(p.metodoPago, 'contado');
  assert.strictEqual(p.items[1].subtotal, 114.3);
  assert.strictEqual(p.totalPedido, 618.3);
  assert.deepStrictEqual(Object.keys(p), Pedido.CAMPOS.slice());
  assert.deepStrictEqual(Object.keys(p.items[0]), Pedido.CAMPOS_ITEM.slice());
  assert.ok(Pedido.validar(p).valido);
});

test('detecta total alterado, sku duplicado y método de pago inválido', function () {
  var p = Pedido.crear({
    idTienda: 'TDA-0001', metodoPago: 'tarjeta',
    items: [
      { sku: 'TA-CAJ-001', cantidad: 1, precioAplicado: 48 },
      { sku: 'TA-CAJ-001', cantidad: 2, precioAplicado: 48 }
    ]
  });
  p.totalPedido = 1;
  var r = Pedido.validar(p);
  assert.ok(!r.valido);
  var txt = r.errores.join(' ');
  assert.match(txt, /metodoPago/);
  assert.match(txt, /duplicado/);
  assert.match(txt, /totalPedido/);
});

test('recalcular corrige total sin mutar el original', function () {
  var p = Pedido.crear({ idTienda: 'TDA-0002', items: [{ sku: 'TA-COC-001', cantidad: 2, precioAplicado: 72 }] });
  p.items[0].cantidad = 5;
  var r = Pedido.recalcular(p);
  assert.strictEqual(r.totalPedido, 360);
  assert.strictEqual(p.totalPedido, 144);
});

test('pedido sin partidas es inválido', function () {
  assert.ok(!Pedido.validar(Pedido.crear({ idTienda: 'TDA-0001' })).valido);
});
