'use strict';

var test = require('node:test');
var assert = require('node:assert');
var cargar = require('./cargar');

var TA = cargar([
  'js/negocio/enums.js',
  'js/negocio/validadores.js',
  'js/negocio/modelos/producto.js'
]);
var Producto = TA.Modelos.Producto;
var semilla = require('../data/productos.json');

test('los datos semilla cumplen el modelo y los SKU son únicos', function () {
  var skus = {};
  semilla.forEach(function (raw) {
    var r = Producto.validar(Producto.crear(raw));
    assert.ok(r.valido, raw.sku + ': ' + r.errores.join(' '));
    assert.ok(!skus[raw.sku], 'SKU duplicado ' + raw.sku);
    skus[raw.sku] = true;
  });
});

test('crear normaliza y conserva el orden de campos', function () {
  var p = Producto.crear({
    sku: 'ta-caj-009', nombre: ' Cajeta ', categoria: 'DULCE_DE_LECHE',
    precioUnitario: '10.005', precioMayoreo: 9, minimoMayoreo: '12',
    imagenUrl: './assets/img/productos/x.jpg', stockDisponible: '5'
  });
  assert.strictEqual(p.sku, 'TA-CAJ-009');
  assert.strictEqual(p.categoria, 'dulce_de_leche');
  assert.strictEqual(p.minimoMayoreo, 12);
  assert.deepStrictEqual(Object.keys(p), Producto.CAMPOS.slice());
  assert.ok(Producto.validar(p).valido);
});

test('precioMayoreo mayor al unitario es inválido', function () {
  var r = Producto.validar(Producto.crear({
    sku: 'TA-CAJ-010', nombre: 'X', categoria: 'otros', precioUnitario: 10,
    precioMayoreo: 12, minimoMayoreo: 5, imagenUrl: './x.jpg', stockDisponible: 1
  }));
  assert.ok(!r.valido);
  assert.match(r.errores.join(' '), /precioMayoreo no puede/);
});
