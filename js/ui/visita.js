/**
 * visita.js — Flujo de la visita en campo (Integrante 4).
 *
 * Pinta dentro de #vista-visita un asistente de 5 pasos:
 *   1. Tienda     → elegir establecimiento activo
 *   2. Presencia  → GPS con pre-permiso (RN-02) o Plan B manual (RN-01)
 *   3. Pedido     → cantidades; precio automático (RN-03) y crédito (RN-04)
 *   4. Anaquel    → estado del exhibidor y foto obligatoria si aplica (RN-05)
 *   5. Cierre     → Reglas.validarCierre y SyncManager.enviarVisita
 *
 * Depende de (contrato): Reglas, Pedido, Catalogo, GeoHelper, CameraHelper, SyncManager.
 * Ningún sensor se enciende al cargar: sólo cuando el usuario lo pide.
 * Se expone como self.VistaVisita.
 */
(function (global) {
  'use strict';

  var doc = global.document;
  var R = global.Reglas;
  var Pd = global.Pedido;

  var PASOS = [
    { id: 'tienda', titulo: 'Tienda' },
    { id: 'presencia', titulo: 'Presencia' },
    { id: 'pedido', titulo: 'Pedido' },
    { id: 'anaquel', titulo: 'Anaquel' },
    { id: 'cierre', titulo: 'Cierre' }
  ];

  var ETIQUETAS_EXHIBIDOR = {
    optimo: { titulo: 'Óptimo', detalle: 'Surtido completo con productos TuAntojo' },
    parcial: { titulo: 'Parcial', detalle: 'Faltan productos, pero se usa correctamente' },
    vacio: { titulo: 'Vacío', detalle: 'Sin producto (requiere foto)' },
    invadido: { titulo: 'Invadido', detalle: 'Tiene productos de la competencia (requiere foto)' }
  };

  var raiz = null;
  var estado = null;
  var tiendas = [];
  var productos = [];
  var productosPorSku = {};
  var tiendasPorId = {};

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

  function contenedorPrePermiso() {
    return $('modal-prepermiso') || raiz;
  }

  /** Rechaza con un mensaje claro si un módulo de otro integrante aún no está cargado. */
  function requiere(nombre) {
    if (global[nombre]) { return Promise.resolve(global[nombre]); }
    return Promise.reject(new Error('El módulo ' + nombre + ' todavía no está disponible.'));
  }

  function estadoInicial() {
    return {
      paso: 'tienda',
      idVisita: null,
      tienda: null,
      coordenadas: null,
      lecturaImprecisa: null,
      geocerca: null,
      validacionGeocerca: null,
      justificacionManual: null,
      mostrarPlanB: false,
      motivoSugerido: '',
      ubicando: false,
      pedido: Pd.crear(),
      observacion: { estadoExhibidor: '', comentarios: '', evidenciaFotoBase64: null, requiereMantenimiento: false },
      camaraActiva: false,
      guardando: false,
      aviso: null
    };
  }

  /* ======================= Avisos ======================= */

  function htmlAviso(aviso) {
    if (!aviso) { return ''; }
    return '<div class="va-aviso va-aviso--' + esc(aviso.tipo) + '" role="status">' + esc(aviso.texto) + '</div>';
  }

  /** Muestra un aviso sin repintar todo (no pierde el foco ni apaga la cámara). */
  function avisar(texto, tipo) {
    estado.aviso = texto ? { texto: texto, tipo: tipo || 'info' } : null;
    var zona = $('va-aviso');
    if (zona) { zona.innerHTML = htmlAviso(estado.aviso); }
  }

  /* ======================= Visita parcial ======================= */

  function construirVisita() {
    return {
      idVisita: estado.idVisita,
      idTienda: estado.tienda ? estado.tienda.idTienda : null,
      fechaCreacion: new Date().toISOString(),
      coordenadas: estado.coordenadas,
      validacionGeocerca: estado.validacionGeocerca,
      justificacionManual: estado.justificacionManual,
      pedido: Pd.paraVisita(estado.pedido),
      observacion: {
        estadoExhibidor: estado.observacion.estadoExhibidor,
        comentarios: estado.observacion.comentarios.trim(),
        evidenciaFotoBase64: estado.observacion.evidenciaFotoBase64,
        requiereMantenimiento: estado.observacion.requiereMantenimiento
      },
      estatusSync: 'pendiente',
      intentos: 0
    };
  }

  /** Errores que impiden salir del paso actual hacia adelante. */
  function erroresDelPaso(paso) {
    var visita = construirVisita();
    switch (paso) {
      case 'tienda':
        return estado.tienda ? [] : ['Selecciona una tienda.'];
      case 'presencia':
        return R.validarPresencia(visita, estado.tienda);
      case 'pedido':
        return R.validarPedido(visita.pedido, estado.tienda, productosPorSku);
      case 'anaquel':
        return R.validarEvidencia(visita.observacion).concat(R.validarMotivoFueraRango(visita));
      default:
        return [];
    }
  }

  function indicePaso(id) {
    for (var i = 0; i < PASOS.length; i++) { if (PASOS[i].id === id) { return i; } }
    return 0;
  }

  /* ======================= Pintado general ======================= */

  function render() {
    if (!raiz) { return; }
    if (estado.camaraActiva) { detenerCamara(); }

    var actual = indicePaso(estado.paso);
    var progreso = PASOS.map(function (p, i) {
      var clase = i < actual ? 'hecho' : (i === actual ? 'actual' : '');
      var contenido = i < actual
        ? '<button type="button" data-accion="ir" data-paso="' + p.id + '">' + (i + 1) + '. ' + p.titulo + '</button>'
        : '<span>' + (i + 1) + '. ' + p.titulo + '</span>';
      return '<li class="' + clase + '"' + (i === actual ? ' aria-current="step"' : '') + '>' + contenido + '</li>';
    }).join('');

    var cuerpo = {
      tienda: pasoTienda,
      presencia: pasoPresencia,
      pedido: pasoPedido,
      anaquel: pasoAnaquel,
      cierre: pasoCierre
    }[estado.paso]();

    var encabezado = estado.tienda
      ? '<p class="va-tienda-actual">' + esc(estado.tienda.idTienda) + ' · ' + esc(estado.tienda.nombreTienda) + '</p>'
      : '';

    raiz.innerHTML =
      '<div class="va">' +
        '<ol class="va-progreso">' + progreso + '</ol>' +
        encabezado +
        '<div id="va-aviso">' + htmlAviso(estado.aviso) + '</div>' +
        cuerpo +
      '</div>';
  }

  function navegacion(anterior, siguiente, textoSiguiente) {
    var html = '<div class="va-nav">';
    html += anterior
      ? '<button type="button" class="va-btn va-btn--sec" data-accion="ir" data-paso="' + anterior + '">← Atrás</button>'
      : '<span></span>';
    if (siguiente) {
      html += '<button type="button" class="va-btn" data-accion="siguiente" data-paso="' + siguiente + '">' +
        esc(textoSiguiente || 'Siguiente →') + '</button>';
    }
    html += '</div>';
    if (estado.tienda) {
      html += '<button type="button" class="va-btn va-btn--link" data-accion="cancelar" data-confirmar="¿Descartar la visita? Toca otra vez">' +
        'Cancelar visita</button>';
    }
    return html;
  }

  /* ======================= Paso 1: Tienda ======================= */

  function pasoTienda() {
    var lista = tiendas.map(function (t) {
      var texto = (t.idTienda + ' ' + t.nombreTienda + ' ' + t.propietario + ' ' + t.direccion).toLowerCase();
      var credito = t.limiteCredito > 0 ? 'Crédito ' + moneda(t.limiteCredito) : 'Sin crédito';
      return '<li data-busqueda="' + esc(texto) + '">' +
        '<button type="button" class="va-tarjeta' + (estado.tienda && estado.tienda.idTienda === t.idTienda ? ' va-tarjeta--sel' : '') + '"' +
          ' data-accion="elegir-tienda" data-id="' + esc(t.idTienda) + '"' + (t.activo ? '' : ' disabled') + '>' +
          '<strong>' + esc(t.idTienda) + ' · ' + esc(t.nombreTienda) + '</strong>' +
          '<span>' + esc(t.propietario) + ' — ' + esc(t.direccion) + '</span>' +
          '<small>' + (t.activo ? esc(credito) : 'Tienda inactiva') + '</small>' +
        '</button></li>';
    }).join('');

    return '<section class="va-paso">' +
      '<h2>¿Qué tienda visitas?</h2>' +
      '<input type="search" id="va-buscar" class="va-input" placeholder="Buscar por código, nombre o dirección" autocomplete="off">' +
      (tiendas.length ? '<ul class="va-lista" id="va-lista-tiendas">' + lista + '</ul>'
        : '<p class="va-vacio">No hay tiendas en el catálogo local. Conéctate una vez para descargarlo.</p>') +
      navegacion(null, null) +
      '</section>';
  }

  function filtrarTiendas(texto) {
    var q = texto.trim().toLowerCase();
    var items = raiz.querySelectorAll('#va-lista-tiendas li');
    Array.prototype.forEach.call(items, function (li) {
      li.hidden = q !== '' && li.getAttribute('data-busqueda').indexOf(q) === -1;
    });
  }

  function elegirTienda(id) {
    var tienda = tiendasPorId[id];
    if (!tienda || !tienda.activo) { return; }
    if (estado.tienda && estado.tienda.idTienda === id) {
      estado.paso = 'presencia';
    } else {
      estado = estadoInicial();
      estado.tienda = tienda;
      estado.idVisita = R.generarIdVisita(); // fijo para toda la visita: reintentos idempotentes
      estado.paso = 'presencia';
    }
    render();
  }

  /* ======================= Paso 2: Presencia ======================= */

  function pasoPresencia() {
    var html = '<section class="va-paso"><h2>Evidencia de presencia</h2>';

    if (estado.validacionGeocerca === 'en_sitio') {
      html += '<div class="va-resultado va-resultado--ok">✔ En sitio: estás a ' + estado.geocerca.distanciaMetros +
        ' m de la tienda (precisión ' + Math.round(estado.coordenadas.precisionMetros) + ' m).</div>';
    } else if (estado.validacionGeocerca === 'fuera_rango') {
      html += '<div class="va-resultado va-resultado--alerta">⚠ Fuera de rango: estás a ' + estado.geocerca.distanciaMetros +
        ' m (máximo ' + R.RADIO_GEOCERCA_M + ' m). Deberás escribir el motivo en los comentarios del anaquel.</div>';
    } else if (estado.validacionGeocerca === 'manual') {
      html += '<div class="va-resultado va-resultado--alerta">✎ Registro manual: ' + esc(etiquetaMotivo(estado.justificacionManual)) + '.</div>';
    } else {
      html += '<p>Para validar la visita necesitamos confirmar que estás en <strong>' + esc(estado.tienda.nombreTienda) +
        '</strong>. Tu ubicación sólo se toma en este momento y no se rastrea.</p>';
    }

    html += '<div class="va-acciones">' +
      '<button type="button" class="va-btn" data-accion="geo"' + (estado.ubicando ? ' disabled' : '') + '>' +
        (estado.ubicando ? 'Obteniendo ubicación…' : (estado.coordenadas ? 'Volver a ubicar' : 'Registrar mi ubicación')) +
      '</button>';
    if (!estado.mostrarPlanB && !tieneLecturaValida()) {
      html += '<button type="button" class="va-btn va-btn--sec" data-accion="plan-b">No puedo usar el GPS</button>';
    }
    html += '</div>';

    if (estado.mostrarPlanB) { html += formularioPlanB(); }

    var siguiente = erroresDelPaso('presencia').length === 0 ? 'pedido' : null;
    html += navegacion('tienda', siguiente);
    return html + '</section>';
  }

  /** Hay una lectura GPS precisa (en_sitio o fuera_rango): el Plan B ya no puede sustituirla. */
  function tieneLecturaValida() {
    return estado.validacionGeocerca === 'en_sitio' || estado.validacionGeocerca === 'fuera_rango';
  }

  function etiquetaMotivo(valor) {
    for (var i = 0; i < R.MOTIVOS_PLAN_B.length; i++) {
      if (R.MOTIVOS_PLAN_B[i].valor === valor) { return R.MOTIVOS_PLAN_B[i].etiqueta; }
    }
    return valor || '';
  }

  function formularioPlanB() {
    var opciones = '<option value="">Selecciona la justificación…</option>' + R.MOTIVOS_PLAN_B.map(function (m) {
      return '<option value="' + m.valor + '"' + (m.valor === estado.motivoSugerido ? ' selected' : '') + '>' + esc(m.etiqueta) + '</option>';
    }).join('');
    return '<fieldset class="va-planb">' +
      '<legend>Plan B: registro manual</legend>' +
      '<label>Justificación<select id="va-motivo" class="va-input">' + opciones + '</select></label>' +
      '<label>Código de la tienda (está en el exhibidor)<input id="va-codigo" class="va-input" autocomplete="off" placeholder="Ej. T001"></label>' +
      '<button type="button" class="va-btn" data-accion="confirmar-plan-b">Confirmar registro manual</button>' +
      '</fieldset>';
  }

  /** Traduce el rechazo de GeoHelper (contrato: DENEGADO | TIMEOUT | NO_DISPONIBLE) a un motivo del Plan B. */
  function motivoDesdeError(err) {
    var codigo = err ? String(err.code || err.message || '') : '';
    if (codigo.indexOf('DENEGADO') !== -1) { return 'permiso_denegado'; }
    if (codigo.indexOf('TIMEOUT') !== -1) { return 'gps_sin_senal'; }
    if (codigo.indexOf('NO_DISPONIBLE') !== -1) { return 'dispositivo_sin_gps'; }
    return 'gps_sin_senal';
  }

  function registrarUbicacion() {
    var Geo;
    requiere('GeoHelper')
      .then(function (geo) {
        Geo = geo;
        return Geo.mostrarPrePermiso(contenedorPrePermiso());
      })
      .then(function (acepto) {
        if (!acepto) {
          estado.mostrarPlanB = true;
          estado.motivoSugerido = 'permiso_denegado';
          estado.aviso = { texto: 'Sin ubicación: usa el Plan B manual para continuar.', tipo: 'info' };
          return null;
        }
        estado.ubicando = true;
        estado.aviso = null;
        render();
        return Geo.obtenerUbicacion().then(aplicarUbicacion);
      })
      .catch(function (err) {
        estado.mostrarPlanB = true;
        estado.motivoSugerido = motivoDesdeError(err);
        estado.aviso = { texto: 'No se pudo obtener la ubicación (' + (err && err.message ? err.message : 'error') + '). Usa el Plan B.', tipo: 'error' };
      })
      .then(function () {
        estado.ubicando = false;
        render();
      });
  }

  function aplicarUbicacion(coords) {
    var resultado = R.evaluarGeocerca(coords, estado.tienda);
    if (resultado.estado === 'precision_insuficiente') {
      estado.lecturaImprecisa = coords;
      estado.mostrarPlanB = true;
      estado.motivoSugerido = 'precision_insuficiente';
      estado.aviso = {
        texto: 'Precisión de ' + Math.round(coords.precisionMetros) + ' m (se requieren ≤ ' + R.PRECISION_MAXIMA_M +
          ' m). Sal a un lugar despejado y reintenta, o usa el Plan B.',
        tipo: 'info'
      };
      return;
    }
    estado.coordenadas = coords;
    estado.lecturaImprecisa = null;
    estado.geocerca = resultado;
    estado.validacionGeocerca = resultado.estado;
    estado.justificacionManual = null;
    estado.mostrarPlanB = false;
    estado.aviso = null;
  }

  function confirmarPlanB() {
    if (tieneLecturaValida()) {
      avisar('Ya hay una lectura GPS válida; el Plan B sólo aplica cuando no se puede ubicar.', 'error');
      return;
    }
    var motivo = $('va-motivo').value;
    var codigo = $('va-codigo').value;
    var errores = R.validarPlanB(motivo, codigo, estado.tienda);
    if (errores.length) {
      avisar(errores.join(' '), 'error');
      return;
    }
    // Se conserva la lectura imprecisa (si la hubo) como dato de auditoría.
    estado.coordenadas = estado.lecturaImprecisa;
    estado.geocerca = null;
    estado.validacionGeocerca = 'manual';
    estado.justificacionManual = motivo;
    estado.mostrarPlanB = false;
    estado.aviso = null;
    render();
  }

  /* ======================= Paso 3: Pedido ======================= */

  function pasoPedido() {
    var filas = productos.map(function (p) {
      var cantidad = Pd.cantidadDe(estado.pedido, p.sku);
      return '<li class="va-producto" data-sku="' + esc(p.sku) + '">' +
        '<img src="' + esc(p.imagenUrl) + '" alt="" width="64" height="64" loading="lazy">' +
        '<div class="va-producto-info">' +
          '<strong>' + esc(p.nombre) + '</strong>' +
          '<small>Unitario ' + moneda(p.precioUnitario) + ' · Mayoreo ' + moneda(p.precioMayoreo) +
            ' desde ' + p.minimoMayoreo + ' pzas · Stock ' + p.stockDisponible + '</small>' +
          '<span class="va-producto-precio" id="va-precio-' + esc(p.sku) + '">' + textoPartida(p, cantidad) + '</span>' +
        '</div>' +
        '<input type="number" class="va-input va-cantidad" min="0" max="' + p.stockDisponible + '" step="1" inputmode="numeric"' +
          ' data-sku="' + esc(p.sku) + '" value="' + cantidad + '" aria-label="Cantidad de ' + esc(p.nombre) + '">' +
        '</li>';
    }).join('');

    return '<section class="va-paso">' +
      '<h2>Levantamiento de pedido</h2>' +
      '<p class="va-nota">El precio se calcula solo: al llegar al mínimo de mayoreo se aplica el precio de mayoreo.</p>' +
      '<ul class="va-lista va-productos">' + filas + '</ul>' +
      '<div class="va-resumen" id="va-resumen-pedido">' + htmlResumenPedido() + '</div>' +
      navegacion('presencia', 'anaquel', estado.pedido.items.length ? 'Siguiente →' : 'Sin pedido, continuar →') +
      '</section>';
  }

  function textoPartida(producto, cantidad) {
    if (!cantidad) { return ''; }
    var partida = Pd.partidaDe(estado.pedido, producto.sku);
    var mayoreo = R.esMayoreo(producto, cantidad);
    return cantidad + ' × ' + moneda(partida.precioAplicado) + (mayoreo ? ' <em class="va-badge">Mayoreo</em>' : '') +
      ' = <strong>' + moneda(partida.subtotal) + '</strong>';
  }

  function htmlResumenPedido() {
    var credito = R.validarCredito(estado.pedido.totalPedido, estado.tienda);
    var hayPartidas = estado.pedido.items.length > 0;
    var bloqueado = !credito.permitido;
    var motivo = bloqueado && hayPartidas ? '<small class="va-bloqueo">' + esc(Pd.mensajeCredito(credito)) + '</small>' : '';
    if (bloqueado && credito.limite <= 0) { motivo = '<small class="va-bloqueo">Esta tienda no tiene crédito autorizado.</small>'; }

    return '<p class="va-total">Total: <strong>' + moneda(estado.pedido.totalPedido) + '</strong>' +
      ' <small>(' + estado.pedido.items.length + ' partidas)</small></p>' +
      '<fieldset class="va-pago"' + (hayPartidas ? '' : ' disabled') + '><legend>Método de pago</legend>' +
        '<label><input type="radio" name="va-pago" value="contado"' + (estado.pedido.metodoPago === 'contado' ? ' checked' : '') + '> Contado</label>' +
        '<label><input type="radio" name="va-pago" value="credito"' + (estado.pedido.metodoPago === 'credito' ? ' checked' : '') +
          (bloqueado ? ' disabled' : '') + '> Crédito (límite ' + moneda(credito.limite) + ')</label>' +
        motivo +
      '</fieldset>';
  }

  function actualizarPedidoEnPantalla(sku) {
    var producto = productosPorSku[sku];
    var precio = $('va-precio-' + sku);
    if (precio) { precio.innerHTML = textoPartida(producto, Pd.cantidadDe(estado.pedido, sku)); }
    var resumen = $('va-resumen-pedido');
    if (resumen) { resumen.innerHTML = htmlResumenPedido(); }
    var siguiente = raiz.querySelector('[data-accion="siguiente"][data-paso="anaquel"]');
    if (siguiente) { siguiente.textContent = estado.pedido.items.length ? 'Siguiente →' : 'Sin pedido, continuar →'; }
  }

  function cambiarCantidad(input) {
    var sku = input.getAttribute('data-sku');
    var producto = productosPorSku[sku];
    var valor = input.value === '' ? 0 : input.value;
    var r = Pd.fijarCantidad(estado.pedido, producto, valor, estado.tienda);
    if (!r.ok) {
      input.value = Pd.cantidadDe(estado.pedido, sku);
      avisar(r.error, 'error');
      return;
    }
    avisar(r.creditoRevocado ? 'RN-04: el total superó el límite de crédito; el pago cambió a contado.' : null, 'info');
    actualizarPedidoEnPantalla(sku);
  }

  function cambiarPago(input) {
    var r = Pd.fijarMetodoPago(estado.pedido, input.value, estado.tienda);
    if (!r.ok) { avisar(r.error, 'error'); } else { avisar(null); }
    $('va-resumen-pedido').innerHTML = htmlResumenPedido();
  }

  /* ======================= Paso 4: Anaquel ======================= */

  function pasoAnaquel() {
    var obs = estado.observacion;
    var opciones = R.ESTADOS_EXHIBIDOR.map(function (valor) {
      var e = ETIQUETAS_EXHIBIDOR[valor];
      return '<label class="va-opcion va-opcion--' + valor + '">' +
        '<input type="radio" name="va-exhibidor" value="' + valor + '"' + (obs.estadoExhibidor === valor ? ' checked' : '') + '>' +
        '<span><strong>' + e.titulo + '</strong><small>' + e.detalle + '</small></span></label>';
    }).join('');

    var fueraRango = estado.validacionGeocerca === 'fuera_rango';
    return '<section class="va-paso">' +
      '<h2>Auditoría del exhibidor</h2>' +
      '<fieldset class="va-exhibidor"><legend>Estado del exhibidor</legend>' + opciones + '</fieldset>' +
      '<label>Comentarios' + (fueraRango ? ' <strong class="va-bloqueo">(obligatorio: explica por qué estás fuera de rango)</strong>' : '') +
        '<textarea id="va-comentarios" class="va-input" rows="3" maxlength="500">' + esc(obs.comentarios) + '</textarea></label>' +
      '<label class="va-check"><input type="checkbox" id="va-mantenimiento"' + (obs.requiereMantenimiento ? ' checked' : '') +
        '> El exhibidor requiere mantenimiento</label>' +
      '<div class="va-foto">' +
        '<p id="va-foto-req" class="va-nota">' + textoRequisitoFoto() + '</p>' +
        '<div id="va-foto">' + htmlFoto() + '</div>' +
      '</div>' +
      navegacion('pedido', 'cierre') +
      '</section>';
  }

  function textoRequisitoFoto() {
    return R.requiereFoto(estado.observacion.estadoExhibidor)
      ? '<strong class="va-bloqueo">RN-05: la fotografía es obligatoria para este estado.</strong>'
      : 'Fotografía opcional.';
  }

  function htmlFoto() {
    if (estado.camaraActiva) {
      return '<video id="va-video" autoplay playsinline muted></video>' +
        '<div class="va-acciones">' +
          '<button type="button" class="va-btn" data-accion="capturar">Capturar</button>' +
          '<button type="button" class="va-btn va-btn--sec" data-accion="alternar-camara">Cambiar cámara</button>' +
          '<button type="button" class="va-btn va-btn--sec" data-accion="cancelar-camara">Cancelar</button>' +
        '</div>';
    }
    if (estado.observacion.evidenciaFotoBase64) {
      return '<img class="va-evidencia" src="' + esc(estado.observacion.evidenciaFotoBase64) + '" alt="Evidencia del exhibidor">' +
        '<div class="va-acciones">' +
          '<button type="button" class="va-btn va-btn--sec" data-accion="tomar-foto">Volver a tomar</button>' +
          '<button type="button" class="va-btn va-btn--sec" data-accion="quitar-foto">Quitar foto</button>' +
        '</div>';
    }
    return '<button type="button" class="va-btn" data-accion="tomar-foto">📷 Tomar foto del exhibidor</button>';
  }

  function repintarFoto() {
    var zona = $('va-foto');
    if (zona) { zona.innerHTML = htmlFoto(); }
  }

  function tomarFoto() {
    var Cam;
    requiere('CameraHelper')
      .then(function (cam) {
        Cam = cam;
        return Cam.mostrarPrePermiso(contenedorPrePermiso());
      })
      .then(function (acepto) {
        if (!acepto) {
          avisar('Sin cámara no se puede adjuntar evidencia.' +
            (R.requiereFoto(estado.observacion.estadoExhibidor) ? ' Para este estado la foto es obligatoria.' : ''), 'info');
          return null;
        }
        estado.camaraActiva = true;
        repintarFoto();
        return Cam.iniciar($('va-video'));
      })
      .catch(function (err) {
        detenerCamara();
        repintarFoto();
        avisar('No se pudo abrir la cámara: ' + (err && err.message ? err.message : 'error') + '.', 'error');
      });
  }

  function capturarFoto() {
    global.CameraHelper.capturar()
      .then(function (base64) {
        estado.observacion.evidenciaFotoBase64 = base64; // ya viene en JPEG ≤ 800 px, calidad 0.7 (RN-06)
        detenerCamara();
        repintarFoto();
        avisar('Foto adjuntada.', 'ok');
      })
      .catch(function (err) {
        avisar('No se pudo capturar la foto: ' + (err && err.message ? err.message : 'error') + '.', 'error');
      });
  }

  /** Libera la cámara (track.stop dentro del helper). */
  function detenerCamara() {
    if (estado && estado.camaraActiva && global.CameraHelper) {
      global.CameraHelper.detener();
    }
    if (estado) { estado.camaraActiva = false; }
  }

  /* ======================= Paso 5: Cierre ======================= */

  function pasoCierre() {
    var visita = construirVisita();
    var validacion = R.validarCierre(visita, estado.tienda, productosPorSku);

    var presencia = {
      en_sitio: 'En sitio (' + (estado.geocerca ? estado.geocerca.distanciaMetros : '?') + ' m)',
      fuera_rango: 'Fuera de rango (' + (estado.geocerca ? estado.geocerca.distanciaMetros : '?') + ' m)',
      manual: 'Manual: ' + etiquetaMotivo(estado.justificacionManual)
    }[visita.validacionGeocerca] || 'Sin registro';

    var pedidoHtml = visita.pedido
      ? '<ul class="va-detalle">' + visita.pedido.items.map(function (i) {
          var p = productosPorSku[i.sku];
          return '<li>' + i.cantidad + ' × ' + esc(p ? p.nombre : i.sku) + ' @ ' + moneda(i.precioAplicado) +
            '<span>' + moneda(i.subtotal) + '</span></li>';
        }).join('') + '</ul>' +
        '<p class="va-total">Total ' + moneda(visita.pedido.totalPedido) + ' · ' +
          (visita.pedido.metodoPago === 'credito' ? 'Crédito' : 'Contado') + '</p>'
      : '<p>Sin pedido en esta visita.</p>';

    var obs = visita.observacion;
    var exhibidor = obs.estadoExhibidor ? ETIQUETAS_EXHIBIDOR[obs.estadoExhibidor].titulo : 'Sin capturar';

    var errores = validacion.ok ? ''
      : '<div class="va-aviso va-aviso--error"><strong>No se puede cerrar todavía:</strong><ul>' +
          validacion.errores.map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ul></div>';

    return '<section class="va-paso">' +
      '<h2>Resumen y cierre</h2>' +
      '<dl class="va-datos">' +
        '<dt>Tienda</dt><dd>' + esc(estado.tienda.idTienda + ' · ' + estado.tienda.nombreTienda) + '</dd>' +
        '<dt>Presencia</dt><dd>' + esc(presencia) + '</dd>' +
        '<dt>Exhibidor</dt><dd>' + esc(exhibidor) + (obs.requiereMantenimiento ? ' · requiere mantenimiento' : '') +
          (obs.evidenciaFotoBase64 ? ' · con foto' : '') + '</dd>' +
        (obs.comentarios ? '<dt>Comentarios</dt><dd>' + esc(obs.comentarios) + '</dd>' : '') +
      '</dl>' +
      '<h3>Pedido</h3>' + pedidoHtml +
      errores +
      '<div class="va-nav">' +
        '<button type="button" class="va-btn va-btn--sec" data-accion="ir" data-paso="anaquel">← Atrás</button>' +
        '<button type="button" class="va-btn" data-accion="cerrar-visita"' + (validacion.ok && !estado.guardando ? '' : ' disabled') + '>' +
          (estado.guardando ? 'Guardando…' : 'Cerrar visita') + '</button>' +
      '</div>' +
      '</section>';
  }

  function cerrarVisita() {
    if (estado.guardando) { return; } // evita doble envío por doble toque
    var visita = construirVisita();
    var validacion = R.validarCierre(visita, estado.tienda, productosPorSku);
    if (!validacion.ok) { render(); return; }

    estado.guardando = true;
    render();
    requiere('SyncManager')
      .then(function (sync) { return sync.enviarVisita(visita); })
      .then(function (resultado) {
        estado = estadoInicial();
        estado.aviso = resultado === 'sincronizado'
          ? { texto: 'Visita ' + visita.idVisita + ' enviada y sincronizada.', tipo: 'ok' }
          : { texto: 'Sin conexión: la visita quedó guardada y se enviará automáticamente.', tipo: 'info' };
        global.dispatchEvent(new CustomEvent('visitas-actualizadas', { detail: { idVisita: visita.idVisita } }));
        render();
      })
      .catch(function (err) {
        estado.guardando = false;
        estado.aviso = { texto: 'No se pudo guardar la visita: ' + (err && err.message ? err.message : 'error') + '.', tipo: 'error' };
        render();
      });
  }

  /* ======================= Eventos ======================= */

  function ir(paso) {
    estado.aviso = null;
    estado.paso = paso;
    render();
  }

  function siguiente(paso) {
    var errores = erroresDelPaso(estado.paso);
    if (errores.length) {
      avisar(errores.join(' '), 'error');
      return;
    }
    ir(paso);
  }

  function onClick(e) {
    var boton = e.target.closest('[data-accion]');
    if (!boton || !raiz.contains(boton) || boton.disabled) { return; }

    // Confirmación en dos toques, sin diálogos nativos.
    var confirmar = boton.getAttribute('data-confirmar');
    if (confirmar && !boton.hasAttribute('data-armado')) {
      boton.setAttribute('data-armado', '');
      boton.textContent = confirmar;
      return;
    }

    switch (boton.getAttribute('data-accion')) {
      case 'elegir-tienda': elegirTienda(boton.getAttribute('data-id')); break;
      case 'ir': ir(boton.getAttribute('data-paso')); break;
      case 'siguiente': siguiente(boton.getAttribute('data-paso')); break;
      case 'cancelar': reiniciar(); break;
      case 'geo': registrarUbicacion(); break;
      case 'plan-b': if (!tieneLecturaValida()) { estado.mostrarPlanB = true; render(); } break;
      case 'confirmar-plan-b': confirmarPlanB(); break;
      case 'tomar-foto': tomarFoto(); break;
      case 'capturar': capturarFoto(); break;
      case 'alternar-camara':
        global.CameraHelper.alternar().catch(function (err) { avisar('No se pudo cambiar de cámara: ' + err.message, 'error'); });
        break;
      case 'cancelar-camara': detenerCamara(); repintarFoto(); break;
      case 'quitar-foto': estado.observacion.evidenciaFotoBase64 = null; repintarFoto(); break;
      case 'cerrar-visita': cerrarVisita(); break;
    }
  }

  function onChange(e) {
    var t = e.target;
    if (t.classList.contains('va-cantidad')) { cambiarCantidad(t); }
    else if (t.name === 'va-pago') { cambiarPago(t); }
    else if (t.name === 'va-exhibidor') {
      estado.observacion.estadoExhibidor = t.value;
      $('va-foto-req').innerHTML = textoRequisitoFoto();
    }
    else if (t.id === 'va-mantenimiento') { estado.observacion.requiereMantenimiento = t.checked; }
  }

  function onInput(e) {
    var t = e.target;
    if (t.id === 'va-buscar') { filtrarTiendas(t.value); }
    else if (t.id === 'va-comentarios') { estado.observacion.comentarios = t.value; }
  }

  /* ======================= Ciclo de vida ======================= */

  function cargarCatalogos() {
    return requiere('Catalogo').then(function (Catalogo) {
      // cargar() descarga y guarda en IndexedDB; sin red usa lo guardado.
      return Catalogo.cargar()
        .catch(function () { return null; })
        .then(function () { return Promise.all([Catalogo.tiendas(), Catalogo.productos()]); });
    }).then(function (datos) {
      tiendas = datos[0] || [];
      productos = datos[1] || [];
      tiendasPorId = {};
      productosPorSku = {};
      tiendas.forEach(function (t) { tiendasPorId[t.idTienda] = t; });
      productos.forEach(function (p) { productosPorSku[p.sku] = p; });
    });
  }

  function reiniciar() {
    detenerCamara();
    estado = estadoInicial();
    render();
  }

  function iniciar() {
    raiz = $('vista-visita');
    if (!raiz || raiz.hasAttribute('data-va-iniciada')) { return; }
    raiz.setAttribute('data-va-iniciada', '');
    estado = estadoInicial();

    raiz.addEventListener('click', onClick);
    raiz.addEventListener('change', onChange);
    raiz.addEventListener('input', onInput);

    // Ética de hardware: si la app pasa a segundo plano, se apaga la cámara.
    doc.addEventListener('visibilitychange', function () {
      if (doc.hidden && estado.camaraActiva) {
        detenerCamara();
        repintarFoto();
      }
    });

    raiz.innerHTML = '<p class="va-vacio">Cargando catálogo…</p>';
    cargarCatalogos()
      .catch(function (err) {
        estado.aviso = { texto: 'No se pudo cargar el catálogo: ' + err.message, tipo: 'error' };
      })
      .then(render);
  }

  global.VistaVisita = {
    iniciar: iniciar,
    reiniciar: reiniciar,
    recargarCatalogo: function () { return cargarCatalogos().then(render); }
  };

  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', iniciar);
  } else {
    iniciar();
  }
})(self);
