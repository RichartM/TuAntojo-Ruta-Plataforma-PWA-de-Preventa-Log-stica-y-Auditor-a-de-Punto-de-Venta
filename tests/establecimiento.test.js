'use strict';

var test = require('node:test');
var assert = require('node:assert');
var cargar = require('./cargar');

var TA = cargar([
  'js/negocio/enums.js',
  'js/negocio/validadores.js',
  'js/negocio/modelos/establecimiento.js'
]);
var Establecimiento = TA.Modelos.Establecimiento;
var semilla = require('../data/establecimientos.json');

test('los datos semilla cumplen el modelo', function () {
  semilla.forEach(function (raw) {
    var r = Establecimiento.validar(Establecimiento.crear(raw));
    assert.ok(r.valido, raw.idTienda + ': ' + r.errores.join(' '));
  });
});

test('crear normaliza strings numéricos y espacios', function () {
  var e = Establecimiento.crear({
    idTienda: ' tda-0099 ', nombreTienda: ' X ', propietario: 'Y', direccion: 'Z',
    latitudRef: '18.9', longitudRef: '-99.2', limiteCredito: '1200.555'
  });
  assert.strictEqual(e.idTienda, 'TDA-0099');
  assert.strictEqual(e.nombreTienda, 'X');
  assert.strictEqual(e.latitudRef, 18.9);
  assert.strictEqual(e.limiteCredito, 1200.56);
  assert.strictEqual(e.activo, true);
  assert.deepStrictEqual(Object.keys(e), Establecimiento.CAMPOS.slice());
});

test('validar reporta campos inválidos', function () {
  var r = Establecimiento.validar(Establecimiento.crear({ idTienda: 'X1', latitudRef: 200 }));
  assert.ok(!r.valido);
  assert.ok(r.errores.length >= 6);
});
