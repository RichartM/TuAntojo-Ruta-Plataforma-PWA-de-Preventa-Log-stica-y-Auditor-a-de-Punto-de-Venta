# TuAntojo-Ruta-Plataforma-PWA-de-Preventa-Log-stica-y-Auditor-a-de-Punto-de-Venta

## Reglas de negocio (Integrante 4)

Las reglas se implementan como funciones puras en `js/negocio/reglas.js` (`self.Reglas`), de modo que la
interfaz sólo las consume y se pueden probar sin DOM ni IndexedDB.

| Regla | Dónde se implementa | Cómo se hace cumplir |
| --- | --- | --- |
| **RN-01** Evidencia de presencia | `Reglas.validarPresencia`, `Reglas.validarPlanB` | Sin coordenadas sólo se acepta el Plan B: justificación de la lista + código de tienda tecleado que coincida con la tienda activa seleccionada. El Plan B se oculta si ya hay una lectura GPS válida. |
| **RN-02** Geocerca | `Reglas.evaluarGeocerca`, `Reglas.validarMotivoFueraRango` | Con `precisionMetros <= 50` se calcula la distancia (Haversine). Más de 150 m → `fuera_rango` y comentario obligatorio (mín. 10 caracteres). Con peor precisión se pide reintentar o usar el Plan B. |
| **RN-03** Precio por volumen | `Reglas.precioAplicado`, `Pedido.fijarCantidad` | `cantidad >= minimoMayoreo` → `precioMayoreo`, si no `precioUnitario`. La interfaz no tiene campo de precio: sólo cantidad. |
| **RN-04** Límite de crédito | `Reglas.validarCredito`, `Pedido.fijarMetodoPago` | La opción "Crédito" se deshabilita si `totalPedido > limiteCredito`; si una partida nueva rebasa el límite, el pago regresa solo a contado. |
| **RN-05** Foto obligatoria | `Reglas.requiereFoto`, `Reglas.validarEvidencia` | Con exhibidor `vacio` o `invadido` no se puede avanzar al cierre sin foto de `camera-helper.js`. |
| **RN-06** Imágenes optimizadas | `camera-helper.js` (Integrante 3) | — |
| **RN-07** Inmutabilidad | `db-helper.js` (Integrante 2) + `js/ui/panel.js` | El panel no muestra acciones para visitas sincronizadas (🔒) y sólo ofrece "Purgar historial sincronizado". |

`Reglas.validarCierre` reúne todas las reglas antes de habilitar el botón **Cerrar visita**.

### Vistas

- `js/ui/visita.js` (`#vista-visita`): asistente Tienda → Presencia → Pedido → Anaquel → Cierre.
  El `idVisita` se genera al elegir la tienda y no cambia, para que los reintentos sean idempotentes.
- `js/ui/panel.js` (`#vista-panel`): indicadores del día (visitas, venta, contado/crédito, geocerca,
  exhibidores con alerta, mantenimiento, cola de sincronización) y bitácora con detalle por visita.
  Se refresca con el evento `visitas-actualizadas` y con los mensajes `SYNC_COMPLETADO` / `VISITA_SINCRONIZADA`.
- Estilos en `css/negocio.css` (debe enlazarse en `index.html`).
