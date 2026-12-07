/**
 * TuAntojo Ruta – Arranque del App Shell (Integrante 1).
 *
 * - Navegación por hash entre vistas, filtrada por rol operativo.
 * - Indicador de conectividad (online/offline).
 * - Avisos breves (toasts) reutilizables por los demás módulos.
 * - Registro del Service Worker y aviso de nueva versión.
 *
 * Sin async/await: solo Promise, .then() y .catch().
 * Expone self.App para que los demás integrantes se enganchen.
 */
(function (global) {
  'use strict';

  var CLAVE_ROL = 'tuantojo:rol';
  var VISTA_INICIAL = { preventista: 'ruta', supervisor: 'panel' };
  var rolActual = 'preventista';

  function $(selector, raiz) { return (raiz || document).querySelector(selector); }
  function $$(selector, raiz) { return Array.prototype.slice.call((raiz || document).querySelectorAll(selector)); }

  function leerPreferencia(clave, porDefecto) {
    try { return global.localStorage.getItem(clave) || porDefecto; } catch (e) { return porDefecto; }
  }

  function guardarPreferencia(clave, valor) {
    try { global.localStorage.setItem(clave, valor); } catch (e) { /* modo privado */ }
  }

  /* ------------------------------ Avisos ------------------------------ */

  /**
   * Muestra un aviso breve. opciones: { accion: 'Texto', alAccionar: fn, duracionMs }
   */
  function avisar(mensaje, opciones) {
    var op = opciones || {};
    var contenedor = $('#avisos');
    var aviso = document.createElement('div');
    aviso.className = 'aviso';
    aviso.setAttribute('role', 'status');

    var texto = document.createElement('span');
    texto.textContent = mensaje;
    aviso.appendChild(texto);

    if (op.accion && typeof op.alAccionar === 'function') {
      var boton = document.createElement('button');
      boton.type = 'button';
      boton.textContent = op.accion;
      boton.addEventListener('click', function () {
        op.alAccionar();
        aviso.remove();
      });
      aviso.appendChild(boton);
    }

    contenedor.appendChild(aviso);
    if (op.duracionMs !== 0) {
      global.setTimeout(function () { aviso.remove(); }, op.duracionMs || 4000);
    }
    return aviso;
  }

  /* ---------------------------- Rol y vistas --------------------------- */

  function vistaPermitida(nombre) {
    var vista = $('.vista[data-vista="' + nombre + '"]');
    if (!vista) { return false; }
    var rolVista = vista.getAttribute('data-rol-vista');
    return rolVista === 'todos' || rolVista === rolActual;
  }

  function mostrarVista(nombre) {
    if (!vistaPermitida(nombre)) { nombre = VISTA_INICIAL[rolActual]; }

    $$('.vista').forEach(function (v) {
      v.hidden = v.getAttribute('data-vista') !== nombre;
    });
    $$('.navegacion__item').forEach(function (a) {
      if (a.getAttribute('href') === '#' + nombre) {
        a.setAttribute('aria-current', 'page');
      } else {
        a.removeAttribute('aria-current');
      }
    });

    var principal = $('#contenido');
    if (principal) { principal.focus({ preventScroll: true }); }
    global.scrollTo(0, 0);
    global.dispatchEvent(new CustomEvent('vista-cambiada', { detail: { vista: nombre, rol: rolActual } }));
  }

  function aplicarRol(rol) {
    rolActual = rol === 'supervisor' ? 'supervisor' : 'preventista';
    document.body.setAttribute('data-rol', rolActual);
    guardarPreferencia(CLAVE_ROL, rolActual);

    $('#texto-rol').textContent = rolActual === 'supervisor' ? 'Supervisor' : 'Preventista';
    $$('.selector-rol__opcion').forEach(function (b) {
      b.setAttribute('aria-checked', String(b.getAttribute('data-rol') === rolActual));
    });
    $$('.navegacion__item').forEach(function (a) {
      var r = a.getAttribute('data-rol-vista');
      a.hidden = !(r === 'todos' || r === rolActual);
    });

    global.dispatchEvent(new CustomEvent('rol-cambiado', { detail: { rol: rolActual } }));
  }

  function vistaDesdeHash() {
    return (global.location.hash || '').replace('#', '') || VISTA_INICIAL[rolActual];
  }

  function iniciarNavegacion() {
    $$('.selector-rol__opcion').forEach(function (boton) {
      boton.addEventListener('click', function () {
        aplicarRol(boton.getAttribute('data-rol'));
        global.location.hash = VISTA_INICIAL[rolActual];
      });
    });
    global.addEventListener('hashchange', function () { mostrarVista(vistaDesdeHash()); });

    aplicarRol(leerPreferencia(CLAVE_ROL, 'preventista'));
    mostrarVista(vistaDesdeHash());
  }

  /* ---------------------------- Conectividad --------------------------- */

  function pintarConectividad() {
    var enLinea = global.navigator.onLine;
    var indicador = $('#estado-red');
    indicador.classList.toggle('estado-red--offline', !enLinea);
    $('.estado-red__texto', indicador).textContent = enLinea ? 'En línea' : 'Sin conexión';
  }

  function iniciarConectividad() {
    pintarConectividad();
    global.addEventListener('online', function () {
      pintarConectividad();
      avisar('Conexión restablecida.');
    });
    global.addEventListener('offline', function () {
      pintarConectividad();
      avisar('Sin conexión: tus visitas se guardan en el dispositivo.');
    });
  }

  /* --------------------------- Service Worker -------------------------- */

  function avisarNuevaVersion(registro) {
    avisar('Hay una nueva versión disponible.', {
      accion: 'Actualizar',
      duracionMs: 0,
      alAccionar: function () {
        if (registro.waiting) { registro.waiting.postMessage({ tipo: 'ACTIVAR_NUEVA_VERSION' }); }
      }
    });
  }

  function vigilarActualizaciones(registro) {
    if (registro.waiting && global.navigator.serviceWorker.controller) {
      avisarNuevaVersion(registro);
    }
    registro.addEventListener('updatefound', function () {
      var nuevo = registro.installing;
      if (!nuevo) { return; }
      nuevo.addEventListener('statechange', function () {
        if (nuevo.state === 'installed' && global.navigator.serviceWorker.controller) {
          avisarNuevaVersion(registro);
        }
      });
    });
  }

  /**
   * Registra ./sw.js con scope ./ (funciona en GitHub Pages bajo /<repo>/).
   * Resuelve el ServiceWorkerRegistration o null si no hay soporte.
   */
  function registrarServiceWorker() {
    if (!('serviceWorker' in global.navigator)) {
      return Promise.resolve(null);
    }

    // Solo se recarga al cambiar de una versión a otra, no en la primera
    // instalación (clients.claim también dispara controllerchange).
    var habiaControlador = !!global.navigator.serviceWorker.controller;
    var recargando = false;
    global.navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (recargando || !habiaControlador) { habiaControlador = true; return; }
      recargando = true;
      global.location.reload();
    });

    return global.navigator.serviceWorker.register('./sw.js', { scope: './' })
      .then(function (registro) {
        vigilarActualizaciones(registro);
        return registro;
      })
      .catch(function (error) {
        console.error('[App] No se pudo registrar el Service Worker:', error);
        return null;
      });
  }

  /* ------------------------------ Arranque ----------------------------- */

  var listo = null;

  function iniciar() {
    var version = $('#version-app');
    if (version && global.CONFIG) { version.textContent = global.CONFIG.VERSION; }

    iniciarNavegacion();
    iniciarConectividad();
    listo = registrarServiceWorker();

    global.dispatchEvent(new CustomEvent('app-lista'));
    return listo;
  }

  global.App = {
    avisar: avisar,
    mostrarVista: mostrarVista,
    obtenerRol: function () { return rolActual; },
    /** Promise con el registro del Service Worker (o null). */
    serviceWorkerListo: function () { return listo || Promise.resolve(null); }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', iniciar);
  } else {
    iniciar();
  }
})(self);
