/**
 * visita.js — Flujo de la visita en campo (Integrante 4).
 *
 * Se monta sobre el App Shell de develop (index.html):
 *   Vista "ruta"   → #lista-tiendas: búsqueda y selección de tienda.
 *   Vista "visita" → #estado-ubicacion  (RN-01 / RN-02: GPS o Plan B)
 *                    #form-pedido       (RN-03 / RN-04: precio y crédito)
 *                    #form-anaquel      (RN-05: exhibidor y foto)
 *                    #contenedor-camara / #camara-preview (video con playsinline)
 *                    #btn-cerrar-visita (Reglas.validarCierre → SyncManager)
 *
 * El documento que se guarda se arma con TuAntojo.Modelos.VisitaOutbox
 * y se valida con su validar() antes de enviarlo.
 *
 * Depende de: Reglas, CalculoPedido, TuAntojo.Modelos, App (develop),
 *             GeoHelper, CameraHelper, SyncManager (Integrante 3),
 *             Catalogo (Integrante 2, opcional: si no existe se leen ./data/*.json).
 * Ningún sensor se enciende al cargar la página.
 * Se expone como self.VistaVisita.
 */
(function (global) {
  'use strict';

  var doc = global.document;
  var R = global.Reglas;
  var Calc = global.CalculoPedido;

  var ETIQUETAS_EXHIBIDOR = {
    optimo: { titulo: 'Óptimo', detalle: 'Surtido con productos TuAntojo' },
    parcial: { titulo: 'Parcial', detalle: 'Faltan productos' },
    vacio: { titulo: 'Vacío', detalle: 'Sin producto (requiere foto)' },
    invadido: { titulo: 'Invadido', detalle: 'Productos de la competencia (requiere foto)' }
  };

  var el = {};          // referencias a los contenedores del App Shell
  var estado = null;
  var tiendas = [];
  var productos = [];
  var tiendasPorId = {};
  var productosPorSku = {};

  /* ======================= Utilidades ======================= */

  function esc(valor) {
    return String(valor === null || valor === undefined ? '' : valor)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function moneda(n) {
    return '$' + Number(n || 0).toFixed(2);
  }

  function $(id) {
    return doc.getElementById(id);
  }

  /** Aviso breve con el sistema de toasts del App Shell (Integrante 1). */
  function avisar(texto) {
    if (!texto) { return; }
    if (global.App && typeof global.App.avisar === 'function') {
      global.App.avisar(texto);
    }
  }

  function mensajeError(err) {
    return err && err.message ? err.message : 'error desconocido';
  }

  function requiere(nombre) {
    if (global[nombre]) { return Promise.resolve(global[nombre]); }
    return Promise.reject(new Error('El módulo ' + nombre + ' todavía no está disponible.'));
  }

  function estadoInicial() {
    return {
      tienda: null,
      idVisita: null,
      coordenadas: null,
      lecturaImprecisa: null,
      geocerca: null,
      validacionGeocerca: null,
      justificacionManual: null,
      mostrarPlanB: false,
      motivoSugerido: '',
      ubicando: false,
      pedido: Calc.crear(),
      observacion: { estadoExhibidor: '', comentarios: '', evidenciaFotoBase64: null, requiereMantenimiento: false },
      camaraActiva: false,
      guardando: false
    };
  }

  function hayAvance() {
    return !!estado.tienda && (estado.pedido.items.length > 0 || !!estado.observacion.estadoExhibidor ||
      !!estado.coordenadas || estado.validacionGeocerca === 'manual');
  }

  /* ======================= Documento de la visita ======================= */

  /** Borrador plano que evalúan las reglas de negocio. */
  function borrador() {
    return {
      idVisita: estado.idVisita,
      idTienda: estado.tienda ? estado.tienda.idTienda : null,
      coordenadas: estado.coordenadas,
      validacionGeocerca: estado.validacionGeocerca,
      justificacionManual: estado.justificacionManual,
      pedido: Calc.paraVisita(estado.pedido),
      observacion: {
        estadoExhibidor: estado.observacion.estadoExhibidor,
        comentarios: estado.observacion.comentarios.trim(),
        evidenciaFotoBase64: estado.observacion.evidenciaFotoBase64,
        requiereMantenimiento: estado.observacion.requiereMantenimiento
      }
    };
  }

  /**
   * Documento VisitaOutbox (modelo de develop) listo para el Outbox.
   * El modelo RegistroVisita no tiene campo para el Plan B, así que la
   * justificación (RN-01) y la distancia (RN-02) se agregan al registro.
   */
  function documentoOutbox(b) {
    var M = global.TuAntojo && global.TuAntojo.Modelos;
    if (!M || !M.VisitaOutbox) { throw new Error('Los modelos de datos no están cargados.'); }
    var documento = M.VisitaOutbox.crear({
      registroVisita: {
        idVisita: b.idVisita,
        idTienda: b.idTienda,
        coordenadas: b.coordenadas,
        validacionGeocerca: b.validacionGeocerca
      },
      pedido: b.pedido,
      observacionAnaquel: b.observacion
    });
    documento.registroVisita.justificacionManual = b.justificacionManual;
    documento.registroVisita.distanciaMetros = estado.geocerca ? estado.geocerca.distanciaMetros : null;
    return documento;
  }

  /** Reglas de negocio + validación estructural del modelo. */
  function validarTodo() {
    if (!estado.tienda) { return { ok: false, errores: ['Elige una tienda en la pestaña Ruta.'], documento: null }; }
    var b = borrador();
    var errores = R.validarCierre(b, estado.tienda, productosPorSku).errores;
    var documento = null;
    if (!errores.length) {
      try {
        documento = documentoOutbox(b);
        var estructura = global.TuAntojo.Modelos.VisitaOutbox.validar(documento);
        errores = errores.concat(estructura.errores);
      } catch (e) {
        errores.push(mensajeError(e));
      }
    }
    return { ok: errores.length === 0, errores: errores, documento: documento };
  }

  /* ======================= Vista Ruta ======================= */

  function renderRuta() {
    if (!el.lista) { return; }
    if (!tiendas.length) {
      el.lista.innerHTML = '<p class="vacio">No hay tiendas en el catálogo local. Conéctate una vez para descargarlo.</p>';
      return;
    }
    var items = tiendas.map(function (t) {
      var texto = (t.idTienda + ' ' + t.nombreTienda + ' ' + t.propietario + ' ' + t.direccion).toLowerCase();
      var credito = t.limiteCredito > 0 ? 'Crédito ' + moneda(t.limiteCredito) : 'Sin crédito';
      var actual = estado.tienda && estado.tienda.idTienda === t.idTienda;
      return '<button type="button" class="tarjeta va-tienda' + (actual ? ' va-tienda--actual' : '') + '"' +
        ' data-accion="elegir-tienda" data-id="' + esc(t.idTienda) + '" data-busqueda="' + esc(texto) + '"' +
        (t.activo ? '' : ' disabled') + '>' +
        '<strong>' + esc(t.nombreTienda) + '</strong>' +
        '<span>' + esc(t.idTienda) + ' · ' + esc(t.propietario) + '</span>' +
        '<small>' + esc(t.direccion) + '</small>' +
        '<small class="va-tienda__extra">' + (t.activo ? esc(credito) : 'Tienda inactiva') +
          (actual ? ' · visita en curso' : '') + '</small>' +
        '</button>';
    }).join('');
    el.lista.innerHTML =
      '<input type="search" id="va-buscar" class="va-input" placeholder="Buscar por código, nombre o dirección" autocomplete="off">' +
      items;
  }

  function filtrarTiendas(texto) {
    var q = texto.trim().toLowerCase();
    Array.prototype.forEach.call(el.lista.querySelectorAll('[data-busqueda]'), function (b) {
      b.hidden = q !== '' && b.getAttribute('data-busqueda').indexOf(q) === -1;
    });
  }

  function elegirTienda(boton) {
    var id = boton.getAttribute('data-id');
    var tienda = tiendasPorId[id];
    if (!tienda || !tienda.activo) { return; }

    var cambiaDeTienda = !estado.tienda || estado.tienda.idTienda !== id;
    // Cambiar de tienda con una visita a medias se confirma con un segundo toque.
    if (cambiaDeTienda && hayAvance() && !boton.hasAttribute('data-armado')) {
      boton.setAttribute('data-armado', '');
      boton.querySelector('.va-tienda__extra').textContent = 'Toca otra vez para descartar la visita en curso';
      return;
    }
    if (cambiaDeTienda) {
      detenerCamara();
      estado = estadoInicial();
      estado.tienda = tienda;
      estado.idVisita = R.generarIdVisita(); // fijo para toda la visita: reintentos idempotentes
    }
    renderTodo();
    global.location.hash = '#visita';
  }

  /* ======================= Presencia (RN-01 / RN-02) ======================= */

  function tieneLecturaValida() {
    return estado.validacionGeocerca === 'en_sitio' || estado.validacionGeocerca === 'fuera_rango';
  }

  function etiquetaMotivo(valor) {
    for (var i = 0; i < R.MOTIVOS_PLAN_B.length; i++) {
      if (R.MOTIVOS_PLAN_B[i].valor === valor) { return R.MOTIVOS_PLAN_B[i].etiqueta; }
    }
    return valor || '';
  }

  function renderPresencia() {
    if (!el.ubicacion) { return; }
    el.ubicacion.className = 'va-presencia';
    var html = '';

    if (estado.validacionGeocerca === 'en_sitio') {
      html += '<p class="va-resultado va-resultado--ok">✔ En sitio: a ' + estado.geocerca.distanciaMetros +
        ' m de la tienda (precisión ' + Math.round(estado.coordenadas.precisionMetros) + ' m).</p>';
    } else if (estado.validacionGeocerca === 'fuera_rango') {
      html += '<p class="va-resultado va-resultado--alerta">⚠ Fuera de rango: a ' + estado.geocerca.distanciaMetros +
        ' m (máximo ' + R.RADIO_GEOCERCA_M + ' m). Explica el motivo en los comentarios del anaquel.</p>';
    } else if (estado.validacionGeocerca === 'manual') {
      html += '<p class="va-resultado va-resultado--alerta">✎ Registro manual: ' + esc(etiquetaMotivo(estado.justificacionManual)) + '.</p>';
    } else {
      html += '<p class="vista__ayuda">Confirma que estás en la tienda. La ubicación se toma sólo una vez y no se rastrea.</p>';
    }

    html += '<div class="va-acciones">' +
      '<button type="button" class="boton boton--primario" data-accion="geo"' + (estado.ubicando ? ' disabled' : '') + '>' +
        (estado.ubicando ? 'Obteniendo ubicación…' : (estado.coordenadas ? 'Volver a ubicar' : 'Registrar mi ubicación')) +
      '</button>';
    if (!estado.mostrarPlanB && !estado.validacionGeocerca) {
      html += '<button type="button" class="boton boton--secundario" data-accion="plan-b">No puedo usar el GPS</button>';
    }
    html += '</div>';

    if (estado.mostrarPlanB) {
      var opciones = '<option value="">Selecciona la justificación…</option>' + R.MOTIVOS_PLAN_B.map(function (m) {
        return '<option value="' + m.valor + '"' + (m.valor === estado.motivoSugerido ? ' selected' : '') + '>' + esc(m.etiqueta) + '</option>';
      }).join('');
      html += '<fieldset class="va-planb">' +
        '<legend>Plan B: registro manual</legend>' +
        '<label>Justificación<select id="va-motivo" class="va-input">' + opciones + '</select></label>' +
        '<label>Código de la tienda (está en el exhibidor)' +
          '<input id="va-codigo" class="va-input" autocomplete="off" placeholder="Ej. ' + esc(estado.tienda.idTienda) + '"></label>' +
        '<button type="button" class="boton boton--primario" data-accion="confirmar-plan-b">Confirmar registro manual</button>' +
        '</fieldset>';
    }
    el.ubicacion.innerHTML = html;
  }

  /** GeoHelper rechaza con error.codigo: DENEGADO | TIMEOUT | NO_DISPONIBLE. */
  function motivoDesdeError(err) {
    var codigo = err ? String(err.codigo || err.code || '') : '';
    if (codigo === 'DENEGADO') { return 'permiso_denegado'; }
    if (codigo === 'NO_DISPONIBLE') { return 'dispositivo_sin_gps'; }
    return 'gps_sin_senal';
  }

  function registrarUbicacion() {
    var Geo;
    requiere('GeoHelper')
      .then(function (geo) {
        Geo = geo;
        return Geo.mostrarPrePermiso(el.prepermiso);
      })
      .then(function (acepto) {
        if (!acepto) {
          estado.mostrarPlanB = true;
          estado.motivoSugerido = 'permiso_denegado';
          avisar('Sin ubicación: usa el Plan B manual para continuar.');
          return null;
        }
        estado.ubicando = true;
        renderPresencia();
        return Geo.obtenerUbicacion().then(aplicarUbicacion);
      })
      .catch(function (err) {
        estado.mostrarPlanB = true;
        estado.motivoSugerido = motivoDesdeError(err);
        avisar('No se pudo obtener la ubicación: ' + mensajeError(err));
      })
      .then(function () {
        estado.ubicando = false;
        renderPresencia();
        renderAnaquel();
        renderCierre();
      });
  }

  function aplicarUbicacion(coords) {
    var resultado = R.evaluarGeocerca(coords, estado.tienda);
    if (resultado.estado === 'precision_insuficiente') {
      estado.lecturaImprecisa = coords;
      estado.mostrarPlanB = true;
      estado.motivoSugerido = 'precision_insuficiente';
      avisar('Precisión de ' + Math.round(coords.precisionMetros) + ' m (se requieren ≤ ' + R.PRECISION_MAXIMA_M +
        ' m). Reintenta en un lugar despejado o usa el Plan B.');
      return;
    }
    estado.coordenadas = coords;
    estado.lecturaImprecisa = null;
    estado.geocerca = resultado;
    estado.validacionGeocerca = resultado.estado;
    estado.justificacionManual = null;
    estado.mostrarPlanB = false;
  }

  function confirmarPlanB() {
    if (tieneLecturaValida()) {
      avisar('Ya hay una lectura GPS válida; el Plan B sólo aplica cuando no se puede ubicar.');
      return;
    }
    var motivo = $('va-motivo').value;
    var errores = R.validarPlanB(motivo, $('va-codigo').value, estado.tienda);
    if (errores.length) {
      avisar(errores.join(' '));
      return;
    }
    // La lectura imprecisa (si la hubo) se conserva como dato de auditoría.
    estado.coordenadas = estado.lecturaImprecisa;
    estado.geocerca = null;
    estado.validacionGeocerca = 'manual';
    estado.justificacionManual = motivo;
    estado.mostrarPlanB = false;
    renderPresencia();
    renderAnaquel();
    renderCierre();
  }

  /* ======================= Pedido (RN-03 / RN-04) ======================= */

  function renderPedido() {
    if (!el.pedido) { return; }
    var filas = productos.map(function (p) {
      var agotado = p.stockDisponible <= 0;
      return '<li class="va-producto' + (agotado ? ' va-producto--agotado' : '') + '">' +
        '<img src="' + esc(p.imagenUrl) + '" alt="" width="56" height="56" loading="lazy" data-imagen-producto>' +
        '<div class="va-producto__info">' +
          '<strong>' + esc(p.nombre) + '</strong>' +
          '<small>' + moneda(p.precioUnitario) + ' · mayoreo ' + moneda(p.precioMayoreo) + ' desde ' + p.minimoMayoreo +
            ' · ' + (agotado ? 'agotado' : 'stock ' + p.stockDisponible) + '</small>' +
          '<span class="va-producto__precio" id="va-precio-' + esc(p.sku) + '">' + textoPartida(p) + '</span>' +
        '</div>' +
        '<input type="number" class="va-input va-cantidad" min="0" max="' + p.stockDisponible + '" step="1" inputmode="numeric"' +
          ' data-sku="' + esc(p.sku) + '" value="' + Calc.cantidadDe(estado.pedido, p.sku) + '"' +
          (agotado ? ' disabled' : '') + ' aria-label="Cantidad de ' + esc(p.nombre) + '">' +
        '</li>';
    }).join('');

    el.pedido.innerHTML =
      '<p class="vista__ayuda">El precio se calcula solo: al llegar al mínimo se aplica el precio de mayoreo. El pedido es opcional.</p>' +
      '<ul class="lista va-productos">' + filas + '</ul>' +
      '<div class="va-resumen" id="va-resumen-pedido">' + htmlResumenPedido() + '</div>';
  }

  function textoPartida(producto) {
    var partida = Calc.partidaDe(estado.pedido, producto.sku);
    if (!partida) { return ''; }
    return partida.cantidad + ' × ' + moneda(partida.precioAplicado) +
      (R.esMayoreo(producto, partida.cantidad) ? ' <em class="va-badge">Mayoreo</em>' : '') +
      ' = <strong>' + moneda(partida.subtotal) + '</strong>';
  }

  function htmlResumenPedido() {
    var credito = R.validarCredito(estado.pedido.totalPedido, estado.tienda);
    var hayPartidas = estado.pedido.items.length > 0;
    var motivo = '';
    if (credito.limite <= 0) { motivo = 'Esta tienda no tiene crédito autorizado.'; }
    else if (!credito.permitido && hayPartidas) { motivo = Calc.mensajeCredito(credito); }

    return '<p class="va-total">Total <strong>' + moneda(estado.pedido.totalPedido) + '</strong>' +
      ' <small>(' + estado.pedido.items.length + ' partidas)</small></p>' +
      '<fieldset class="va-pago"' + (hayPartidas ? '' : ' disabled') + '><legend>Método de pago</legend>' +
        '<label><input type="radio" name="va-pago" value="contado"' + (estado.pedido.metodoPago === 'contado' ? ' checked' : '') + '> Contado</label>' +
        '<label><input type="radio" name="va-pago" value="credito"' + (estado.pedido.metodoPago === 'credito' ? ' checked' : '') +
          (credito.permitido ? '' : ' disabled') + '> Crédito (límite ' + moneda(credito.limite) + ')</label>' +
        (motivo ? '<small class="va-bloqueo">' + esc(motivo) + '</small>' : '') +
      '</fieldset>';
  }

  function cambiarCantidad(input) {
    var sku = input.getAttribute('data-sku');
    var r = Calc.fijarCantidad(estado.pedido, productosPorSku[sku], input.value === '' ? 0 : input.value, estado.tienda);
    if (!r.ok) {
      input.value = Calc.cantidadDe(estado.pedido, sku);
      avisar(r.error);
      return;
    }
    if (r.creditoRevocado) { avisar('RN-04: el total superó el límite de crédito; el pago cambió a contado.'); }
    $('va-precio-' + sku).innerHTML = textoPartida(productosPorSku[sku]);
    $('va-resumen-pedido').innerHTML = htmlResumenPedido();
    renderCierre();
  }

  function cambiarPago(input) {
    var r = Calc.fijarMetodoPago(estado.pedido, input.value, estado.tienda);
    if (!r.ok) { avisar(r.error); }
    $('va-resumen-pedido').innerHTML = htmlResumenPedido();
    renderCierre();
  }

  /* ======================= Anaquel (RN-05) ======================= */

  function textoRequisitoFoto() {
    return R.requiereFoto(estado.observacion.estadoExhibidor)
      ? '<strong class="va-bloqueo">RN-05: la fotografía es obligatoria para este estado.</strong>'
      : 'Fotografía opcional.';
  }

  function renderAnaquel() {
    if (!el.anaquel) { return; }
    var obs = estado.observacion;
    var opciones = R.ESTADOS_EXHIBIDOR.map(function (valor) {
      var e = ETIQUETAS_EXHIBIDOR[valor];
      return '<label class="va-opcion">' +
        '<input type="radio" name="va-exhibidor" value="' + valor + '"' + (obs.estadoExhibidor === valor ? ' checked' : '') + '>' +
        '<span><strong>' + e.titulo + '</strong><small>' + e.detalle + '</small></span></label>';
    }).join('');
    var fueraRango = estado.validacionGeocerca === 'fuera_rango';

    el.anaquel.innerHTML =
      '<fieldset class="va-exhibidor"><legend>Estado del exhibidor</legend>' + opciones + '</fieldset>' +
      '<label class="va-campo">Comentarios' +
        (fueraRango ? ' <strong class="va-bloqueo">(obligatorio: explica por qué estás fuera de rango)</strong>' : '') +
        '<textarea id="va-comentarios" class="va-input" rows="3" maxlength="500">' + esc(obs.comentarios) + '</textarea></label>' +
      '<label class="va-check"><input type="checkbox" id="va-mantenimiento"' + (obs.requiereMantenimiento ? ' checked' : '') +
        '> El exhibidor requiere mantenimiento</label>' +
      '<p id="va-foto-req" class="vista__ayuda">' + textoRequisitoFoto() + '</p>' +
      '<div id="va-foto">' + htmlFoto() + '</div>';
  }

  function htmlFoto() {
    if (estado.camaraActiva) {
      return '<p class="vista__ayuda">Encuadra el exhibidor y captura.</p>';
    }
    if (estado.observacion.evidenciaFotoBase64) {
      return '<img class="va-evidencia" src="' + esc(estado.observacion.evidenciaFotoBase64) + '" alt="Evidencia del exhibidor">' +
        '<div class="va-acciones">' +
          '<button type="button" class="boton boton--secundario" data-accion="tomar-foto">Volver a tomar</button>' +
          '<button type="button" class="boton boton--secundario" data-accion="quitar-foto">Quitar foto</button>' +
        '</div>';
    }
    return '<button type="button" class="boton boton--secundario" data-accion="tomar-foto">📷 Tomar foto del exhibidor</button>';
  }

  /** Controles de la cámara dentro de #contenedor-camara (bajo el <video> del App Shell). */
  function asegurarControlesCamara() {
    if (!el.camara || $('va-camara-controles')) { return; }
    var controles = doc.createElement('div');
    controles.id = 'va-camara-controles';
    controles.className = 'va-acciones';
    controles.innerHTML =
      '<button type="button" class="boton boton--primario" data-accion="capturar">Capturar</button>' +
      '<button type="button" class="boton boton--secundario" data-accion="alternar-camara">Cambiar cámara</button>' +
      '<button type="button" class="boton boton--secundario" data-accion="cancelar-camara">Cancelar</button>';
    el.camara.appendChild(controles);
  }

  function mostrarCamara(visible) {
    estado.camaraActiva = visible;
    if (el.camara) { el.camara.hidden = !visible; }
    var zona = $('va-foto');
    if (zona) { zona.innerHTML = htmlFoto(); }
  }

  /**
   * Lleva a la vista el video y el botón "Capturar". Se espera a que el video
   * tenga su tamaño real (loadedmetadata): antes mide 0 px y el desplazamiento
   * se quedaba corto en pantallas pequeñas.
   */
  function llevarCamaraALaVista() {
    if (!el.camara || typeof el.camara.scrollIntoView !== 'function') { return; }
    function desplazar() { el.camara.scrollIntoView({ behavior: 'smooth', block: 'end' }); }
    if (el.video && el.video.videoHeight === 0) {
      el.video.addEventListener('loadedmetadata', desplazar, { once: true });
    } else {
      desplazar();
    }
  }

  function guardarFoto(base64) {
    estado.observacion.evidenciaFotoBase64 = base64; // JPEG ≤ 800 px, calidad 0.7 (RN-06, camera-helper)
    detenerCamara();
    avisar('Foto adjuntada.');
    renderCierre();
  }

  function tomarFoto() {
    var Cam = global.CameraHelper;
    if (!Cam) { avisar('El módulo de cámara todavía no está disponible.'); return; }

    // Sin getUserMedia (iOS antiguos): la cámara nativa se abre con un input
    // file, que debe lanzarse dentro de este mismo clic del usuario.
    if (typeof Cam.soportaCamara === 'function' && !Cam.soportaCamara()) {
      Cam.capturar().then(guardarFoto).catch(function (err) { avisar('Sin foto: ' + mensajeError(err)); });
      return;
    }

    Cam.mostrarPrePermiso(el.prepermiso)
      .then(function (acepto) {
        if (!acepto) {
          avisar('Sin cámara no se puede adjuntar evidencia.' +
            (R.requiereFoto(estado.observacion.estadoExhibidor) ? ' Para este estado la foto es obligatoria.' : ''));
          return null;
        }
        asegurarControlesCamara();
        mostrarCamara(true);
        return Cam.iniciar(el.video).then(llevarCamaraALaVista);
      })
      .catch(function (err) {
        detenerCamara();
        avisar('No se pudo abrir la cámara: ' + mensajeError(err));
      });
  }

  function capturarFoto() {
    global.CameraHelper.capturar()
      .then(guardarFoto)
      .catch(function (err) { avisar('No se pudo capturar: ' + mensajeError(err)); });
  }

  /** Libera la cámara (track.stop dentro del helper) y oculta el video. */
  function detenerCamara() {
    if (estado && estado.camaraActiva && global.CameraHelper) {
      global.CameraHelper.detener();
    }
    if (estado) { mostrarCamara(false); }
  }

  /* ======================= Cierre ======================= */

  function renderCierre() {
    if (!el.cerrar) { return; }
    var v = validarTodo();
    el.cerrar.disabled = !v.ok || estado.guardando;
    el.cerrar.textContent = estado.guardando ? 'Guardando…' : 'Cerrar visita';
    if (el.errores) {
      el.errores.innerHTML = v.ok || !estado.tienda ? ''
        : '<p><strong>Pendiente para cerrar:</strong></p><ul>' +
          v.errores.map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ul>';
    }
  }

  function cerrarVisita() {
    if (estado.guardando) { return; } // evita doble envío por doble toque
    var v = validarTodo();
    if (!v.ok) { renderCierre(); return; }

    estado.guardando = true;
    renderCierre();
    requiere('SyncManager')
      .then(function (sync) { return sync.enviarVisita(v.documento); })
      .then(function (resultado) {
        avisar(resultado === 'sincronizado'
          ? 'Visita enviada y sincronizada.'
          : 'Sin conexión: la visita quedó guardada y se enviará automáticamente.');
        detenerCamara();
        estado = estadoInicial();
        renderTodo();
        global.location.hash = '#historial';
      })
      .catch(function (err) {
        estado.guardando = false;
        avisar('No se pudo guardar la visita: ' + mensajeError(err));
        renderCierre();
      });
  }

  /* ======================= Pintado general ======================= */

  function renderSinTienda() {
    el.ubicacion.className = 'vacio';
    el.ubicacion.innerHTML = 'Elige una tienda en <a href="#ruta">Ruta</a> para comenzar la visita.';
    el.pedido.innerHTML = '';
    el.anaquel.innerHTML = '';
  }

  function renderTodo() {
    renderRuta();
    if (!el.ubicacion) { return; }
    if (el.titulo) {
      el.titulo.textContent = estado.tienda ? 'Visita · ' + estado.tienda.nombreTienda : 'Visita';
    }
    if (!estado.tienda) {
      renderSinTienda();
    } else {
      renderPresencia();
      renderPedido();
      renderAnaquel();
    }
    renderCierre();
  }

  /* ======================= Eventos ======================= */

  function onClick(e) {
    var boton = e.target.closest('[data-accion]');
    if (!boton || boton.disabled) { return; }
    switch (boton.getAttribute('data-accion')) {
      case 'elegir-tienda': elegirTienda(boton); break;
      case 'geo': registrarUbicacion(); break;
      case 'plan-b':
        if (!tieneLecturaValida()) { estado.mostrarPlanB = true; renderPresencia(); }
        break;
      case 'confirmar-plan-b': confirmarPlanB(); break;
      case 'tomar-foto': tomarFoto(); break;
      case 'capturar': capturarFoto(); break;
      case 'alternar-camara':
        global.CameraHelper.alternar().catch(function (err) { avisar('No se pudo cambiar de cámara: ' + mensajeError(err)); });
        break;
      case 'cancelar-camara': detenerCamara(); break;
      case 'quitar-foto':
        estado.observacion.evidenciaFotoBase64 = null;
        $('va-foto').innerHTML = htmlFoto();
        renderCierre();
        break;
    }
  }

  function onChange(e) {
    var t = e.target;
    if (t.classList.contains('va-cantidad')) { cambiarCantidad(t); }
    else if (t.name === 'va-pago') { cambiarPago(t); }
    else if (t.name === 'va-exhibidor') {
      estado.observacion.estadoExhibidor = t.value;
      $('va-foto-req').innerHTML = textoRequisitoFoto();
      renderCierre();
    }
    else if (t.id === 'va-mantenimiento') { estado.observacion.requiereMantenimiento = t.checked; }
  }

  function onInput(e) {
    var t = e.target;
    if (t.id === 'va-buscar') { filtrarTiendas(t.value); }
    else if (t.id === 'va-comentarios') { estado.observacion.comentarios = t.value; renderCierre(); }
  }

  /** Imagen de producto que no existe (catálogo sin fotos aún): se oculta sin romper la fila. */
  function onErrorImagen(e) {
    if (e.target && e.target.hasAttribute && e.target.hasAttribute('data-imagen-producto')) {
      e.target.style.visibility = 'hidden';
    }
  }

  /* ======================= Catálogo ======================= */

  function leerJson(ruta) {
    return fetch(ruta).then(function (r) {
      if (!r.ok) { throw new Error('HTTP ' + r.status + ' en ' + ruta); }
      return r.json();
    });
  }

  /**
   * Usa Catalogo (Integrante 2) si existe; si no, lee los JSON de ./data/
   * (pasan por el Service Worker con Cache First + TTL, así que funcionan offline).
   */
  function cargarCatalogos() {
    var C = global.Catalogo;
    var promesa = C
      ? C.cargar().catch(function () { return null; }).then(function () { return Promise.all([C.tiendas(), C.productos()]); })
      : Promise.all([leerJson('./data/establecimientos.json'), leerJson('./data/productos.json')]);
    return promesa.then(function (datos) {
      tiendas = datos[0] || [];
      productos = datos[1] || [];
      tiendasPorId = {};
      productosPorSku = {};
      tiendas.forEach(function (t) { tiendasPorId[t.idTienda] = t; });
      productos.forEach(function (p) { productosPorSku[p.sku] = p; });
    });
  }

  /* ======================= Ciclo de vida ======================= */

  function iniciar() {
    var vistaRuta = doc.querySelector('.vista[data-vista="ruta"]');
    var vistaVisita = doc.querySelector('.vista[data-vista="visita"]');
    if (!vistaVisita || vistaVisita.hasAttribute('data-va-iniciada')) { return; }
    vistaVisita.setAttribute('data-va-iniciada', '');

    el = {
      lista: $('lista-tiendas'),
      titulo: $('t-visita'),
      prepermiso: $('contenedor-prepermiso'),
      ubicacion: $('estado-ubicacion'),
      pedido: $('form-pedido'),
      anaquel: $('form-anaquel'),
      camara: $('contenedor-camara'),
      video: $('camara-preview'),
      cerrar: $('btn-cerrar-visita'),
      errores: null
    };
    if (el.cerrar) {
      el.errores = doc.createElement('div');
      el.errores.id = 'va-errores-cierre';
      el.errores.className = 'va-errores';
      el.errores.setAttribute('aria-live', 'polite');
      el.cerrar.parentNode.insertBefore(el.errores, el.cerrar);
      el.cerrar.addEventListener('click', cerrarVisita);
    }

    estado = estadoInicial();

    [vistaRuta, vistaVisita].forEach(function (vista) {
      if (!vista) { return; }
      vista.addEventListener('click', onClick);
      vista.addEventListener('change', onChange);
      vista.addEventListener('input', onInput);
      vista.addEventListener('error', onErrorImagen, true); // 'error' de <img> no burbujea
    });

    // Ética de hardware: la cámara se apaga al salir de la vista o de la app.
    global.addEventListener('vista-cambiada', function (e) {
      if (e.detail && e.detail.vista !== 'visita') { detenerCamara(); }
    });
    doc.addEventListener('visibilitychange', function () {
      if (doc.hidden) { detenerCamara(); }
    });

    cargarCatalogos()
      .catch(function (err) {
        avisar('No se pudo cargar el catálogo: ' + mensajeError(err));
      })
      .then(renderTodo);
  }

  global.VistaVisita = {
    iniciar: iniciar,
    recargarCatalogo: function () { return cargarCatalogos().then(renderTodo); }
  };

  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', iniciar);
  } else {
    iniciar();
  }
})(self);
