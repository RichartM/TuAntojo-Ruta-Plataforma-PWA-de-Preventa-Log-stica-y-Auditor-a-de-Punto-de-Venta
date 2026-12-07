/**
 * TuAntojo Ruta – catalogo.js (Integrante 2: Motor de Persistencia).
 *
 * Mantiene tiendas y productos en el store "catalogos" de IndexedDB para
 * que la ruta funcione en Modo Avión. La red la resuelve el Service
 * Worker (Cache First con TTL de 24 h / 12 h); aquí solo se descarga,
 * se guarda en una transacción y se lee.
 *
 * Contrato que usan js/ui/visita.js y js/ui/panel.js:
 *   Catalogo.cargar()     descarga y guarda; sin red resuelve con lo guardado
 *   Catalogo.tiendas()    arreglo de establecimientos guardados
 *   Catalogo.productos()  arreglo de productos guardados
 *
 * Sin async/await. Requiere db-helper.js. Expone self.Catalogo.
 */
(function (global) {
  'use strict';

  var TIPO = { TIENDA: 'establecimiento', PRODUCTO: 'producto' };

  /**
   * Fuentes en orden de preferencia: se usa la primera que responda.
   * Para usar otro archivo (p. ej. un catálogo de la demo) basta con
   * ponerlo al inicio de la lista correspondiente.
   */
  var FUENTES = {
    tiendas: ['./data/establecimientos.json'],
    productos: ['./data/productos.json']
  };

  function pedirJSON(url) {
    return global.fetch(url).then(function (respuesta) {
      if (!respuesta.ok) { throw new Error(url + ' respondió ' + respuesta.status); }
      return respuesta.json();
    }).then(function (datos) {
      if (!Array.isArray(datos)) { throw new Error(url + ' no contiene un arreglo.'); }
      return datos;
    });
  }

  /** Intenta cada URL en orden; rechaza solo si fallan todas. */
  function primeraDisponible(urls) {
    return urls.reduce(function (cadena, url) {
      return cadena.catch(function () { return pedirJSON(url); });
    }, Promise.reject(new Error('sin fuentes')));
  }

  /** Normaliza con los modelos del punto 2 si están cargados. */
  function normalizar(lista, modelo) {
    var M = global.TuAntojo && global.TuAntojo.Modelos && global.TuAntojo.Modelos[modelo];
    return M ? lista.map(function (item) { return Object.assign({}, item, M.crear(item)); }) : lista;
  }

  function guardarTipo(tipo, lista, campoId, modelo) {
    var limpia = normalizar(lista, modelo).filter(function (item) { return item && item[campoId]; });
    return global.DB.guardarCatalogo(tipo, limpia, campoId);
  }

  var cargaEnCurso = null;

  /**
   * Descarga ambos catálogos en paralelo y los guarda. Si no hay red
   * pero ya hay datos guardados, resuelve con { origen: 'local' } en vez
   * de fallar; rechaza solo si no hay red NI datos.
   */
  function cargar() {
    if (cargaEnCurso) { return cargaEnCurso; }

    cargaEnCurso = Promise.all([primeraDisponible(FUENTES.tiendas), primeraDisponible(FUENTES.productos)])
      .then(function (r) {
        return Promise.all([
          guardarTipo(TIPO.TIENDA, r[0], 'idTienda', 'Establecimiento'),
          guardarTipo(TIPO.PRODUCTO, r[1], 'sku', 'Producto')
        ]);
      })
      .then(function (n) {
        return { origen: 'red', tiendas: n[0], productos: n[1] };
      })
      .catch(function (error) {
        return Promise.all([tiendas(), productos()]).then(function (guardado) {
          if (!guardado[0].length && !guardado[1].length) { throw error; }
          return { origen: 'local', tiendas: guardado[0].length, productos: guardado[1].length };
        });
      })
      .then(function (resultado) {
        cargaEnCurso = null;
        return resultado;
      }, function (error) {
        cargaEnCurso = null;
        throw error;
      });

    return cargaEnCurso;
  }

  function tiendas() {
    return global.DB.obtenerCatalogo(TIPO.TIENDA);
  }

  function productos() {
    return global.DB.obtenerCatalogo(TIPO.PRODUCTO);
  }

  global.Catalogo = {
    TIPO: TIPO,
    FUENTES: FUENTES,
    cargar: cargar,
    tiendas: tiendas,
    productos: productos
  };
})(self);
