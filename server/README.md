# Servidor REST – TuAntojo Ruta

Node puro (`http` nativo), **sin dependencias** y sin `async/await`.

**Producción:** https://tuantojo-api-production.up.railway.app/api (Railway, proyecto `tuantojo-api`)

| Método | Ruta | Respuesta |
|---|---|---|
| GET | `/api/salud` | `{ ok, visitas, hora }` |
| GET | `/api/establecimientos` (alias `/api/tiendas`) | `data/establecimientos.json` |
| GET | `/api/productos` | `data/productos.json` |
| POST | `/api/visitas` | `201` nueva · `200 { duplicada: true }` si el `idVisita` ya existía · `400` sin `idVisita` |
| GET | `/api/visitas?fecha=YYYY-MM-DD[&sinFoto=1]` | visitas de ese día |

- **Idempotente por `idVisita`:** si el evento `sync` del SW y el respaldo `online` mandan la misma visita, no se duplica.
- **CORS abierto** (`ORIGENES=*` por defecto) para que la PWA en GitHub Pages pueda hacer el POST.
- **Persistencia:** `visitas.json` en `VISITAS_DIR` (en Railway, un volumen montado en `/data`). Escritura atómica (temporal + `rename`) y en cola, nunca dos a la vez.

## Correr en local

```bash
npm start            # http://localhost:3000/api  (CONFIG.API_BASE lo usa en localhost)
```

## Desplegar

```bash
railway up           # desde la raíz del repo; Railway ejecuta `npm start`
```
