# 027 — Trazabilidad del anuncio a la venta

**Estado**: programado y probado con simuladores; falta comprobarlo con cuentas reales de Meta Ads y Google Ads.

## Objetivo

Saber, con el dato que lo respalda, qué campaña trajo a cada cliente, cuánto
compró, cuánto se cobró y cuánto costó atenderlo. Sin reconstruir módulos ni
inventar lo que las plataformas no entregan.

## Historias

1. **De Meta a la venta.** Campaña, anuncio, prospecto, conversación,
   oportunidad, cotización, venta y cobro quedan ligados y se ven juntos.
2. **Rentabilidad.** Contratado, cobrado, costo real y estimado por proyecto,
   cliente y servicio, sin sumar dos veces.
3. **Web.** La página de inventario se mide con permiso y la solicitud conserva
   sus UTM y su clic.
4. **Repetidos y fallas.** Un aviso repetido no duplica; una caída de Meta se
   reintenta y se ve.
5. **Negocios separados.** Nadie ve registros ajenos.

## Criterios

- El número de un indicador es igual a la cantidad o suma de los registros que abre.
- Lo desconocido se dice; no se convierte en cero ni en una campaña supuesta.
- Dos fichas nunca se unen solas ni por nombre parecido.
- Un asesor no recibe cobros, inversión ni contactos de otros.
- La migración es repetible y la versión anterior funciona con ella.

## Fuera de alcance

- Subir conversiones a Google Ads: falta la aprobación de Google.
- Identificar a visitantes anónimos.
- Mezclar o borrar fichas repetidas.
