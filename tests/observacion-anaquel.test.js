'use strict';

var test = require('node:test');
var assert = require('node:assert');
var cargar = require('./cargar');

var TA = cargar([
  'js/negocio/enums.js',
  'js/negocio/validadores.js',
  'js/negocio/modelos/observacion-anaquel.js'
]);
var Obs = TA.Modelos.ObservacionAnaquel;
var FOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';

test('crear normaliza estado, foto vacía a null y booleano', function () {
  var o = Obs.crear({ estadoExhibidor: 'OPTIMO', comentarios: ' bien surtido ' });
  assert.strictEqual(o.estadoExhibidor, 'optimo');
  assert.strictEqual(o.comentarios, 'bien surtido');
  assert.strictEqual(o.evidenciaFotoBase64, null);
  assert.strictEqual(o.requiereMantenimiento, false);
  assert.deepStrictEqual(Object.keys(o), Obs.CAMPOS.slice());
  assert.ok(Obs.validar(o).valido);
  assert.ok(!Obs.tieneEvidencia(o));
});

test('acepta foto JPEG comprimida', function () {
  var o = Obs.crear({ estadoExhibidor: 'invadido', evidenciaFotoBase64: FOTO, requiereMantenimiento: true });
  assert.ok(Obs.validar(o).valido);
  assert.ok(Obs.tieneEvidencia(o));
});

test('rechaza estado desconocido, foto PNG y comentarios largos', function () {
  var o = Obs.crear({
    estadoExhibidor: 'roto',
    evidenciaFotoBase64: 'data:image/png;base64,iVBORw0K',
    comentarios: new Array(Obs.MAX_COMENTARIOS + 2).join('x')
  });
  var r = Obs.validar(o);
  assert.ok(!r.valido);
  assert.strictEqual(r.errores.length, 3);
});
