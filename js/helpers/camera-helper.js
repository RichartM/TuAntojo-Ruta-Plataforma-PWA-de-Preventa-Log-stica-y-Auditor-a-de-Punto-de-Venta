/*
 * camera-helper.js – Integrante 3
 * Módulo reutilizable de cámara con Pre-Permiso ético.
 * - La cámara NO se enciende al cargar la página.
 * - track.stop() en TODOS los tracks al alternar o detener (libera el hardware).
 * - RN-06: toda foto se redimensiona en un <canvas> oculto a máx. 800 px de ancho
 *   y se exporta como JPEG calidad 0.7 antes de ir al Outbox.
 * - Respaldo para iOS antiguo o sin getUserMedia: <input type="file" capture>.
 * Sin async/await.
 */
(function (global) {
  'use strict';

  var ANCHO_MAXIMO = 800;  // RN-06
  var CALIDAD_JPEG = 0.7;  // RN-06

  var streamActual = null;          // MediaStream abierto
  var videoActual = null;           // <video> donde se muestra
  var modoCamara = 'environment';   // 'environment' (trasera) | 'user' (frontal)

  // ¿El navegador soporta getUserMedia?
  function soportaCamara() {
    return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  }

  /*
   * Tarjeta de pre-permiso: explica por qué pedimos la cámara.
   * Resuelve true (Permitir) o false (Ahora no). No enciende la cámara.
   */
  function mostrarPrePermiso(contenedor) {
    return new Promise(function (resolve) {
      if (!contenedor) {
        resolve(false);
        return;
      }

      contenedor.innerHTML =
        '<div class="prepermiso-tarjeta" role="dialog" aria-labelledby="prepermiso-cam-titulo">' +
        '  <h2 id="prepermiso-cam-titulo">📷 Necesitamos tu cámara</h2>' +
        '  <p>Se usa <strong>solo</strong> para tomar la foto de evidencia del exhibidor. ' +
        '     La cámara se apaga en cuanto tomas la foto.</p>' +
        '  <p>Es obligatoria cuando el exhibidor está vacío o invadido por la competencia.</p>' +
        '  <div class="prepermiso-botones">' +
        '    <button type="button" class="btn btn-secundario" data-accion="no">Ahora no</button>' +
        '    <button type="button" class="btn btn-primario" data-accion="si">Permitir</button>' +
        '  </div>' +
        '</div>';

      contenedor.hidden = false;

      function cerrar(respuesta) {
        contenedor.removeEventListener('click', alHacerClic);
        contenedor.innerHTML = '';
        contenedor.hidden = true;
        resolve(respuesta);
      }

      function alHacerClic(evento) {
        var accion = evento.target.getAttribute('data-accion');
        if (accion === 'si') cerrar(true);
        if (accion === 'no') cerrar(false);
      }

      contenedor.addEventListener('click', alHacerClic);
    });
  }

  // Detiene TODOS los tracks del stream actual (video y, si hubiera, audio)
  function detenerTracks() {
    if (streamActual) {
      streamActual.getTracks().forEach(function (track) {
        track.stop();
      });
      streamActual = null;
    }
  }

  // Abre la cámara con el modo actual y la conecta al <video>
  function abrirStream() {
    return navigator.mediaDevices.getUserMedia({
      video: { facingMode: modoCamara, width: { ideal: 1280 } },
      audio: false
    }).then(function (stream) {
      streamActual = stream;
      videoActual.srcObject = stream;
      // En iOS el <video> necesita playsinline + muted para reproducir sin pantalla completa
      return videoActual.play().catch(function () { /* autoplay ya lo inicia */ });
    });
  }

  /*
   * Enciende la cámara trasera dentro de videoEl.
   * Rechaza con codigo 'NO_DISPONIBLE' si no hay getUserMedia
   * (la interfaz debe usar capturar(), que cae al input file).
   */
  function iniciar(videoEl) {
    if (!soportaCamara()) {
      var error = new Error('getUserMedia no disponible; usar respaldo con input file.');
      error.codigo = 'NO_DISPONIBLE';
      error.code = 'NO_DISPONIBLE'; // alias que lee js/ui/visita.js
      return Promise.reject(error);
    }
    videoActual = videoEl;
    modoCamara = 'environment';
    detenerTracks(); // por si quedó una abierta
    return abrirStream();
  }

  /*
   * Alterna entre cámara trasera y frontal.
   * Primero hace track.stop() de TODOS los tracks: muchos teléfonos
   * no permiten abrir la segunda cámara si la primera sigue ocupada.
   */
  function alternar() {
    if (!videoActual) {
      return Promise.reject(new Error('La cámara no está iniciada.'));
    }
    detenerTracks();
    modoCamara = (modoCamara === 'environment') ? 'user' : 'environment';
    return abrirStream();
  }

  // Apaga la cámara y libera el <video>
  function detener() {
    detenerTracks();
    if (videoActual) {
      videoActual.srcObject = null;
    }
  }

  /*
   * RN-06: dibuja la fuente en un <canvas> oculto con máx. 800 px de ancho
   * (manteniendo la proporción) y devuelve un JPEG base64 calidad 0.7.
   */
  function comprimir(fuente, anchoOriginal, altoOriginal) {
    var escala = anchoOriginal > ANCHO_MAXIMO ? ANCHO_MAXIMO / anchoOriginal : 1;
    var canvas = document.createElement('canvas'); // nunca se agrega al DOM: está oculto
    canvas.width = Math.round(anchoOriginal * escala);
    canvas.height = Math.round(altoOriginal * escala);
    canvas.getContext('2d').drawImage(fuente, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', CALIDAD_JPEG);
  }

  // Captura el cuadro actual del <video>
  function capturarDeVideo() {
    return new Promise(function (resolve, reject) {
      if (!videoActual || !videoActual.videoWidth) {
        reject(new Error('El video todavía no tiene imagen.'));
        return;
      }
      resolve(comprimir(videoActual, videoActual.videoWidth, videoActual.videoHeight));
    });
  }

  /*
   * Respaldo para iOS o navegadores sin getUserMedia:
   * abre la cámara nativa con <input type="file" capture="environment">
   * y comprime igual que la captura normal (RN-06).
   * Debe llamarse dentro del clic del usuario (el executor corre sincrónico).
   */
  function capturarDeArchivo() {
    return new Promise(function (resolve, reject) {
      var input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.setAttribute('capture', 'environment');

      input.addEventListener('change', function () {
        var archivo = input.files && input.files[0];
        if (!archivo) {
          reject(new Error('No se seleccionó ninguna foto.'));
          return;
        }
        var url = URL.createObjectURL(archivo);
        var imagen = new Image();
        imagen.onload = function () {
          var base64 = comprimir(imagen, imagen.naturalWidth, imagen.naturalHeight);
          URL.revokeObjectURL(url); // liberar memoria
          resolve(base64);
        };
        imagen.onerror = function () {
          URL.revokeObjectURL(url);
          reject(new Error('No se pudo leer la foto.'));
        };
        imagen.src = url;
      });

      input.click();
    });
  }

  /*
   * Devuelve Promise<base64 JPEG>. Si la cámara está abierta usa el <video>;
   * si no hay getUserMedia usa el respaldo del input file.
   */
  function capturar() {
    if (streamActual) {
      return capturarDeVideo();
    }
    return capturarDeArchivo();
  }

  global.CameraHelper = {
    soportaCamara: soportaCamara,
    mostrarPrePermiso: mostrarPrePermiso,
    iniciar: iniciar,
    alternar: alternar,
    detener: detener,
    capturar: capturar
  };
})(self);
