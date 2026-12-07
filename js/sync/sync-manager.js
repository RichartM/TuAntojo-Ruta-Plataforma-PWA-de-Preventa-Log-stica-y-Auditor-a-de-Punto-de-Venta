/*
 * sync-manager.js – Integrante 3 (corre en la PÁGINA, no en el SW)
 * Patrón Outbox: toda visita se guarda primero en IndexedDB como 'pendiente'
 * y después se intenta el POST. Si no hay red, se registra Background Sync
 * ('sync-visitas') o, en Safari/iOS, se usa el respaldo con el evento 'online'.
 * Sin async/await.
 *
 * OJO: el contrato expone este módulo como self.SyncManager, que es el mismo
 * nombre que la API NATIVA de Background Sync. Por eso detectamos la API nativa
 * AQUÍ, antes de sobrescribir el nombre. Para preguntar si hay Background Sync
 * usen SyncManager.tieneBackgroundSync, no 'SyncManager' in window.
 */
(function (global) {
  'use strict';

  var TAG_SYNC = 'sync-visitas';

  // Detección de la API nativa ANTES de que este archivo pise el nombre
  var HAY_BACKGROUND_SYNC = !!navigator.serviceWorker && ('SyncManager' in global);

  var sincronizando = false; // bandera: evita dos procesos de respaldo a la vez

  // Avisa a la interfaz (panel, visita) que algo cambió en el Outbox
  function notificarInterfaz(detalle) {
    global.dispatchEvent(new CustomEvent('visitas-actualizadas', { detail: detalle || {} }));
  }

  // POST de una visita al servidor. Resuelve la Response o rechaza si no hay red.
  function postVisita(visita) {
    return fetch(CONFIG.API_BASE + '/visitas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(visita)
    });
  }

  /*
   * Registra la etiqueta 'sync-visitas' para que el SW envíe los pendientes
   * cuando regrese la red, aunque la PWA esté cerrada.
   * getRegistration() (y no .ready) para no quedarse colgado si no hay SW.
   */
  function registrarSync() {
    if (!HAY_BACKGROUND_SYNC) {
      return Promise.resolve(false); // Safari/iOS: lo cubre el respaldo 'online'
    }
    return navigator.serviceWorker.getRegistration().then(function (registro) {
      if (!registro || !registro.sync) return false;
      return registro.sync.register(TAG_SYNC).then(function () { return true; });
    }).catch(function () {
      return false;
    });
  }

  /*
   * API del contrato. Resuelve 'sincronizado' o 'pendiente'.
   * 1) Guarda la visita como 'pendiente' (si el teléfono se apaga a mitad del POST,
   *    la visita ya está a salvo en IndexedDB).
   * 2) Intenta el POST. OK → actualizarEstado 'sincronizado' + bitácora.
   * 3) Falla → se queda 'pendiente' y se registra Background Sync.
   */
  function enviarVisita(visita) {
    var copia = Object.assign({}, visita, {
      estatusSync: 'pendiente',
      intentos: visita.intentos || 0
    });

    function dejarPendiente(motivo) {
      return DB.registrarBitacora('VISITA_ENCOLADA', copia.idVisita + ' (' + motivo + ')')
        .then(registrarSync)
        .then(function () {
          notificarInterfaz({ idVisita: copia.idVisita, estatusSync: 'pendiente' });
          return 'pendiente';
        });
    }

    return DB.guardar('outbox_visitas', copia).then(function () {
      if (!navigator.onLine) {
        return dejarPendiente('sin conexión');
      }
      return postVisita(copia).then(function (respuesta) {
        if (!respuesta.ok) {
          return dejarPendiente('HTTP ' + respuesta.status);
        }
        return DB.actualizarEstado(copia.idVisita, 'sincronizado')
          .then(function () {
            return DB.registrarBitacora('VISITA_SINCRONIZADA', copia.idVisita);
          })
          .then(function () {
            notificarInterfaz({ idVisita: copia.idVisita, estatusSync: 'sincronizado' });
            return 'sincronizado';
          });
      }, function () {
        // fetch rechaza solo cuando no hay red (o CORS): encolar
        return dejarPendiente('falla de red');
      });
    });
  }

  /*
   * RESPALDO para navegadores SIN Background Sync (Safari/iOS).
   * Sin condiciones de carrera:
   *  - bandera 'sincronizando' para no correr dos veces,
   *  - pendientes en SECUENCIA (uno tras otro),
   *  - se vuelve a leer el estado en DB antes de cada POST,
   *  - el servidor es idempotente por idVisita (no duplica aunque llegue dos veces).
   */
  function procesarPendientesRespaldo() {
    if (sincronizando || !navigator.onLine) {
      return Promise.resolve({ sincronizadas: 0, errores: 0 });
    }
    sincronizando = true;
    var resumen = { sincronizadas: 0, errores: 0 };

    return DB.obtenerPorIndice('outbox_visitas', 'estatusSync', 'pendiente')
      .then(function (pendientes) {
        return pendientes.reduce(function (cadena, pendiente) {
          return cadena.then(function () {
            return DB.obtener('outbox_visitas', pendiente.idVisita).then(function (visita) {
              if (!visita || visita.estatusSync !== 'pendiente') return; // ya la mandó alguien
              return postVisita(visita).then(function (respuesta) {
                if (respuesta.ok) {
                  resumen.sincronizadas++;
                  return DB.actualizarEstado(visita.idVisita, 'sincronizado');
                }
                if (respuesta.status >= 400 && respuesta.status < 500) {
                  resumen.errores++;
                  return DB.actualizarEstado(visita.idVisita, 'error');
                }
                // 5xx: se queda pendiente para el siguiente intento
              }).catch(function () { /* sin red: se queda pendiente */ });
            });
          });
        }, Promise.resolve());
      })
      .then(function () {
        return DB.registrarBitacora('SYNC_RESPALDO',
          resumen.sincronizadas + ' sincronizadas, ' + resumen.errores + ' errores');
      })
      .then(function () {
        sincronizando = false;
        notificarInterfaz({ tipo: 'SYNC_COMPLETADO', sincronizadas: resumen.sincronizadas, errores: resumen.errores });
        return resumen;
      }, function (error) {
        sincronizando = false;
        throw error;
      });
  }

  // Pide al SW que procese la cola ahora mismo
  function forzarSync() {
    if (navigator.serviceWorker && navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage({ tipo: 'FORZAR_SYNC' });
    }
  }

  /*
   * Al volver la red:
   *  - CON Background Sync: la página NO envía nada (lo hace el SW con 'sync');
   *    solo le manda 'FORZAR_SYNC' para acelerar. Así no hay doble envío.
   *  - SIN Background Sync (iOS): la página procesa la cola con el respaldo.
   */
  function alVolverRed() {
    if (HAY_BACKGROUND_SYNC) {
      forzarSync();
    } else {
      procesarPendientesRespaldo().catch(function () { /* se reintenta en el próximo 'online' */ });
    }
  }

  global.addEventListener('online', alVolverRed);

  // Mensajes del SW → evento para que la interfaz se refresque
  if (navigator.serviceWorker) {
    navigator.serviceWorker.addEventListener('message', function (evento) {
      var datos = evento.data || {};
      if (datos.tipo === 'SYNC_COMPLETADO' || datos.tipo === 'VISITA_SINCRONIZADA') {
        notificarInterfaz(datos);
      }
    });
  }

  // iOS: al reabrir la PWA ya con red, 'online' no se dispara; revisamos al cargar
  global.addEventListener('load', function () {
    if (navigator.onLine) alVolverRed();
  });

  global.SyncManager = {
    TAG_SYNC: TAG_SYNC,
    tieneBackgroundSync: HAY_BACKGROUND_SYNC,
    enviarVisita: enviarVisita,
    procesarPendientes: procesarPendientesRespaldo,
    forzarSync: forzarSync
  };
})(self);
