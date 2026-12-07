/**
 * Carga los scripts clásicos del proyecto en Node para las pruebas
 * (simula el orden de <script> / importScripts del navegador).
 * Uso: node --test tests/
 */
'use strict';

var fs = require('fs');
var path = require('path');
var vm = require('vm');

var RAIZ = path.join(__dirname, '..');

module.exports = function cargar(archivos) {
  delete globalThis.TuAntojo;
  archivos.forEach(function (rel) {
    var codigo = fs.readFileSync(path.join(RAIZ, rel), 'utf8');
    vm.runInThisContext(codigo, { filename: rel });
  });
  return globalThis.TuAntojo;
};
