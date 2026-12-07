/*
 * sw-sync.js – Integrante 3
 * Se carga DENTRO de sw.js con importScripts (después de config.js y db-helper.js).
 * Procesa la cola Outbox con Background Sync aunque la pestaña esté cerrada.
 * Sin async/await y sin window/document (aquí solo existe self).
 */
(function (global) {
  'use strict';

  var TAG_SYNC = 'sync-visitas';
  var syncEnCurso = null; // Promise del proceso activo: evita correr dos veces a la vez

  // Manda un mensaje a todas las pestañas/ventanas abiertas de la PWA
  function avisarClientes(mensaje) {
    return self.clients.matchAll({ includeUncontrolled: true, type: 'window' })
      .then(function (clientes) {
        clientes.forEach(function (cliente) {
          cliente.postMessage(mensaje);
        });
      });
  }

  /*
   * Envía UNA visita. Antes de hacer el POST vuelve a leer su estado en DB:
   * si otra ruta (la página o un sync anterior) ya la mandó, no se reenvía.
   * Resuelve 'sincronizado' | 'omitida' | 'error'; rechaza si no hay red.
   */
  function enviarUna(idVisita) {
    return DB.obtener('outbox_visitas', idVisita).then(function (visita) {
      if (!visita || visita.estatusSync !== 'pendiente') {
        return 'omitida';
      }
      return fetch(CONFIG.API_BASE + '/visitas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(visita)
      }).then(function (respuesta) {
        if (respuesta.ok) {
          // El servidor es idempotente: si ya existía responde 200 sin duplicar
          return DB.actualizarEstado(idVisita, 'sincronizado').then(function () {
            return DB.registrarBitacora('VISITA_SINCRONIZADA', 'SW envió ' + idVisita);
          }).then(function () {
            return avisarClientes({ tipo: 'VISITA_SINCRONIZADA', idVisita: idVisita });
          }).then(function () {
            return 'sincronizado';
          });
        }
        if (respuesta.status >= 400 && respuesta.status < 500) {
          // El servidor rechazó los datos: reintentar no sirve → 'error' (+1 intento)
          return DB.actualizarEstado(idVisita, 'error').then(function () {
            return DB.registrarBitacora('ERROR_SYNC', idVisita + ' HTTP ' + respuesta.status);
          }).then(function () {
            return 'error';
          });
        }
        // 5xx: falla temporal del servidor → sigue 'pendiente' y se reintenta
        throw new Error('Servidor respondió ' + respuesta.status);
      });
    });
  }

  /*
   * Lee los pendientes y los envía EN SECUENCIA (uno tras otro, no en paralelo),
   * así nunca hay dos POST de la misma visita al mismo tiempo.
   * Si alguna falla por red, al final rechaza para que el navegador reintente el sync.
   */
  function procesarPendientes() {
    if (syncEnCurso) {
      return syncEnCurso; // ya hay uno corriendo: reutilizamos la misma Promise
    }

    var resumen = { sincronizadas: 0, errores: 0, fallaRed: false };

    syncEnCurso = DB.obtenerPorIndice('outbox_visitas', 'estatusSync', 'pendiente')
      .then(function (pendientes) {
        // Cadena secuencial: cada .then espera al anterior
        return pendientes.reduce(function (cadena, visita) {
          return cadena.then(function () {
            return enviarUna(visita.idVisita).then(function (resultado) {
              if (resultado === 'sincronizado') resumen.sincronizadas++;
              if (resultado === 'error') resumen.errores++;
            }).catch(function () {
              resumen.fallaRed = true; // se queda 'pendiente'
            });
          });
        }, Promise.resolve());
      })
      .then(function () {
        return avisarClientes({
          tipo: 'SYNC_COMPLETADO',
          sincronizadas: resumen.sincronizadas,
          errores: resumen.errores
        });
      })
      .then(function () {
        syncEnCurso = null;
        if (resumen.fallaRed) {
          // Rechazar = el navegador vuelve a disparar 'sync' más tarde
          throw new Error('Quedaron visitas pendientes por falta de red.');
        }
        return resumen;
      }, function (error) {
        syncEnCurso = null;
        throw error;
      });

    return syncEnCurso;
  }

  // Background Sync: el navegador lo dispara cuando vuelve la conexión,
  // incluso con la PWA cerrada. waitUntil mantiene vivo el SW hasta terminar.
  self.addEventListener('sync', function (evento) {
    if (evento.tag === TAG_SYNC) {
      evento.waitUntil(procesarPendientes());
    }
  });

  // La página pide sincronizar ya (por ejemplo, al detectar 'online')
  self.addEventListener('message', function (evento) {
    if (evento.data && evento.data.tipo === 'FORZAR_SYNC') {
      evento.waitUntil(
        procesarPendientes().catch(function () { /* quedan pendientes; el sync reintentará */ })
      );
    }
  });

  global.SwSync = {
    TAG_SYNC: TAG_SYNC,
    procesarPendientes: procesarPendientes
  };
})(self);
