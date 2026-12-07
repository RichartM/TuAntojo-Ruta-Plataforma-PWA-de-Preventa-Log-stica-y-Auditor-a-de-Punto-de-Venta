/*
 * TuAntojo Ruta – Servidor REST ligero.
 *
 * Node puro (módulo http nativo), sin dependencias ni frameworks.
 * Sin async/await: toda la asincronía con new Promise / .then / .catch.
 *
 * Rutas:
 *   GET  /api/salud                         → estado del servidor
 *   GET  /api/establecimientos  (alias /api/tiendas) → ../data/establecimientos.json
 *   GET  /api/productos                     → ../data/productos.json
 *   POST /api/visitas                       → guarda la visita; IDEMPOTENTE por idVisita
 *   GET  /api/visitas?fecha=YYYY-MM-DD      → visitas recibidas de ese día
 *
 * Variables de entorno:
 *   PORT          puerto (Railway lo asigna)               def. 3000
 *   VISITAS_DIR   carpeta donde se guarda visitas.json     def. server/almacen
 *   ORIGENES      orígenes CORS permitidos, separados por coma  def. *
 */
'use strict';

var http = require('http');
var fs = require('fs');
var path = require('path');

var PUERTO = process.env.PORT || 3000;
var DIR_DATOS = path.join(__dirname, '..', 'data');
var DIR_VISITAS = process.env.VISITAS_DIR || path.join(__dirname, 'almacen');
var ARCHIVO_VISITAS = path.join(DIR_VISITAS, 'visitas.json');
var ORIGENES = (process.env.ORIGENES || '*').split(',').map(function (o) { return o.trim(); });
var LIMITE_CUERPO = 5 * 1024 * 1024; // 5 MB: alcanza para la foto comprimida (RN-06)

/* ============================== Utilidades ============================== */

function leerArchivo(ruta) {
  return new Promise(function (resolve, reject) {
    fs.readFile(ruta, 'utf8', function (error, texto) {
      if (error) { reject(error); return; }
      resolve(texto);
    });
  });
}

function leerJSON(ruta, porDefecto) {
  return leerArchivo(ruta).then(JSON.parse).catch(function (error) {
    if (error.code === 'ENOENT' && porDefecto !== undefined) { return porDefecto; }
    throw error;
  });
}

/* ======================= Almacén de visitas (JSON) ====================== */

var visitas = {};                   // idVisita → visita (en memoria)
var colaEscritura = Promise.resolve(); // serializa las escrituras: nunca dos a la vez

function cargarVisitas() {
  return new Promise(function (resolve, reject) {
    fs.mkdir(DIR_VISITAS, { recursive: true }, function (error) {
      if (error) { reject(error); return; }
      resolve();
    });
  }).then(function () {
    return leerJSON(ARCHIVO_VISITAS, {});
  }).then(function (datos) {
    visitas = datos;
    console.log('[API] ' + Object.keys(visitas).length + ' visitas cargadas de ' + ARCHIVO_VISITAS);
  });
}

/** Escribe a un temporal y renombra: si el proceso muere a medias, el archivo no se corrompe. */
function persistir() {
  colaEscritura = colaEscritura.then(function () {
    return new Promise(function (resolve, reject) {
      var temporal = ARCHIVO_VISITAS + '.tmp';
      fs.writeFile(temporal, JSON.stringify(visitas), 'utf8', function (error) {
        if (error) { reject(error); return; }
        fs.rename(temporal, ARCHIVO_VISITAS, function (err) {
          if (err) { reject(err); return; }
          resolve();
        });
      });
    });
  });
  return colaEscritura;
}

/* ================================ HTTP ================================== */

function cabecerasCORS(peticion) {
  var origen = peticion.headers.origin;
  var permitido = ORIGENES.indexOf('*') !== -1 ? '*' : (ORIGENES.indexOf(origen) !== -1 ? origen : ORIGENES[0]);
  return {
    'Access-Control-Allow-Origin': permitido,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
}

function responder(peticion, respuesta, estado, cuerpo) {
  var cabeceras = cabecerasCORS(peticion);
  cabeceras['Content-Type'] = 'application/json; charset=utf-8';
  cabeceras['Cache-Control'] = 'no-store'; // el TTL lo maneja el Service Worker, no el navegador
  respuesta.writeHead(estado, cabeceras);
  respuesta.end(cuerpo === undefined ? '' : JSON.stringify(cuerpo));
}

function leerCuerpo(peticion) {
  return new Promise(function (resolve, reject) {
    var partes = [];
    var tamano = 0;
    peticion.on('data', function (parte) {
      tamano += parte.length;
      if (tamano > LIMITE_CUERPO) {
        reject(Object.assign(new Error('El cuerpo supera 5 MB.'), { estado: 413 }));
        peticion.destroy();
        return;
      }
      partes.push(parte);
    });
    peticion.on('end', function () {
      try {
        resolve(JSON.parse(Buffer.concat(partes).toString('utf8') || 'null'));
      } catch (e) {
        reject(Object.assign(new Error('JSON inválido.'), { estado: 400 }));
      }
    });
    peticion.on('error', reject);
  });
}

/* ================================ Rutas ================================= */

function catalogo(archivo) {
  return function (peticion, respuesta) {
    return leerJSON(path.join(DIR_DATOS, archivo)).then(function (lista) {
      responder(peticion, respuesta, 200, lista);
    });
  };
}

/**
 * POST /api/visitas – IDEMPOTENTE por idVisita.
 * Si la visita ya existe responde 200 sin duplicarla: así no importa que
 * el evento 'sync' del SW y el respaldo 'online' la manden dos veces.
 */
function recibirVisita(peticion, respuesta) {
  return leerCuerpo(peticion).then(function (visita) {
    if (!visita || typeof visita !== 'object' || typeof visita.idVisita !== 'string' || !visita.idVisita) {
      responder(peticion, respuesta, 400, { ok: false, error: 'Falta idVisita.' });
      return null;
    }
    if (visitas[visita.idVisita]) {
      responder(peticion, respuesta, 200, { ok: true, duplicada: true, idVisita: visita.idVisita });
      return null;
    }
    var guardada = Object.assign({}, visita, {
      estatusSync: 'sincronizado',
      recibidaEn: new Date().toISOString()
    });
    visitas[visita.idVisita] = guardada;
    return persistir().then(function () {
      console.log('[API] Visita recibida ' + visita.idVisita);
      responder(peticion, respuesta, 201, { ok: true, duplicada: false, idVisita: visita.idVisita });
    }, function (error) {
      delete visitas[visita.idVisita]; // no se guardó: que el cliente reintente
      throw error;
    });
  });
}

/** GET /api/visitas?fecha=YYYY-MM-DD (sin fecha: todas). ?sinFoto=1 omite la foto base64. */
function listarVisitas(peticion, respuesta, url) {
  var fecha = url.searchParams.get('fecha');
  var sinFoto = url.searchParams.get('sinFoto') === '1';
  if (fecha && !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
    responder(peticion, respuesta, 400, { ok: false, error: 'fecha debe ser YYYY-MM-DD.' });
    return Promise.resolve();
  }
  var lista = Object.keys(visitas).map(function (id) { return visitas[id]; })
    .filter(function (v) {
      var creada = String(v.fechaCreacion || v.recibidaEn || '');
      return !fecha || creada.indexOf(fecha) === 0;
    })
    .sort(function (a, b) { return String(a.fechaCreacion).localeCompare(String(b.fechaCreacion)); });

  if (sinFoto) {
    lista = lista.map(function (v) {
      var copia = Object.assign({}, v);
      ['observacion', 'observacionAnaquel'].forEach(function (campo) {
        if (copia[campo] && copia[campo].evidenciaFotoBase64) {
          copia[campo] = Object.assign({}, copia[campo], { evidenciaFotoBase64: '(omitida)' });
        }
      });
      return copia;
    });
  }
  responder(peticion, respuesta, 200, lista);
  return Promise.resolve();
}

var RUTAS = {
  'GET /api/salud': function (peticion, respuesta) {
    responder(peticion, respuesta, 200, { ok: true, visitas: Object.keys(visitas).length, hora: new Date().toISOString() });
    return Promise.resolve();
  },
  'GET /api/establecimientos': catalogo('establecimientos.json'),
  'GET /api/tiendas': catalogo('establecimientos.json'), // alias del contrato
  'GET /api/productos': catalogo('productos.json'),
  'POST /api/visitas': recibirVisita,
  'GET /api/visitas': listarVisitas
};

var servidor = http.createServer(function (peticion, respuesta) {
  var url = new URL(peticion.url, 'http://localhost');
  var ruta = url.pathname.replace(/\/+$/, '') || '/';

  if (peticion.method === 'OPTIONS') { // preflight CORS (Content-Type: application/json)
    respuesta.writeHead(204, cabecerasCORS(peticion));
    respuesta.end();
    return;
  }

  var manejador = RUTAS[peticion.method + ' ' + ruta];
  if (!manejador) {
    responder(peticion, respuesta, 404, { ok: false, error: 'Ruta no encontrada: ' + peticion.method + ' ' + ruta });
    return;
  }

  manejador(peticion, respuesta, url).catch(function (error) {
    console.error('[API] Error en ' + ruta + ':', error.message);
    if (!respuesta.headersSent) {
      responder(peticion, respuesta, error.estado || 500, { ok: false, error: error.message });
    }
  });
});

cargarVisitas().then(function () {
  servidor.listen(PUERTO, function () {
    console.log('[API] TuAntojo escuchando en el puerto ' + PUERTO);
  });
}).catch(function (error) {
  console.error('[API] No se pudo iniciar:', error);
  process.exit(1);
});
