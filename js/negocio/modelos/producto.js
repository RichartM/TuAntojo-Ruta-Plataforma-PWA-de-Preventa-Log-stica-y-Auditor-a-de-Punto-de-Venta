/**
 * TuAntojo Ruta – Modelo Producto (dulce tradicional del catálogo).
 *
 * Almacenamiento: Cache API (TTL 12h) + IndexedDB (store "catalogos").
 * Atributos: sku, nombre, categoria, precioUnitario, precioMayoreo,
 *            minimoMayoreo, imagenUrl, stockDisponible
 *
 * Requiere: enums.js, validadores.js
 */
(function (root) {
  'use strict';

  var TA = root.TuAntojo = root.TuAntojo || {};
  TA.Modelos = TA.Modelos || {};

  var CAMPOS = Object.freeze([
    'sku', 'nombre', 'categoria', 'precioUnitario', 'precioMayoreo',
    'minimoMayoreo', 'imagenUrl', 'stockDisponible'
  ]);

  /** Formato de SKU: TA-XXX-000 (ej. TA-CAJ-001) */
  var PATRON_SKU = /^TA-[A-Z]{3}-\d{3}$/;

  function validar(p) {
    var V = TA.Validadores;
    var errores = [];

    if (!p || typeof p !== 'object') {
      return V.resultado(['El producto debe ser un objeto.']);
    }
    if (!V.esTexto(p.sku) || !PATRON_SKU.test(p.sku)) {
      errores.push('sku inválido (formato esperado TA-XXX-000).');
    }
    if (!V.esTexto(p.nombre)) { errores.push('nombre es obligatorio.'); }
    if (!V.esValorEnum(p.categoria, TA.Enums.CATEGORIA_PRODUCTO)) {
      errores.push('categoria no pertenece al catálogo.');
    }
    if (!V.esNumeroPositivo(p.precioUnitario)) { errores.push('precioUnitario debe ser > 0.'); }
    if (!V.esNumeroPositivo(p.precioMayoreo)) { errores.push('precioMayoreo debe ser > 0.'); }
    if (V.esNumeroPositivo(p.precioUnitario) && V.esNumeroPositivo(p.precioMayoreo) &&
        p.precioMayoreo > p.precioUnitario) {
      errores.push('precioMayoreo no puede ser mayor que precioUnitario.');
    }
    if (!V.esEnteroPositivo(p.minimoMayoreo) || p.minimoMayoreo < 2) {
      errores.push('minimoMayoreo debe ser un entero >= 2.');
    }
    if (!V.esUrl(p.imagenUrl)) { errores.push('imagenUrl debe ser una URL válida o ruta relativa.'); }
    if (!V.esEntero(p.stockDisponible) || p.stockDisponible < 0) {
      errores.push('stockDisponible debe ser un entero >= 0.');
    }

    return V.resultado(errores);
  }

  function crear(datos) {
    var V = TA.Validadores;
    var d = datos || {};
    return {
      sku: V.texto(d.sku).toUpperCase(),
      nombre: V.texto(d.nombre),
      categoria: V.texto(d.categoria).toLowerCase(),
      precioUnitario: V.redondear2(V.numero(d.precioUnitario)),
      precioMayoreo: V.redondear2(V.numero(d.precioMayoreo)),
      minimoMayoreo: V.numero(d.minimoMayoreo),
      imagenUrl: V.texto(d.imagenUrl),
      stockDisponible: V.numero(d.stockDisponible)
    };
  }

  TA.Modelos.Producto = Object.freeze({
    CAMPOS: CAMPOS,
    PATRON_SKU: PATRON_SKU,
    crear: crear,
    validar: validar
  });
})(typeof globalThis !== 'undefined' ? globalThis : self);
