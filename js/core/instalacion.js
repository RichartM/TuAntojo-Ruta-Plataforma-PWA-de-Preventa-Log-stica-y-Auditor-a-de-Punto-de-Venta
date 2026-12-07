/**
 * TuAntojo Ruta – Instalabilidad multiplataforma (Integrante 1).
 *
 * - Android/Chrome/Edge: captura beforeinstallprompt y muestra el botón
 *   propio "Instalar" del encabezado.
 * - iOS/iPadOS Safari: no existe beforeinstallprompt, así que se muestran
 *   instrucciones visuales (Compartir → Agregar a inicio).
 * - Si la app ya corre instalada (standalone) no se ofrece instalar.
 *
 * Sin async/await. Expone self.Instalacion.
 */
(function (global) {
  'use strict';

  var CLAVE_IOS_DESCARTADO = 'tuantojo:ios-instrucciones-descartadas';
  var eventoDiferido = null;

  function esStandalone() {
    return (global.matchMedia && global.matchMedia('(display-mode: standalone)').matches) ||
      global.navigator.standalone === true;
  }

  /** iPhone/iPod/iPad, incluido iPadOS 13+ que se anuncia como Mac. */
  function esIOS() {
    var ua = global.navigator.userAgent || '';
    var iPadOS = global.navigator.platform === 'MacIntel' && global.navigator.maxTouchPoints > 1;
    return /iphone|ipad|ipod/i.test(ua) || iPadOS;
  }

  /** Safari real (en iOS los demás navegadores no permiten instalar PWA antes de iOS 16.4). */
  function esSafari() {
    var ua = global.navigator.userAgent || '';
    return /safari/i.test(ua) && !/crios|fxios|edgios|opios/i.test(ua);
  }

  function botonInstalar() {
    return document.getElementById('btn-instalar');
  }

  function avisar(texto) {
    if (global.App && global.App.avisar) { global.App.avisar(texto); }
  }

  /* ------------------------- Android / Chrome ------------------------- */

  /**
   * Lanza el cuadro nativo de instalación. Resuelve 'accepted',
   * 'dismissed' o 'no-disponible'.
   */
  function instalar() {
    if (!eventoDiferido) {
      if (esIOS()) { mostrarInstruccionesIOS(true); }
      return Promise.resolve('no-disponible');
    }
    var evento = eventoDiferido;
    eventoDiferido = null;
    botonInstalar().hidden = true;

    evento.prompt();
    return evento.userChoice.then(function (eleccion) {
      if (eleccion.outcome !== 'accepted') {
        avisar('Puedes instalar la app cuando quieras desde el botón Instalar.');
      }
      return eleccion.outcome;
    });
  }

  function escucharBeforeInstallPrompt() {
    global.addEventListener('beforeinstallprompt', function (evento) {
      evento.preventDefault(); // evita el mini-infobar y usamos nuestro botón
      eventoDiferido = evento;
      botonInstalar().hidden = false;
    });

    global.addEventListener('appinstalled', function () {
      eventoDiferido = null;
      botonInstalar().hidden = true;
      avisar('TuAntojo Ruta quedó instalada en tu dispositivo.');
    });
  }

  /* ------------------------------- iOS -------------------------------- */

  function cerrarModal(modal, recordar) {
    if (recordar) {
      try { global.localStorage.setItem(CLAVE_IOS_DESCARTADO, '1'); } catch (e) { /* privado */ }
    }
    modal.remove();
    var boton = botonInstalar();
    if (boton) { boton.focus(); }
  }

  function crearModalIOS() {
    var modal = document.createElement('div');
    modal.className = 'modal';
    modal.id = 'modal-ios';
    modal.innerHTML =
      '<div class="modal__panel" role="dialog" aria-modal="true" aria-labelledby="titulo-ios">' +
        '<h2 id="titulo-ios">Instala TuAntojo Ruta</h2>' +
        '<p>Para usarla sin conexión como una app en tu iPhone:</p>' +
        '<ol class="modal__pasos">' +
          '<li>Toca <strong>Compartir</strong> <span class="icono-compartir" aria-hidden="true"></span> en la barra de Safari.</li>' +
          '<li>Desliza y elige <strong>Agregar a inicio</strong>.</li>' +
          '<li>Toca <strong>Agregar</strong> y abre la app desde tu pantalla de inicio.</li>' +
        '</ol>' +
        '<button type="button" class="boton boton--primario boton--bloque" data-cerrar>Entendido</button>' +
      '</div>';

    modal.addEventListener('click', function (e) {
      if (e.target === modal || e.target.hasAttribute('data-cerrar')) { cerrarModal(modal, true); }
    });
    modal.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { cerrarModal(modal, true); }
    });
    return modal;
  }

  /** forzar = true ignora que el usuario ya las haya descartado antes. */
  function mostrarInstruccionesIOS(forzar) {
    if (document.getElementById('modal-ios')) { return; }
    var descartado = false;
    try { descartado = global.localStorage.getItem(CLAVE_IOS_DESCARTADO) === '1'; } catch (e) { /* privado */ }
    if (descartado && !forzar) { return; }

    var modal = crearModalIOS();
    document.body.appendChild(modal);
    modal.querySelector('[data-cerrar]').focus();
  }

  /* ------------------------------ Arranque ----------------------------- */

  function iniciar() {
    var boton = botonInstalar();
    if (!boton) { return; }

    if (esStandalone()) {
      boton.hidden = true;
      document.documentElement.classList.add('modo-standalone');
      return;
    }

    boton.addEventListener('click', function () { instalar(); });

    if (esIOS()) {
      // En iOS el botón abre las instrucciones manuales
      boton.hidden = false;
      if (esSafari()) {
        global.setTimeout(function () { mostrarInstruccionesIOS(false); }, 1500);
      }
    }
  }

  escucharBeforeInstallPrompt();

  global.Instalacion = {
    instalar: instalar,
    esIOS: esIOS,
    esStandalone: esStandalone,
    mostrarInstruccionesIOS: function () { mostrarInstruccionesIOS(true); }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', iniciar);
  } else {
    iniciar();
  }
})(self);
