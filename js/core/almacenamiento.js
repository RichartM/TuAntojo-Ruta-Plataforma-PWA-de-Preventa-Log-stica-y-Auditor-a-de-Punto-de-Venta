/**
 * TuAntojo Ruta – Gestión de cuota de almacenamiento (Integrante 1).
 *
 * - Pide almacenamiento persistente (navigator.storage.persist) para que
 *   el navegador no borre el Outbox por falta de espacio.
 * - Calcula uso/cuota con navigator.storage.estimate y lo pinta en Ajustes.
 * - Si el uso supera CONFIG.UMBRAL_CUOTA pide al Service Worker una
 *   limpieza FIFO de imágenes y de catálogos vencidos.
 *
 * Sin async/await. Expone self.Almacenamiento.
 */
(function (global) {
  'use strict';

  var soportado = !!(global.navigator.storage && global.navigator.storage.estimate);

  function formatearBytes(bytes) {
    if (!bytes) { return '0 KB'; }
    var unidades = ['B', 'KB', 'MB', 'GB'];
    var i = Math.min(unidades.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
    return (bytes / Math.pow(1024, i)).toFixed(i ? 1 : 0) + ' ' + unidades[i];
  }

  /** Resuelve { uso, cuota, proporcion } o null si el navegador no lo soporta. */
  function estimar() {
    if (!soportado) { return Promise.resolve(null); }
    return global.navigator.storage.estimate().then(function (e) {
      var uso = e.usage || 0;
      var cuota = e.quota || 0;
      return { uso: uso, cuota: cuota, proporcion: cuota ? uso / cuota : 0 };
    });
  }

  /** Resuelve true si el almacenamiento quedó (o ya estaba) como persistente. */
  function pedirPersistencia() {
    var storage = global.navigator.storage;
    if (!storage || !storage.persist) { return Promise.resolve(false); }
    return storage.persisted().then(function (yaPersistente) {
      return yaPersistente || storage.persist();
    }).catch(function () { return false; });
  }

  /**
   * Envía un mensaje al SW activo y espera su respuesta por MessageChannel.
   * Rechaza si no hay SW controlando la página o si tarda demasiado.
   */
  function mensajeAlSW(mensaje, tiempoMs) {
    return new Promise(function (resolve, reject) {
      var sw = global.navigator.serviceWorker && global.navigator.serviceWorker.controller;
      if (!sw) {
        reject(new Error('No hay Service Worker activo.'));
        return;
      }
      var canal = new MessageChannel();
      var temporizador = global.setTimeout(function () {
        reject(new Error('El Service Worker no respondió.'));
      }, tiempoMs || 5000);
      canal.port1.onmessage = function (evento) {
        global.clearTimeout(temporizador);
        resolve(evento.data);
      };
      sw.postMessage(mensaje, [canal.port2]);
    });
  }

  /**
   * Limpieza FIFO: deja solo las `conservar` imágenes más recientes y
   * borra catálogos vencidos. Resuelve { imagenesEliminadas, catalogosEliminados }.
   */
  function limpiar(conservar) {
    return mensajeAlSW({
      tipo: 'LIMPIAR_CACHE',
      conservarImagenes: typeof conservar === 'number' ? conservar : Math.floor(global.CONFIG.MAX_IMAGENES / 2)
    });
  }

  function pintar(estado, persistente) {
    var caja = document.getElementById('estado-cuota');
    if (!caja) { return; }
    if (!estado) {
      caja.textContent = 'Este navegador no informa el espacio disponible.';
      return;
    }
    var porcentaje = Math.min(100, Math.round(estado.proporcion * 1000) / 10);
    var alto = estado.proporcion >= global.CONFIG.UMBRAL_CUOTA;
    caja.innerHTML =
      '<strong>' + formatearBytes(estado.uso) + '</strong> de ' + formatearBytes(estado.cuota) +
      ' usados (' + porcentaje + '%)' +
      '<div class="cuota__barra" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + porcentaje + '">' +
        '<div class="cuota__uso' + (alto ? ' cuota__uso--alto' : '') + '" style="width:' + Math.max(porcentaje, 1) + '%"></div>' +
      '</div>' +
      '<small>' + (persistente ? 'Almacenamiento persistente activo.' : 'El navegador podría liberar datos si falta espacio.') + '</small>';
  }

  var persistenteCache = false;

  /** Recalcula, pinta y limpia automáticamente si se pasa del umbral. */
  function revisar() {
    return estimar().then(function (estado) {
      pintar(estado, persistenteCache);
      if (estado && estado.proporcion >= global.CONFIG.UMBRAL_CUOTA) {
        return limpiar().then(function (r) {
          if (global.App) {
            global.App.avisar('Espacio liberado: ' + r.imagenesEliminadas + ' imágenes antiguas.');
          }
          return estimar().then(function (nuevo) { pintar(nuevo, persistenteCache); return nuevo; });
        }).catch(function () { return estado; });
      }
      return estado;
    });
  }

  function iniciar() {
    pedirPersistencia().then(function (persistente) {
      persistenteCache = persistente;
      return revisar();
    });

    var boton = document.getElementById('btn-limpiar-cache');
    if (boton) {
      boton.addEventListener('click', function () {
        boton.disabled = true;
        limpiar(0)
          .then(function (r) {
            if (global.App) {
              global.App.avisar('Se eliminaron ' + r.imagenesEliminadas + ' imágenes y ' +
                r.catalogosEliminados + ' catálogos vencidos.');
            }
            return revisar();
          })
          .catch(function (error) {
            if (global.App) { global.App.avisar(error.message); }
          })
          .then(function () { boton.disabled = false; });
      });
    }

    global.addEventListener('vista-cambiada', function (e) {
      if (e.detail && e.detail.vista === 'ajustes') { revisar(); }
    });
  }

  global.Almacenamiento = {
    estimar: estimar,
    pedirPersistencia: pedirPersistencia,
    limpiar: limpiar,
    revisar: revisar,
    formatearBytes: formatearBytes
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', iniciar);
  } else {
    iniciar();
  }
})(self);
