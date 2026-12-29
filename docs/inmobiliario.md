# Inmobiliario

**Dashboard → Inmobiliario** responde qué se cerró, a qué precio, qué propiedad está quieta y qué
renta necesita atención. Usa lo que el CRM ya captura: no agrega tablas ni columnas. Las metas se
guardan en la configuración del negocio (`organization.metadata`).

| Cifra | De dónde sale |
| --- | --- |
| Cierres, vendido y rentado | `closing` vigente con una propiedad (`tipo = inmueble`), por fecha de cierre. La característica «Operación» separa venta de renta |
| Ganancia | Cuentas por cobrar ligadas al cierre. Las de una cotización no cuentan: son la venta completa. Solo con permiso de finanzas |
| Días para cerrar | Mediana entre el alta de la propiedad y su cierre |
| Lista contra cierre | Precio de lista guardado en la negociación contra el monto del cierre, en la misma moneda |
| Precio por m² | Disponibles con superficie, agrupadas por tipo, operación, ciudad y moneda. Terreno usa «Superficie de terreno»; lo demás, la de construcción |
| Conviene revisar su precio | Se aparta 20% o más de la mediana de las demás, con al menos 3 parecidas |
| Sin movimiento | Disponibles con 30 días o más sin negociación ni oportunidad |
| Rentas | `rental_contract` vigente que termina en 60 días o con cobros vencidos |
| Meta del mes | Ventas en pesos del mes en curso contra la meta del equipo o de la persona |
| Lo que viene | Promedio de los 3 últimos meses completos, entre el más bajo y el más alto de 6. Pide 3 meses con cierres |
| Para tus prospectos | Presupuesto, zona, operación y tipo de la ficha contra lo disponible. Lo que contradiga lo pedido se descarta |

## Reglas

- Nunca se suman monedas, ni una venta con una renta mensual.
- Si falta el dato dice «Sin datos», no cero.
- Un asesor ve sus cierres, sus prospectos, y las propiedades suyas o sin asesor. Las metas las cambia administración.
- El embudo, el origen y la primera respuesta ya están en el Dashboard y no se repiten.

## Qué no se trajo de la rama `feat/crm-roadmap`

- **Probabilidad de cierre y valor esperado:** los pesos eran inventados, no aprendidos de cierres
  reales. Un porcentaje así parece un dato y no lo es.
- **Experimentos, versiones de modelos y desviación:** no hay un modelo que vigilar.
- **Cambios de base de datos:** resultado de citas, precio de cierre, zona y superficie ya existen en `main`.
- **Infraestructura paralela:** auditoría, eventos y automatizaciones ya tienen su versión en `main`.

Cuentas en `src/lib/real-estate.ts`, consultas en `src/server/real-estate.ts`. Prueba:
`scripts/e2e-inmobiliario.mjs`.
