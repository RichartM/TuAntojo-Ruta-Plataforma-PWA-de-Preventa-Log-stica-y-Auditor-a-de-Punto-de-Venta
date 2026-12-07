'use strict';

/**
 * Pruebas de las reglas de negocio RN-01 a RN-05 (Integrante 4) y de su
 * compatibilidad con los modelos de datos (TuAntojo.Modelos.*).
 * Se usan datos propios para no depender del catálogo semilla.
 */
var test = require('node:test');
var assert = require('node:assert');
var cargar = require('./cargar');

var TA = cargar([
  'js/negocio/enums.js',
  'js/negocio/validadores.js',
  'js/negocio/modelos/pedido.js',
  'js/negocio/modelos/observacion-anaquel.js',
  'js/negocio/modelos/registro-visita.js',
  'js/negocio/modelos/visita-outbox.js',
  'js/negocio/reglas.js',
  'js/negocio/calculo-pedido.js'
]);
var Reglas = globalThis.Reglas;
var Calculo = globalThis.CalculoPedido;

var TIENDA = {
  idTienda: 'TDA-0001', nombreTienda: 'Prueba', propietario: 'X', direccion: 'Y',
  latitudRef: 18.85412, longitudRef: -99.22768, limiteCredito: 1000, activo: true
};
var SIN_CREDITO = Object.assign({}, TIENDA, { idTienda: 'TDA-0002', limiteCredito: 0 });
var INACTIVA = Object.assign({}, TIENDA, { idTienda: 'TDA-0003', activo: false });

var CAJETA = {
  sku: 'TA-CAJ-001', nombre: 'Cajeta', categoria: 'dulce_de_leche',
  precioUnitario: 48, precioMayoreo: 42, minimoMayoreo: 12, imagenUrl: './x.jpg', stockDisponible: 120
};
var TAMARINDO = {
  sku: 'TA-TAM-001', nombre: 'Tamarindo', categoria: 'tamarindo',
  precioUnitario: 38.1, precioMayoreo: 32.35, minimoMayoreo: 10, imagenUrl: './y.jpg', stockDisponible: 200
};
var PRODUCTOS = { 'TA-CAJ-001': CAJETA, 'TA-TAM-001': TAMARINDO };

function observacion(estado, foto) {
  return { estadoExhibidor: estado, comentarios: '', evidenciaFotoBase64: foto || null, requiereMantenimiento: false };
}

function borrador(cambios) {
  return Object.assign({
    idVisita: 'VIS-20261207-100000-AAAA', idTienda: TIENDA.idTienda,
    coordenadas: { lat: TIENDA.latitudRef, lng: TIENDA.longitudRef, precisionMetros: 10 },
    validacionGeocerca: 'en_sitio', justificacionManual: null,
    pedido: null, observacion: observacion('optimo')
  }, cambios || {});
}

/* ---------------- RN-01 ---------------- */

test('RN-01: sin coordenadas exige Plan B con justificación válida', function () {
  var sinNada = borrador({ coordenadas: null, validacionGeocerca: null });
  assert.strictEqual(Reglas.validarPresencia(sinNada, TIENDA).length, 1);

  var manual = borrador({ coordenadas: null, validacionGeocerca: 'manual', justificacionManual: 'permiso_denegado' });
  assert.deepStrictEqual(Reglas.validarPresencia(manual, TIENDA), []);
});

test('RN-01: el Plan B exige el código de la tienda seleccionada y activa', function () {
  assert.deepStrictEqual(Reglas.validarPlanB('gps_sin_senal', 'tda-0001', TIENDA), []);
  assert.strictEqual(Reglas.validarPlanB('gps_sin_senal', 'TDA-9999', TIENDA).length, 1);
  assert.strictEqual(Reglas.validarPlanB('inventado', '', TIENDA).length, 2);
  assert.strictEqual(Reglas.validarPlanB('gps_sin_senal', 'TDA-0003', INACTIVA).length, 1);
});

/* ---------------- RN-02 ---------------- */

test('RN-02: dentro de 150 m es en_sitio y fuera es fuera_rango', function () {
  var cerca = { lat: TIENDA.latitudRef + 0.001, lng: TIENDA.longitudRef, precisionMetros: 20 }; // ~111 m
  var lejos = { lat: TIENDA.latitudRef + 0.002, lng: TIENDA.longitudRef, precisionMetros: 20 }; // ~222 m
  assert.strictEqual(Reglas.evaluarGeocerca(cerca, TIENDA).estado, 'en_sitio');
  var r = Reglas.evaluarGeocerca(lejos, TIENDA);
  assert.strictEqual(r.estado, 'fuera_rango');
  assert.strictEqual(r.requiereMotivo, true);
});

test('RN-02: con precisión mayor a 50 m no se evalúa la geocerca', function () {
  var impreciso = { lat: TIENDA.latitudRef, lng: TIENDA.longitudRef, precisionMetros: 51 };
  assert.strictEqual(Reglas.evaluarGeocerca(impreciso, TIENDA).estado, 'precision_insuficiente');
});

test('RN-02: fuera_rango exige motivo en comentarios', function () {
  var v = borrador({ validacionGeocerca: 'fuera_rango' });
  assert.strictEqual(Reglas.validarMotivoFueraRango(v).length, 1);
  v.observacion.comentarios = 'Calle cerrada por obra';
  assert.deepStrictEqual(Reglas.validarMotivoFueraRango(v), []);
});

/* ---------------- RN-03 ---------------- */

test('RN-03: precio de mayoreo a partir del mínimo', function () {
  assert.strictEqual(Reglas.precioAplicado(CAJETA, 11), 48);
  assert.strictEqual(Reglas.precioAplicado(CAJETA, 12), 42);
});

test('RN-03: el cálculo del pedido aplica el precio y rechaza precios alterados', function () {
  var p = Calculo.crear();
  Calculo.fijarCantidad(p, CAJETA, 12, TIENDA);
  assert.strictEqual(p.items[0].precioAplicado, 42);
  assert.strictEqual(p.totalPedido, 504);

  var alterado = Calculo.paraVisita(p);
  alterado.items[0].precioAplicado = 40;
  alterado.items[0].subtotal = 480;
  alterado.totalPedido = 480;
  assert.ok(Reglas.validarPedido(alterado, TIENDA, PRODUCTOS).some(function (e) { return e.indexOf('RN-03') === 0; }));
});

test('cálculo: cantidades enteras, sin exceder stock y 0 quita la partida', function () {
  var p = Calculo.crear();
  assert.strictEqual(Calculo.fijarCantidad(p, CAJETA, 2.5, TIENDA).ok, false);
  assert.strictEqual(Calculo.fijarCantidad(p, CAJETA, 121, TIENDA).ok, false);
  Calculo.fijarCantidad(p, CAJETA, 3, TIENDA);
  Calculo.fijarCantidad(p, CAJETA, 0, TIENDA);
  assert.strictEqual(p.items.length, 0);
  assert.strictEqual(Calculo.paraVisita(p), null);
});

/* ---------------- RN-04 ---------------- */

test('RN-04: crédito permitido sólo hasta el límite', function () {
  assert.strictEqual(Reglas.validarCredito(1000, TIENDA).permitido, true);
  assert.strictEqual(Reglas.validarCredito(1000.01, TIENDA).permitido, false);
  assert.strictEqual(Reglas.validarCredito(1, SIN_CREDITO).permitido, false);
});

test('RN-04: al rebasar el límite el pago regresa a contado y se bloquea el crédito', function () {
  var p = Calculo.crear();
  Calculo.fijarCantidad(p, CAJETA, 12, TIENDA); // 504
  assert.ok(Calculo.fijarMetodoPago(p, 'credito', TIENDA).ok);
  var r = Calculo.fijarCantidad(p, TAMARINDO, 20, TIENDA); // +647 = 1151
  assert.strictEqual(r.creditoRevocado, true);
  assert.strictEqual(p.metodoPago, 'contado');
  assert.strictEqual(Calculo.fijarMetodoPago(p, 'credito', TIENDA).ok, false);
});

/* ---------------- RN-05 ---------------- */

test('RN-05: vacío o invadido exigen foto', function () {
  assert.ok(Reglas.requiereFoto('vacio') && Reglas.requiereFoto('invadido'));
  assert.ok(!Reglas.requiereFoto('optimo') && !Reglas.requiereFoto('parcial'));
  assert.strictEqual(Reglas.validarEvidencia(observacion('invadido')).length, 1);
  assert.deepStrictEqual(Reglas.validarEvidencia(observacion('invadido', 'data:image/jpeg;base64,AAAA')), []);
});

/* ---------------- Cierre + modelos ---------------- */

test('validarCierre reúne todas las reglas', function () {
  var v = borrador({ observacion: observacion('vacio') });
  var r = Reglas.validarCierre(v, TIENDA, PRODUCTOS);
  assert.strictEqual(r.ok, false);
  v.observacion.evidenciaFotoBase64 = 'data:image/jpeg;base64,AAAA';
  assert.strictEqual(Reglas.validarCierre(v, TIENDA, PRODUCTOS).ok, true);
});

test('el documento armado con el cálculo pasa la validación de VisitaOutbox', function () {
  var p = Calculo.crear();
  Calculo.fijarCantidad(p, CAJETA, 7, TIENDA);
  Calculo.fijarCantidad(p, TAMARINDO, 13, TIENDA); // precios con decimales
  var doc = TA.Modelos.VisitaOutbox.crear({
    registroVisita: { idVisita: Reglas.generarIdVisita(), idTienda: TIENDA.idTienda, coordenadas: null, validacionGeocerca: 'manual' },
    pedido: Calculo.paraVisita(p),
    observacionAnaquel: observacion('optimo')
  });
  var res = TA.Modelos.VisitaOutbox.validar(doc);
  assert.ok(res.valido, res.errores.join('; '));
  assert.strictEqual(doc.pedido.totalPedido, p.totalPedido);
  assert.match(doc.idVisita, /^VIS-/);
});
