'use strict';

var test = require('node:test');
var assert = require('node:assert');
var cargar = require('./cargar');

var TA = cargar(['js/negocio/enums.js', 'js/negocio/validadores.js']);
var V = TA.Validadores;

test('enums congelados y con valores esperados', function () {
  assert.deepStrictEqual(TA.Enums.valores(TA.Enums.METODO_PAGO), ['contado', 'credito']);
  assert.deepStrictEqual(TA.Enums.valores(TA.Enums.ESTADO_EXHIBIDOR), ['optimo', 'parcial', 'vacio', 'invadido']);
  assert.deepStrictEqual(TA.Enums.valores(TA.Enums.VALIDACION_GEOCERCA), ['en_sitio', 'fuera_rango', 'manual']);
  assert.ok(Object.isFrozen(TA.Enums.ESTATUS_SYNC));
});

test('validadores básicos', function () {
  assert.ok(V.esTexto(' a '));
  assert.ok(!V.esTexto('   '));
  assert.ok(V.esLatitud(18.85) && !V.esLatitud(91));
  assert.ok(V.esLongitud(-99.23) && !V.esLongitud(-181));
  assert.ok(V.esValorEnum('credito', TA.Enums.METODO_PAGO));
  assert.ok(!V.esValorEnum('tarjeta', TA.Enums.METODO_PAGO));
  assert.ok(V.esImagenBase64('data:image/jpeg;base64,/9j/4AAQ'));
  assert.ok(!V.esImagenBase64('data:image/png;base64,iVBOR'));
  assert.strictEqual(V.redondear2(0.1 + 0.2), 0.3);
});

test('generarId con formato PREFIJO-FECHA-HORA-HEX', function () {
  var id = V.generarId('PED', new Date(2026, 11, 7, 9, 5, 3));
  assert.match(id, /^PED-20261207-090503-[0-9A-F]{4}$/);
});
