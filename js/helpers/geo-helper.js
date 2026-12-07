/*
 * geo-helper.js – Integrante 3
 * Módulo reutilizable de geolocalización con Pre-Permiso ético.
 * Ningún sensor se enciende al cargar: solo se pide la ubicación
 * después de que el usuario acepta la tarjeta de pre-permiso.
 * Sin async/await: todo con new Promise / .then / .catch.
 */
(function (global) {
  'use strict';

  var TIMEOUT_MS = 15000;      // tiempo máximo para obtener el GPS
  var RADIO_TIERRA_M = 6371000; // radio medio de la Tierra en metros

  // Crea un Error con un código claro para que el Integrante 4 active el Plan B
  function crearError(codigo, mensaje) {
    var error = new Error(mensaje);
    error.codigo = codigo; // 'DENEGADO' | 'TIMEOUT' | 'NO_DISPONIBLE'
    error.code = codigo;   // alias en inglés: js/ui/visita.js lo lee como err.code
    return error;
  }

  /*
   * Muestra una tarjeta propia explicando POR QUÉ se necesita la ubicación.
   * Resuelve true si el usuario pulsa "Permitir" y false si pulsa "Ahora no".
   * No llama a navigator.geolocation: eso lo hace obtenerUbicacion() después.
   */
  function mostrarPrePermiso(contenedor) {
    return new Promise(function (resolve) {
      if (!contenedor) {
        resolve(false);
        return;
      }

      contenedor.innerHTML =
        '<div class="prepermiso-tarjeta" role="dialog" aria-labelledby="prepermiso-geo-titulo">' +
        '  <h2 id="prepermiso-geo-titulo">📍 Necesitamos tu ubicación</h2>' +
        '  <p>La usamos <strong>solo una vez</strong> para comprobar que estás en la tienda ' +
        '     (a menos de 150 m). No te rastreamos ni guardamos tu recorrido.</p>' +
        '  <p>Si no la compartes, podrás registrar la visita con una justificación manual.</p>' +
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

  /*
   * Envuelve getCurrentPosition en una Promise.
   * Resuelve { lat, lng, precisionMetros } o rechaza con codigo
   * 'DENEGADO', 'TIMEOUT' o 'NO_DISPONIBLE'.
   */
  function obtenerUbicacion() {
    return new Promise(function (resolve, reject) {
      if (!('geolocation' in navigator)) {
        reject(crearError('NO_DISPONIBLE', 'Este dispositivo no tiene geolocalización.'));
        return;
      }

      navigator.geolocation.getCurrentPosition(
        function (posicion) {
          resolve({
            lat: posicion.coords.latitude,
            lng: posicion.coords.longitude,
            precisionMetros: Math.round(posicion.coords.accuracy)
          });
        },
        function (errorGeo) {
          // Códigos nativos: 1 = PERMISSION_DENIED, 2 = POSITION_UNAVAILABLE, 3 = TIMEOUT
          if (errorGeo.code === 1) {
            reject(crearError('DENEGADO', 'El usuario negó el permiso de ubicación.'));
          } else if (errorGeo.code === 3) {
            reject(crearError('TIMEOUT', 'El GPS tardó demasiado en responder.'));
          } else {
            reject(crearError('NO_DISPONIBLE', 'No se pudo obtener la ubicación.'));
          }
        },
        {
          enableHighAccuracy: true, // pedimos GPS real, no solo antenas/wifi
          timeout: TIMEOUT_MS,
          maximumAge: 0             // nunca reutilizar una posición vieja (evita visitas simuladas)
        }
      );
    });
  }

  // Convierte grados a radianes
  function aRadianes(grados) {
    return grados * Math.PI / 180;
  }

  /*
   * Fórmula de Haversine: distancia en metros entre dos puntos
   * sobre la superficie de la Tierra (considera su curvatura).
   */
  function distanciaMetros(lat1, lng1, lat2, lng2) {
    var dLat = aRadianes(lat2 - lat1);
    var dLng = aRadianes(lng2 - lng1);
    var a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(aRadianes(lat1)) * Math.cos(aRadianes(lat2)) *
      Math.sin(dLng / 2) * Math.sin(dLng / 2);
    var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return RADIO_TIERRA_M * c;
  }

  global.GeoHelper = {
    mostrarPrePermiso: mostrarPrePermiso,
    obtenerUbicacion: obtenerUbicacion,
    distanciaMetros: distanciaMetros
  };
})(self);
