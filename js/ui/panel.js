/**
 * panel.js — Panel de supervisión (Integrante 4).
 *
 * Pinta dentro de #vista-panel:
 *   - Indicadores operativos del día (visitas, venta, crédito/contado,
 *     geocerca, estado de exhibidores, cola de sincronización).
 *   - Bitácora de visitas con su estatus (pendiente / sincronizado / error).
 *   - Acción global "Purgar historial sincronizado" (RN-07): las visitas
 *     sincronizadas no se pueden editar ni borrar una por una.
 *
 * Se refresca con el evento 'visitas-actualizadas' y con los mensajes
 * del Service Worker (SYNC_COMPLETADO, VISITA_SINCRONIZADA).
 * Depende de (contrato): DB, Catalogo, Reglas. Se expone como self.Panel.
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

  var raiz = null;
  var estado = {
    fecha: hoy(),
    filtro: 'todos',
    visitas: [],
    tiendasPorId: {},
    productosPorSku: {},
    cargando: false,
    recargaPendiente: false,
    aviso: null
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
    if (!info) { return '<span class="pn-insignia">—</span>'; }
    return '<span class="pn-insignia pn-insignia--' + info.clase + '">' + esc(info.texto) + '</span>';
  }

  function etiquetaMotivo(valor) {
    var motivos = global.Reglas ? global.Reglas.MOTIVOS_PLAN_B : [];
    for (var i = 0; i < motivos.length; i++) {
      if (motivos[i].valor === valor) { return motivos[i].etiqueta; }
    }
    return valor;
  }

  function requiere(nombre) {
    if (global[nombre]) { return Promise.resolve(global[nombre]); }
    return Promise.reject(new Error('El módulo ' + nombre + ' todavía no está disponible.'));
  }

  /* ======================= Indicadores ======================= */

  /**
   * Calcula los indicadores de un conjunto de visitas.
   * Función pura: se puede probar sin DOM.
   */
  function calcularIndicadores(visitas) {
    var ind = {
      visitas: visitas.length,
      enSitio: 0, fueraRango: 0, manual: 0,
      pedidos: 0, ventaTotal: 0, ventaContado: 0, ventaCredito: 0, piezas: 0,
      exhibidor: { optimo: 0, parcial: 0, vacio: 0, invadido: 0 },
      conFoto: 0, mantenimiento: 0,
      pendientes: 0, sincronizadas: 0, errores: 0,
      ticketPromedio: 0
    };
    visitas.forEach(function (v) {
      if (v.validacionGeocerca === 'en_sitio') { ind.enSitio++; }
      else if (v.validacionGeocerca === 'fuera_rango') { ind.fueraRango++; }
      else if (v.validacionGeocerca === 'manual') { ind.manual++; }

      if (v.pedido && v.pedido.items && v.pedido.items.length) {
        ind.pedidos++;
        ind.ventaTotal += v.pedido.totalPedido;
        if (v.pedido.metodoPago === 'credito') { ind.ventaCredito += v.pedido.totalPedido; }
        else { ind.ventaContado += v.pedido.totalPedido; }
        v.pedido.items.forEach(function (i) { ind.piezas += i.cantidad; });
      }

      var obs = v.observacion;
      if (obs) {
        if (ind.exhibidor.hasOwnProperty(obs.estadoExhibidor)) { ind.exhibidor[obs.estadoExhibidor]++; }
        if (obs.evidenciaFotoBase64) { ind.conFoto++; }
        if (obs.requiereMantenimiento) { ind.mantenimiento++; }
      }

      if (v.estatusSync === 'sincronizado') { ind.sincronizadas++; }
      else if (v.estatusSync === 'error') { ind.errores++; }
      else { ind.pendientes++; }
    });
    ind.ventaTotal = Math.round(ind.ventaTotal * 100) / 100;
    ind.ventaContado = Math.round(ind.ventaContado * 100) / 100;
    ind.ventaCredito = Math.round(ind.ventaCredito * 100) / 100;
    ind.ticketPromedio = ind.pedidos ? Math.round((ind.ventaTotal / ind.pedidos) * 100) / 100 : 0;
    return ind;
  }

  /* ======================= Pintado ======================= */

  function visitasDelDia() {
    return estado.visitas.filter(function (v) { return fechaLocal(v.fechaCreacion) === estado.fecha; });
  }

  function tarjeta(titulo, valor, detalle, clase) {
    return '<div class="pn-kpi' + (clase ? ' pn-kpi--' + clase : '') + '">' +
      '<span class="pn-kpi-titulo">' + esc(titulo) + '</span>' +
      '<strong class="pn-kpi-valor">' + esc(valor) + '</strong>' +
      (detalle ? '<small>' + esc(detalle) + '</small>' : '') +
      '</div>';
  }

  function htmlIndicadores(ind, colaGlobal) {
    var auditoria = ind.exhibidor.vacio + ind.exhibidor.invadido;
    return '<div class="pn-kpis">' +
      tarjeta('Visitas', ind.visitas, ind.enSitio + ' en sitio · ' + ind.fueraRango + ' fuera · ' + ind.manual + ' manual') +
      tarjeta('Venta del día', moneda(ind.ventaTotal), ind.pedidos + ' pedidos · ticket ' + moneda(ind.ticketPromedio)) +
      tarjeta('Contado / Crédito', moneda(ind.ventaContado) + ' / ' + moneda(ind.ventaCredito), ind.piezas + ' piezas') +
      tarjeta('Exhibidores con alerta', auditoria, ind.exhibidor.vacio + ' vacíos · ' + ind.exhibidor.invadido + ' invadidos', auditoria ? 'error' : '') +
      tarjeta('Mantenimiento', ind.mantenimiento, ind.conFoto + ' visitas con foto', ind.mantenimiento ? 'alerta' : '') +
      tarjeta('Por sincronizar', colaGlobal.pendientes + colaGlobal.errores,
        colaGlobal.pendientes + ' pendientes · ' + colaGlobal.errores + ' con error (todas las fechas)',
        colaGlobal.errores ? 'error' : (colaGlobal.pendientes ? 'alerta' : 'ok')) +
      '</div>';
  }

  function htmlDetalle(v) {
    var partes = [];
    if (v.coordenadas) {
      partes.push('<p>Coordenadas: ' + v.coordenadas.lat.toFixed(5) + ', ' + v.coordenadas.lng.toFixed(5) +
        ' (±' + Math.round(v.coordenadas.precisionMetros) + ' m)</p>');
    }
    if (v.justificacionManual) {
      partes.push('<p>Justificación manual: ' + esc(etiquetaMotivo(v.justificacionManual)) + '</p>');
    }
    if (v.pedido && v.pedido.items.length) {
      partes.push('<ul class="pn-items">' + v.pedido.items.map(function (i) {
        var p = estado.productosPorSku[i.sku];
        return '<li>' + i.cantidad + ' × ' + esc(p ? p.nombre : i.sku) + ' @ ' + moneda(i.precioAplicado) +
          '<span>' + moneda(i.subtotal) + '</span></li>';
      }).join('') + '</ul>');
    }
    if (v.observacion && v.observacion.comentarios) {
      partes.push('<p>Comentarios: ' + esc(v.observacion.comentarios) + '</p>');
    }
    if (v.observacion && v.observacion.evidenciaFotoBase64) {
      partes.push('<img class="pn-foto" src="' + esc(v.observacion.evidenciaFotoBase64) + '" alt="Evidencia del exhibidor" loading="lazy">');
    }
    partes.push('<p class="pn-id">' + esc(v.idVisita) + (v.intentos ? ' · ' + v.intentos + ' intentos' : '') + '</p>');
    return partes.join('');
  }

  function htmlAcciones(v) {
    if (v.estatusSync === 'sincronizado') {
      return '<span class="pn-candado" title="RN-07: registro sincronizado inmutable">🔒 Inmutable</span>';
    }
    return '<button type="button" class="pn-btn pn-btn--peligro" data-accion="descartar" data-id="' + esc(v.idVisita) + '"' +
      ' data-confirmar="¿Seguro? Toca otra vez">Descartar</button>';
  }

  function htmlBitacora(visitas) {
    var filtradas = visitas.filter(function (v) {
      return estado.filtro === 'todos' || v.estatusSync === estado.filtro;
    }).sort(function (a, b) { return a.fechaCreacion < b.fechaCreacion ? 1 : -1; });

    if (!filtradas.length) {
      return '<p class="pn-vacio">No hay visitas para esta fecha y filtro.</p>';
    }
    return '<ul class="pn-bitacora">' + filtradas.map(function (v) {
      var tienda = estado.tiendasPorId[v.idTienda];
      var pedido = v.pedido ? moneda(v.pedido.totalPedido) + ' ' + (v.pedido.metodoPago === 'credito' ? 'crédito' : 'contado') : 'Sin pedido';
      var foto = v.observacion && v.observacion.evidenciaFotoBase64 ? ' 📷' : '';
      return '<li class="pn-visita">' +
        '<details>' +
          '<summary>' +
            '<span class="pn-hora">' + hora(v.fechaCreacion) + '</span>' +
            '<span class="pn-tienda">' + esc(v.idTienda) + ' · ' + esc(tienda ? tienda.nombreTienda : 'Tienda desconocida') + '</span>' +
            '<span class="pn-insignias">' +
              insignia(GEOCERCA, v.validacionGeocerca) +
              insignia(EXHIBIDOR, v.observacion ? v.observacion.estadoExhibidor : null) +
              insignia(ESTATUS, v.estatusSync) +
            '</span>' +
            '<span class="pn-pedido">' + esc(pedido) + foto + '</span>' +
          '</summary>' +
          '<div class="pn-detalle">' + htmlDetalle(v) + '</div>' +
        '</details>' +
        '<div class="pn-acciones">' + htmlAcciones(v) + '</div>' +
        '</li>';
    }).join('') + '</ul>';
  }

  function render() {
    if (!raiz) { return; }
    var delDia = visitasDelDia();
    var ind = calcularIndicadores(delDia);
    var colaGlobal = calcularIndicadores(estado.visitas);
    var hayPurgables = colaGlobal.sincronizadas > 0;

    var opciones = [['todos', 'Todas'], ['pendiente', 'Pendientes'], ['sincronizado', 'Sincronizadas'], ['error', 'Con error']]
      .map(function (o) {
        return '<option value="' + o[0] + '"' + (estado.filtro === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('');

    raiz.innerHTML =
      '<div class="pn">' +
        '<header class="pn-cabecera">' +
          '<h2>Panel de supervisión</h2>' +
          '<div class="pn-filtros">' +
            '<label>Fecha <input type="date" id="pn-fecha" value="' + esc(estado.fecha) + '"></label>' +
            '<label>Estatus <select id="pn-filtro">' + opciones + '</select></label>' +
          '</div>' +
        '</header>' +
        (estado.aviso ? '<div class="va-aviso va-aviso--' + esc(estado.aviso.tipo) + '" role="status">' + esc(estado.aviso.texto) + '</div>' : '') +
        htmlIndicadores(ind, colaGlobal) +
        '<div class="pn-barra">' +
          '<h3>Bitácora de visitas (' + delDia.length + ')</h3>' +
          '<div class="pn-barra-acciones">' +
            '<button type="button" class="pn-btn" data-accion="sincronizar"' +
              (colaGlobal.pendientes + colaGlobal.errores ? '' : ' disabled') + '>Sincronizar ahora</button>' +
            '<button type="button" class="pn-btn pn-btn--peligro" data-accion="purgar"' + (hayPurgables ? '' : ' disabled') +
              ' data-confirmar="¿Purgar ' + colaGlobal.sincronizadas + ' sincronizadas? Toca otra vez">' +
              'Purgar historial sincronizado</button>' +
          '</div>' +
        '</div>' +
        (estado.cargando && !estado.visitas.length ? '<p class="pn-vacio">Cargando…</p>' : htmlBitacora(delDia)) +
      '</div>';
  }

  /* ======================= Datos ======================= */

  function cargar() {
    // Si ya hay una carga en curso, se agenda una sola recarga al terminar
    // (evita lecturas encimadas cuando llegan varios eventos de sync seguidos).
    if (estado.cargando) {
      estado.recargaPendiente = true;
      return Promise.resolve();
    }
    estado.cargando = true;

    var catalogo = requiere('Catalogo').then(function (Catalogo) {
      return Promise.all([Catalogo.tiendas(), Catalogo.productos()]);
    }).catch(function () { return [[], []]; });

    var visitas = requiere('DB').then(function (DB) {
      return DB.obtenerTodos('outbox_visitas');
    });

    return Promise.all([visitas, catalogo])
      .then(function (r) {
        estado.visitas = r[0] || [];
        estado.tiendasPorId = {};
        estado.productosPorSku = {};
        (r[1][0] || []).forEach(function (t) { estado.tiendasPorId[t.idTienda] = t; });
        (r[1][1] || []).forEach(function (p) { estado.productosPorSku[p.sku] = p; });
      })
      .catch(function (err) {
        estado.aviso = { texto: 'No se pudo leer la bitácora: ' + err.message, tipo: 'error' };
      })
      .then(function () {
        estado.cargando = false;
        render();
        if (estado.recargaPendiente) {
          estado.recargaPendiente = false;
          return cargar();
        }
      });
  }

  function descartar(idVisita) {
    var visita = null;
    estado.visitas.forEach(function (v) { if (v.idVisita === idVisita) { visita = v; } });
    if (!visita || visita.estatusSync === 'sincronizado') { return; } // RN-07 también se valida en db-helper
    requiere('DB')
      .then(function (DB) {
        return DB.eliminar('outbox_visitas', idVisita).then(function () {
          return DB.registrarBitacora('visita_descartada', { idVisita: idVisita });
        });
      })
      .then(function () { estado.aviso = { texto: 'Visita ' + idVisita + ' descartada.', tipo: 'info' }; })
      .catch(function (err) { estado.aviso = { texto: 'No se pudo descartar: ' + err.message, tipo: 'error' }; })
      .then(cargar);
  }

  function purgar() {
    requiere('DB')
      .then(function (DB) {
        return DB.purgarSincronizados().then(function (resultado) {
          return DB.registrarBitacora('purga_sincronizados', { resultado: resultado }).then(function () { return resultado; });
        });
      })
      .then(function (resultado) {
        var n = typeof resultado === 'number' ? resultado + ' ' : '';
        estado.aviso = { texto: 'Se purgaron ' + n + 'visitas sincronizadas.', tipo: 'ok' };
      })
      .catch(function (err) { estado.aviso = { texto: 'No se pudo purgar: ' + err.message, tipo: 'error' }; })
      .then(cargar);
  }

  /** Pide al Service Worker procesar la cola (contrato: FORZAR_SYNC). */
  function sincronizar() {
    var sw = global.navigator && global.navigator.serviceWorker;
    if (sw && sw.controller) {
      sw.controller.postMessage({ tipo: 'FORZAR_SYNC' });
      estado.aviso = { texto: 'Sincronización solicitada.', tipo: 'info' };
    } else {
      estado.aviso = { texto: 'El Service Worker no está activo; se sincronizará al recuperar la conexión.', tipo: 'info' };
    }
    render();
  }

  /* ======================= Eventos ======================= */

  function onClick(e) {
    var boton = e.target.closest('[data-accion]');
    if (!boton || !raiz.contains(boton) || boton.disabled) { return; }

    var confirmar = boton.getAttribute('data-confirmar');
    if (confirmar && !boton.hasAttribute('data-armado')) {
      boton.setAttribute('data-armado', '');
      boton.textContent = confirmar;
      return;
    }

    estado.aviso = null;
    switch (boton.getAttribute('data-accion')) {
      case 'descartar': descartar(boton.getAttribute('data-id')); break;
      case 'purgar': purgar(); break;
      case 'sincronizar': sincronizar(); break;
    }
  }

  function onChange(e) {
    if (e.target.id === 'pn-fecha') { estado.fecha = e.target.value || hoy(); render(); }
    else if (e.target.id === 'pn-filtro') { estado.filtro = e.target.value; render(); }
  }

  function iniciar() {
    raiz = doc.getElementById('vista-panel');
    if (!raiz || raiz.hasAttribute('data-pn-iniciado')) { return; }
    raiz.setAttribute('data-pn-iniciado', '');

    raiz.addEventListener('click', onClick);
    raiz.addEventListener('change', onChange);
    global.addEventListener('visitas-actualizadas', cargar);

    if (global.navigator && global.navigator.serviceWorker) {
      global.navigator.serviceWorker.addEventListener('message', function (e) {
        var tipo = e.data && e.data.tipo;
        if (tipo === 'SYNC_COMPLETADO' || tipo === 'VISITA_SINCRONIZADA') { cargar(); }
      });
    }

    render();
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
