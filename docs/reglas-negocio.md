# Reglas de negocio, cálculo de pedidos y panel (Integrante 4)

Los modelos de `js/negocio/modelos/` validan la **estructura** de los datos. Las **reglas comerciales**
que esos modelos delegan viven en funciones puras de `js/negocio/reglas.js` (`self.Reglas`), que se
pueden probar sin DOM ni IndexedDB (`npm test` → `tests/reglas-negocio.test.js`).

## Archivos

| Archivo | Expone | Responsabilidad |
| --- | --- | --- |
| `js/negocio/reglas.js` | `Reglas` | RN-01 a RN-05 y `validarCierre` |
| `js/negocio/calculo-pedido.js` | `CalculoPedido` | Partidas, subtotales, total, stock y método de pago |
| `js/ui/visita.js` | `VistaVisita` | Vistas **Ruta** y **Visita** del App Shell |
| `js/ui/panel.js` | `Panel` | Vistas **Historial** (bitácora + purga) y **Panel** (indicadores) |
| `css/negocio.css` | — | Estilos de esas vistas (usa las variables de `app.css`) |

## Dónde se cumple cada regla

| Regla | Implementación | Cómo se hace cumplir |
| --- | --- | --- |
| **RN-01** Evidencia de presencia | `Reglas.validarPresencia`, `Reglas.validarPlanB` | Sin coordenadas sólo se acepta el Plan B: justificación de la lista + código de tienda tecleado que coincida con la tienda activa seleccionada. El motivo se sugiere según `error.codigo` de `GeoHelper` (`DENEGADO`, `TIMEOUT`, `NO_DISPONIBLE`). El Plan B no se ofrece si ya hay una lectura GPS válida. La justificación se guarda en `registroVisita.justificacionManual`. |
| **RN-02** Geocerca | `Reglas.evaluarGeocerca`, `Reglas.validarMotivoFueraRango` | Sólo con `precisionMetros <= 50` se calcula la distancia (Haversine de `GeoHelper`). Más de 150 m → `fuera_rango` y comentario obligatorio (mín. 10 caracteres). Con peor precisión se pide reintentar o usar el Plan B. La distancia se guarda en `registroVisita.distanciaMetros`. |
| **RN-03** Precio por volumen | `Reglas.precioAplicado`, `CalculoPedido.fijarCantidad` | `cantidad >= minimoMayoreo` → `precioMayoreo`; si no, `precioUnitario`. La interfaz no tiene campo de precio, sólo cantidad. `validarPedido` rechaza un precio que no corresponda al volumen. |
| **RN-04** Límite de crédito | `Reglas.validarCredito`, `CalculoPedido.fijarMetodoPago` | La opción "Crédito" se deshabilita si `totalPedido > limiteCredito` (o la tienda no tiene crédito). Si una partida nueva rebasa el límite, el pago regresa solo a contado y se avisa. |
| **RN-05** Foto obligatoria | `Reglas.requiereFoto`, `Reglas.validarEvidencia` | Con exhibidor `vacio` o `invadido` el botón **Cerrar visita** no se habilita sin foto de `CameraHelper`. |
| **RN-06** Imágenes optimizadas | `camera-helper.js` (Integrante 3) | La vista guarda el JPEG ≤ 800 px que entrega `CameraHelper.capturar()`. |
| **RN-07** Inmutabilidad | `db-helper.js` (Integrante 2) + `panel.js` | El historial no muestra acciones para visitas sincronizadas (🔒) y sólo ofrece **Purgar historial sincronizado** (`DB.purgarSincronizados`). |

## Cierre de la visita

1. `Reglas.validarCierre` evalúa RN-01 a RN-05 sobre un borrador plano de la visita.
2. Se arma el documento con `TuAntojo.Modelos.VisitaOutbox.crear()` y se valida con `VisitaOutbox.validar()`.
3. Sólo si ambas validaciones pasan se habilita **Cerrar visita**, que llama a `SyncManager.enviarVisita(documento)`.

El `idVisita` (`VIS-…`) se genera al elegir la tienda y no cambia durante la visita, para que los
reintentos del Outbox sean idempotentes. El botón se bloquea mientras se guarda para evitar dobles envíos.

## Ética de hardware

Ningún sensor se enciende al cargar. GPS y cámara se piden con las tarjetas de pre-permiso de los helpers
dentro de `#contenedor-prepermiso`. La cámara se apaga (`track.stop()` en el helper) al capturar, al
cancelar, al cambiar de vista o al pasar la app a segundo plano. Sin `getUserMedia` (iOS antiguos) se usa
el respaldo con `input file` de `CameraHelper`, lanzado dentro del mismo clic del usuario.

## Indicadores del panel (supervisor)

Visitas por tipo de geocerca, venta del día (contado / crédito, ticket promedio, piezas), exhibidores con
alerta (vacíos / invadidos), mantenimiento, visitas con foto y cola de sincronización (todas las fechas).
`Panel.calcularIndicadores(visitas)` es una función pura.
