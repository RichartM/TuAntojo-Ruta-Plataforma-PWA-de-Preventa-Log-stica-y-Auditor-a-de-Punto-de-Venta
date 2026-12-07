/**
 * panel.js — Bitácora de visitas y panel de supervisión (Integrante 4).
 *
 * Se monta sobre el App Shell de develop (index.html):
 *   Vista "historial" (preventista) → #lista-historial + #btn-purgar
 *     Bitácora de todas las visitas del Outbox con su estatus. Las
 *     sincronizadas son inmutables (RN-07): sin acciones individuales,
 *     sólo la acción global "Purgar historial sincronizado".
 *   Vista "panel" (supervisor) → #panel-indicadores
 *     Indicadores operativos del día seleccionado y su bitácora.
 *
 * Lee documentos VisitaOutbox (registroVisita / pedido / observacionAnaquel).
 * Se refresca con 'visitas-actualizadas', 'vista-cambiada' y los mensajes
 * del Service Worker (SYNC_COMPLETADO, VISITA_SINCRONIZADA).
 * Depende de (contrato): DB, App; opcionales: Catalogo, Reglas, SyncManager.
 * Se expone como self.Panel.
 */
(function (global) {
  'use strict';

  var doc = global.document;

  var ESTATUS = {
    pendiente: { texto: 'Pendiente', clase: 'alerta' },
    sincronizado: { texto: 'Sincronizado', clase: 'ok' },
    error: { texto: 'Error', clase: 'error' }
  };
  var GEOCERCA = {
    en_sitio: { texto: 'En sitio', clase: 'ok' },
    fuera_rango: { texto: 'Fuera de rango', clase: 'alerta' },
    manual: { texto: 'Manual', clase: 'alerta' }
  };
  var EXHIBIDOR = {
    optimo: { texto: 'Óptimo', clase: 'ok' },
    parcial: { texto: 'Parcial', clase: 'alerta' },
    vacio: { texto: 'Vacío', clase: 'error' },
    invadido: { texto: 'Invadido', clase: 'error' }
  };

  var el = {};
  var estado = {
    fecha: hoy(),
    filtro: 'todos',
    visitas: [],
    tiendasPorId: {},
    productosPorSku: {},
    cargando: false,
    recargaPendiente: false
  };

  /* ======================= Utilidades ======================= */

  function esc(valor) {
    return String(valor === null || valor === undefined ? '' : valor)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function moneda(n) {
    return '$' + Number(n || 0).toFixed(2);
  }

  function dos(n) {
    return (n < 10 ? '0' : '') + n;
  }

  /** Fecha local YYYY-MM-DD (no UTC: una visita a las 7 pm sigue siendo "hoy"). */
  function fechaLocal(fecha) {
    var d = fecha instanceof Date ? fecha : new Date(fecha);
    return d.getFullYear() + '-' + dos(d.getMonth() + 1) + '-' + dos(d.getDate());
  }

  function hoy() {
    return fechaLocal(new Date());
  }

  function hora(iso) {
    var d = new Date(iso);
    return dos(d.getHours()) + ':' + dos(d.getMinutes());
  }

  function insignia(mapa, valor) {
    var info = mapa[valor];
    if (!info) { return ''; }
    return '<span class="pn-insignia pn-insignia--' + info.clase + '">' + esc(info.texto) + '</span>';
  }

  function avisar(texto) {
    if (global.App && typeof global.App.avisar === 'function') { global.App.avisar(texto); }
  }

  function requiere(nombre) {
    if (global[nombre]) { return Promise.resolve(global[nombre]); }
    return Promise.reject(new Error('El módulo ' + nombre + ' todavía no está disponible.'));
  }

  function etiquetaMotivo(valor) {
    var motivos = global.Reglas ? global.Reglas.MOTIVOS_PLAN_B : [];
    for (var i = 0; i < motivos.length; i++) {
      if (motivos[i].valor === valor) { return motivos[i].etiqueta; }
    }
    return valor;
  }

  /* ---------- Lectura del documento VisitaOutbox ---------- */

  function registro(v) {
    return v.registroVisita || v;
  }

  function observacionDe(v) {
    return v.observacionAnaquel || v.observacion || null;
  }

  function tienePedido(v) {
    return !!(v.pedido && v.pedido.items && v.pedido.items.length);
  }

  /* ======================= Indicadores ======================= */

  /**
   * Indicadores de un conjunto de visitas. Función pura (se puede probar sin DOM).
   */
  function calcularIndicadores(visitas) {
    var ind = {
      visitas: visitas.length,
      enSitio: 0, fueraRango: 0, manual: 0,
      pedidos: 0, ventaTotal: 0, ventaContado: 0, ventaCredito: 0, piezas: 0, ticketPromedio: 0,
      exhibidor: { optimo: 0, parcial: 0, vacio: 0, invadido: 0 },
      conFoto: 0, mantenimiento: 0,
      pendientes: 0, sincronizadas: 0, errores: 0
    };
    visitas.forEach(function (v) {
      var geo = registro(v).validacionGeocerca;
      if (geo === 'en_sitio') { ind.enSitio++; }
      else if (geo === 'fuera_rango') { ind.fueraRango++; }
      else if (geo === 'manual') { ind.manual++; }

      if (tienePedido(v)) {
        ind.pedidos++;
        ind.ventaTotal += v.pedido.totalPedido;
        if (v.pedido.metodoPago === 'credito') { ind.ventaCredito += v.pedido.totalPedido; }
        else { ind.ventaContado += v.pedido.totalPedido; }
        v.pedido.items.forEach(function (i) { ind.piezas += i.cantidad; });
      }

      var obs = observacionDe(v);
      if (obs) {
        if (ind.exhibidor.hasOwnProperty(obs.estadoExhibidor)) { ind.exhibidor[obs.estadoExhibidor]++; }
        if (obs.evidenciaFotoBase64) { ind.conFoto++; }
        if (obs.requiereMantenimiento) { ind.mantenimiento++; }
      }

      if (v.estatusSync === 'sincronizado') { ind.sincronizadas++; }
      else if (v.estatusSync === 'error') { ind.errores++; }
      else { ind.pendientes++; }
    });
    ['ventaTotal', 'ventaContado', 'ventaCredito'].forEach(function (k) {
      ind[k] = Math.round((ind[k] + Number.EPSILON) * 100) / 100;
    });
    ind.ticketPromedio = ind.pedidos ? Math.round((ind.ventaTotal / ind.pedidos) * 100) / 100 : 0;
    return ind;
  }

  /* ======================= Bitácora ======================= */

  function htmlDetalle(v) {
    var rv = registro(v);
    var obs = observacionDe(v);
    var partes = [];
    if (rv.coordenadas) {
      partes.push('<p>Coordenadas ' + rv.coordenadas.lat.toFixed(5) + ', ' + rv.coordenadas.lng.toFixed(5) +
        ' (±' + Math.round(rv.coordenadas.precisionMetros) + ' m)' +
        (rv.distanciaMetros !== null && rv.distanciaMetros !== undefined ? ' · a ' + rv.distanciaMetros + ' m de la tienda' : '') + '</p>');
    }
    if (rv.justificacionManual) {
      partes.push('<p>Justificación manual: ' + esc(etiquetaMotivo(rv.justificacionManual)) + '</p>');
    }
    if (tienePedido(v)) {
      partes.push('<ul class="pn-items">' + v.pedido.items.map(function (i) {
        var p = estado.productosPorSku[i.sku];
        return '<li><span>' + i.cantidad + ' × ' + esc(p ? p.nombre : i.sku) + ' @ ' + moneda(i.precioAplicado) +
          '</span><span>' + moneda(i.subtotal) + '</span></li>';
      }).join('') + '</ul>');
    }
    if (obs && obs.requiereMantenimiento) { partes.push('<p>El exhibidor requiere mantenimiento.</p>'); }
    if (obs && obs.comentarios) { partes.push('<p>Comentarios: ' + esc(obs.comentarios) + '</p>'); }
    if (obs && obs.evidenciaFotoBase64) {
      partes.push('<img class="pn-foto" src="' + esc(obs.evidenciaFotoBase64) + '" alt="Evidencia del exhibidor" loading="lazy">');
    }
    if (v.ultimoError) { partes.push('<p class="va-bloqueo">Último error: ' + esc(v.ultimoError) + '</p>'); }
    partes.push('<p class="pn-id">' + esc(v.idVisita) + (v.intentos ? ' · ' + v.intentos + ' intentos' : '') + '</p>');
    return partes.join('');
  }

  function htmlAcciones(v) {
    if (v.estatusSync === 'sincronizado') {
      return '<span class="pn-candado" title="RN-07: registro sincronizado inmutable">🔒 Sincronizada: no editable</span>';
    }
    return '<button type="button" class="boton boton--secundario pn-descartar" data-accion="descartar" data-id="' + esc(v.idVisita) + '"' +
      ' data-confirmar="¿Seguro? Toca otra vez">Descartar</button>';
  }

  function htmlBitacora(visitas, conAcciones) {
    var lista = visitas.slice().sort(function (a, b) { return a.fechaCreacion < b.fechaCreacion ? 1 : -1; });
    if (!lista.length) { return '<p class="vacio">No hay visitas para mostrar.</p>'; }
    return lista.map(function (v) {
      var tienda = estado.tiendasPorId[v.idTienda];
      var obs = observacionDe(v);
      var pedido = tienePedido(v)
        ? moneda(v.pedido.totalPedido) + ' ' + (v.pedido.metodoPago === 'credito' ? 'crédito' : 'contado')
        : 'Sin pedido';
      return '<article class="tarjeta pn-visita">' +
        '<details>' +
          '<summary>' +
            '<span class="pn-hora">' + (fechaLocal(v.fechaCreacion) === hoy() ? '' : esc(fechaLocal(v.fechaCreacion)) + ' ') +
              hora(v.fechaCreacion) + '</span>' +
            '<span class="pn-tienda">' + esc(tienda ? tienda.nombreTienda : v.idTienda) + '</span>' +
            '<span class="pn-insignias">' +
              insignia(GEOCERCA, registro(v).validacionGeocerca) +
              insignia(EXHIBIDOR, obs ? obs.estadoExhibidor : null) +
              insignia(ESTATUS, v.estatusSync) +
            '</span>' +
            '<span class="pn-pedido">' + esc(pedido) + (obs && obs.evidenciaFotoBase64 ? ' · 📷' : '') + '</span>' +
          '</summary>' +
          '<div class="pn-detalle">' + htmlDetalle(v) + '</div>' +
        '</details>' +
        (conAcciones ? '<div class="pn-acciones">' + htmlAcciones(v) + '</div>' : '') +
        '</article>';
    }).join('');
  }

  /* ======================= Historial (preventista) ======================= */

  function renderHistorial() {
    if (!el.historial) { return; }
    var ind = calcularIndicadores(estado.visitas);
    var filtradas = estado.visitas.filter(function (v) {
      return estado.filtro === 'todos' || v.estatusSync === estado.filtro;
    });
    var opciones = [['todos', 'Todas'], ['pendiente', 'Pendientes'], ['sincronizado', 'Sincronizadas'], ['error', 'Con error']]
      .map(function (o) {
        return '<option value="' + o[0] + '"' + (estado.filtro === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('');

    el.historial.innerHTML =
      '<div class="pn-barra">' +
        '<p class="pn-resumen">' + ind.pendientes + ' pendientes · ' + ind.errores + ' con error · ' + ind.sincronizadas + ' sincronizadas</p>' +
        '<label class="pn-filtro">Estatus <select id="pn-filtro">' + opciones + '</select></label>' +
      '</div>' +
      ((ind.pendientes + ind.errores)
        ? '<button type="button" class="boton boton--secundario" data-accion="sincronizar">Sincronizar ahora</button>'
        : '') +
      (estado.cargando && !estado.visitas.length ? '<p class="vacio">Cargando…</p>' : htmlBitacora(filtradas, true));

    if (el.purgar) {
      el.purgar.hidden = ind.sincronizadas === 0;
      el.purgar.removeAttribute('data-armado');
      el.purgar.textContent = 'Purgar historial sincronizado (' + ind.sincronizadas + ')';
    }
  }

  /* ======================= Panel (supervisor) ======================= */

  function tarjeta(titulo, valor, detalle, clase) {
    return '<div class="tarjeta pn-kpi' + (clase ? ' pn-kpi--' + clase : '') + '">' +
      '<span class="pn-kpi__titulo">' + esc(titulo) + '</span>' +
      '<strong class="pn-kpi__valor">' + esc(valor) + '</strong>' +
      (detalle ? '<small>' + esc(detalle) + '</small>' : '') +
      '</div>';
  }

  function renderPanel() {
    if (!el.indicadores) { return; }
    var delDia = estado.visitas.filter(function (v) { return fechaLocal(v.fechaCreacion) === estado.fecha; });
    var ind = calcularIndicadores(delDia);
    var cola = calcularIndicadores(estado.visitas);
    var alertas = ind.exhibidor.vacio + ind.exhibidor.invadido;

    if (el.filtrosPanel) {
      el.filtrosPanel.innerHTML = '<label class="pn-filtro">Fecha <input type="date" id="pn-fecha" value="' + esc(estado.fecha) + '"></label>';
    }

    el.indicadores.innerHTML =
      tarjeta('Visitas', ind.visitas, ind.enSitio + ' en sitio · ' + ind.fueraRango + ' fuera de rango · ' + ind.manual + ' manuales',
        ind.fueraRango + ind.manual ? 'alerta' : '') +
      tarjeta('Venta del día', moneda(ind.ventaTotal), ind.pedidos + ' pedidos · ticket ' + moneda(ind.ticketPromedio)) +
      tarjeta('Contado', moneda(ind.ventaContado), ind.piezas + ' piezas en total') +
      tarjeta('Crédito', moneda(ind.ventaCredito), 'pendiente de cobro') +
      tarjeta('Exhibidores con alerta', alertas, ind.exhibidor.vacio + ' vacíos · ' + ind.exhibidor.invadido + ' invadidos', alertas ? 'error' : '') +
      tarjeta('Mantenimiento', ind.mantenimiento, ind.conFoto + ' visitas con foto', ind.mantenimiento ? 'alerta' : '') +
      tarjeta('Por sincronizar', cola.pendientes + cola.errores, cola.errores + ' con error (todas las fechas)',
        cola.errores ? 'error' : (cola.pendientes ? 'alerta' : 'ok'));

    if (el.bitacoraPanel) {
      el.bitacoraPanel.innerHTML = '<h3>Bitácora del día (' + delDia.length + ')</h3>' + htmlBitacora(delDia, false);
    }
  }

  function render() {
    renderHistorial();
    renderPanel();
  }

  /* ======================= Datos y acciones ======================= */

  function leerJson(ruta) {
    return fetch(ruta).then(function (r) { return r.ok ? r.json() : []; });
  }

  function cargarCatalogo() {
    var C = global.Catalogo;
    var promesa = C
      ? Promise.all([C.tiendas(), C.productos()])
      : Promise.all([leerJson('./data/establecimientos.json'), leerJson('./data/productos.json')]);
    return promesa.catch(function () { return [[], []]; });
  }

  function cargar() {
    // Una carga a la vez; si llegan varios eventos seguidos se agenda una sola recarga.
    if (estado.cargando) {
      estado.recargaPendiente = true;
      return Promise.resolve();
    }
    estado.cargando = true;

    var visitas = requiere('DB').then(function (DB) { return DB.obtenerTodos('outbox_visitas'); });

    return Promise.all([visitas, cargarCatalogo()])
      .then(function (r) {
        estado.visitas = r[0] || [];
        estado.tiendasPorId = {};
        estado.productosPorSku = {};
        (r[1][0] || []).forEach(function (t) { estado.tiendasPorId[t.idTienda] = t; });
        (r[1][1] || []).forEach(function (p) { estado.productosPorSku[p.sku] = p; });
      })
      .then(function () {
        estado.cargando = false;
        render();
      }, function (err) {
        estado.cargando = false;
        if (el.historial) { el.historial.innerHTML = '<p class="vacio">No se pudo leer la bitácora: ' + esc(err.message) + '</p>'; }
      })
      .then(function () {
        if (estado.recargaPendiente) {
          estado.recargaPendiente = false;
          return cargar();
        }
      });
  }

  function descartar(idVisita) {
    var visita = estado.visitas.filter(function (v) { return v.idVisita === idVisita; })[0];
    if (!visita || visita.estatusSync === 'sincronizado') { return; } // RN-07 también se valida en db-helper
    requiere('DB')
      .then(function (DB) {
        return DB.eliminar('outbox_visitas', idVisita).then(function () {
          return DB.registrarBitacora('VISITA_DESCARTADA', idVisita);
        });
      })
      .then(function () { avisar('Visita descartada.'); })
      .catch(function (err) { avisar('No se pudo descartar: ' + err.message); })
      .then(cargar);
  }

  function purgar() {
    requiere('DB')
      .then(function (DB) {
        return DB.purgarSincronizados().then(function (resultado) {
          return DB.registrarBitacora('PURGA_SINCRONIZADOS', String(resultado)).then(function () { return resultado; });
        });
      })
      .then(function (resultado) {
        avisar('Historial sincronizado purgado' + (typeof resultado === 'number' ? ' (' + resultado + ' visitas).' : '.'));
      })
      .catch(function (err) { avisar('No se pudo purgar: ' + err.message); })
      .then(cargar);
  }

  function sincronizar() {
    if (global.SyncManager && typeof global.SyncManager.forzarSync === 'function') {
      global.SyncManager.forzarSync();
      avisar('Sincronización solicitada.');
      return;
    }
    var sw = global.navigator.serviceWorker;
    if (sw && sw.controller) {
      sw.controller.postMessage({ tipo: 'FORZAR_SYNC' });
      avisar('Sincronización solicitada.');
    } else {
      avisar('Se sincronizará al recuperar la conexión.');
    }
  }

  /* ======================= Eventos ======================= */

  /** Confirmación en dos toques, sin diálogos nativos. Devuelve true si ya está confirmada. */
  function confirmado(boton) {
    var texto = boton.getAttribute('data-confirmar');
    if (!texto || boton.hasAttribute('data-armado')) { return true; }
    boton.setAttribute('data-armado', '');
    boton.textContent = texto;
    return false;
  }

  function onClick(e) {
    var boton = e.target.closest('[data-accion]');
    if (!boton || boton.disabled || !confirmado(boton)) { return; }
    switch (boton.getAttribute('data-accion')) {
      case 'descartar': descartar(boton.getAttribute('data-id')); break;
      case 'sincronizar': sincronizar(); break;
    }
  }

  function onChange(e) {
    if (e.target.id === 'pn-filtro') { estado.filtro = e.target.value; renderHistorial(); }
    else if (e.target.id === 'pn-fecha') { estado.fecha = e.target.value || hoy(); renderPanel(); }
  }

  function iniciar() {
    var vistaHistorial = doc.querySelector('.vista[data-vista="historial"]');
    var vistaPanel = doc.querySelector('.vista[data-vista="panel"]');
    if ((!vistaHistorial && !vistaPanel) || doc.body.hasAttribute('data-pn-iniciado')) { return; }
    doc.body.setAttribute('data-pn-iniciado', '');

    el = {
      historial: doc.getElementById('lista-historial'),
      purgar: doc.getElementById('btn-purgar'),
      indicadores: doc.getElementById('panel-indicadores'),
      filtrosPanel: null,
      bitacoraPanel: null
    };

    if (el.indicadores) {
      el.filtrosPanel = doc.createElement('div');
      el.filtrosPanel.className = 'pn-barra';
      el.indicadores.parentNode.insertBefore(el.filtrosPanel, el.indicadores);
      el.bitacoraPanel = doc.createElement('div');
      el.bitacoraPanel.id = 'panel-bitacora';
      el.bitacoraPanel.className = 'lista pn-bitacora';
      el.indicadores.parentNode.appendChild(el.bitacoraPanel);
    }
    if (el.purgar) {
      el.purgar.setAttribute('data-confirmar', '¿Purgar todas las sincronizadas? Toca otra vez');
      el.purgar.addEventListener('click', function () {
        if (confirmado(el.purgar)) { purgar(); }
      });
    }

    [vistaHistorial, vistaPanel].forEach(function (vista) {
      if (!vista) { return; }
      vista.addEventListener('click', onClick);
      vista.addEventListener('change', onChange);
    });

    global.addEventListener('visitas-actualizadas', cargar);
    global.addEventListener('vista-cambiada', function (e) {
      var vista = e.detail && e.detail.vista;
      if (vista === 'historial' || vista === 'panel') { cargar(); }
    });
    if (global.navigator.serviceWorker) {
      global.navigator.serviceWorker.addEventListener('message', function (e) {
        var tipo = e.data && e.data.tipo;
        if (tipo === 'SYNC_COMPLETADO' || tipo === 'VISITA_SINCRONIZADA') { cargar(); }
      });
    }

    cargar();
  }

  global.Panel = {
    iniciar: iniciar,
    refrescar: cargar,
    calcularIndicadores: calcularIndicadores
  };

  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', iniciar);
  } else {
    iniciar();
  }
})(self);
