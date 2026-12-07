'use strict';

var test = require('node:test');
var assert = require('node:assert');
var cargar = require('./cargar');

var TA = cargar([
  'js/negocio/enums.js',
  'js/negocio/validadores.js',
  'js/negocio/modelos/registro-visita.js'
]);
var RV = TA.Modelos.RegistroVisita;

test('acepta un GeolocationPosition nativo', function () {
  var r = RV.crear({
    idTienda: 'TDA-0001',
    validacionGeocerca: 'en_sitio',
    coordenadas: { coords: { latitude: 18.8541, longitude: -99.2277, accuracy: 12.345 } }
  });
  assert.match(r.idVisita, /^VIS-/);
  assert.deepStrictEqual(r.coordenadas, { lat: 18.8541, lng: -99.2277, precisionMetros: 12.35 });
  assert.strictEqual(r.estatusSync, 'pendiente');
  assert.deepStrictEqual(Object.keys(r), RV.CAMPOS.slice());
  assert.ok(RV.validar(r).valido);
});

test('sin coordenadas cae en validación manual (Plan B)', function () {
  var r = RV.crear({ idTienda: 'TDA-0003' });
  assert.strictEqual(r.coordenadas, null);
  assert.strictEqual(r.validacionGeocerca, 'manual');
  assert.ok(RV.validar(r).valido);
});

test('coordenadas nulas con en_sitio es inválido', function () {
  var r = RV.crear({ idTienda: 'TDA-0003', validacionGeocerca: 'en_sitio' });
  assert.ok(!RV.validar(r).valido);
});

test('rechaza coordenadas fuera de rango y estatus desconocido', function () {
  var r = RV.crear({
    idTienda: 'TDA-0001', validacionGeocerca: 'fuera_rango', estatusSync: 'enviado',
    coordenadas: { lat: 95, lng: -99, precisionMetros: -1 }
  });
  var res = RV.validar(r);
  assert.ok(!res.valido);
  assert.strictEqual(res.errores.length, 3);
});
