'use strict';

var test = require('node:test');
var assert = require('node:assert');
var cargar = require('./cargar');

var TA = cargar([
  'js/negocio/enums.js',
  'js/negocio/validadores.js',
  'js/negocio/esquema-datos.js',
  'js/negocio/modelos/pedido.js',
  'js/negocio/modelos/observacion-anaquel.js',
  'js/negocio/modelos/registro-visita.js',
  'js/negocio/modelos/visita-outbox.js'
]);
var VO = TA.Modelos.VisitaOutbox;

function visitaCompleta() {
  return VO.crear({
    registroVisita: {
      idTienda: 'TDA-0001', validacionGeocerca: 'en_sitio',
      coordenadas: { lat: 18.8541, lng: -99.2277, precisionMetros: 10 }
    },
    pedido: { items: [{ sku: 'TA-CAJ-001', cantidad: 12, precioAplicado: 42 }] },
    observacionAnaquel: { estadoExhibidor: 'parcial', comentarios: 'falta cajeta' }
  });
}

test('esquema declara los tres stores y TTLs del enunciado', function () {
  var nombres = TA.Esquema.OBJECT_STORES.map(function (s) { return s.nombre; });
  assert.deepStrictEqual(nombres, ['catalogos', 'outbox_visitas', 'bitacora_local']);
  assert.strictEqual(TA.Esquema.CACHES.ESTABLECIMIENTOS.ttlMs, 24 * 3600 * 1000);
  assert.strictEqual(TA.Esquema.CACHES.PRODUCTOS.ttlMs, 12 * 3600 * 1000);
  assert.strictEqual(TA.Esquema.CACHES.IMAGENES.maxElementos, 30);
  assert.strictEqual(TA.Esquema.SYNC_TAG, 'sync-visitas');
  assert.strictEqual(TA.Esquema.claveCatalogo('producto', 'TA-CAJ-001'), 'producto:TA-CAJ-001');
});

test('VisitaOutbox compone las tres entidades y hereda la tienda', function () {
  var doc = visitaCompleta();
  assert.deepStrictEqual(Object.keys(doc), VO.CAMPOS.slice());
  assert.strictEqual(doc.pedido.idTienda, 'TDA-0001');
  assert.strictEqual(doc.idVisita, doc.registroVisita.idVisita);
  assert.strictEqual(doc.estatusSync, 'pendiente');
  var r = VO.validar(doc);
  assert.ok(r.valido, r.errores.join(' '));
  // Debe ser serializable (structured clone / JSON) sin pérdida
  assert.deepStrictEqual(JSON.parse(JSON.stringify(doc)), doc);
});

test('visita sin pedido ni observación es inválida', function () {
  var doc = VO.crear({ registroVisita: { idTienda: 'TDA-0002' } });
  assert.ok(!VO.validar(doc).valido);
});

test('conEstatus mantiene consistencia e incrementa intentos en error', function () {
  var doc = visitaCompleta();
  var err = VO.conEstatus(doc, 'error', 'Failed to fetch');
  assert.strictEqual(err.intentos, 1);
  assert.strictEqual(err.registroVisita.estatusSync, 'error');
  assert.ok(VO.validar(err).valido);
  var ok = VO.conEstatus(err, 'sincronizado');
  assert.ok(ok.fechaSincronizacion);
  assert.strictEqual(ok.ultimoError, null);
  assert.strictEqual(doc.estatusSync, 'pendiente');
});

test('cada índice se llama igual que su keyPath (contrato con db-helper y sync)', function () {
  TA.Esquema.OBJECT_STORES.forEach(function (store) {
    store.indices.forEach(function (indice) {
      assert.strictEqual(indice.nombre, indice.keyPath, store.nombre + '.' + indice.nombre);
    });
  });
  var outbox = TA.Esquema.OBJECT_STORES.filter(function (s) { return s.nombre === 'outbox_visitas'; })[0];
  assert.ok(outbox.indices.some(function (i) { return i.nombre === 'estatusSync'; }));
});
