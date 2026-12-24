# Crédito y Deudas

`pnpm test:e2e:credito` lo conduce en un celular contra la app real (localhost,
`ALLOW_SIGNUP=true`).

1. **Deudas** (lo que el negocio debe): agregar una deuda en varios pagos y otra
   de un solo pago. Cada una cuenta como vencida o como próxima, nunca en ambas.
2. Registrar un pago: el monto llega escrito, baja el saldo, avanza la fecha y
   queda como gasto en Balance. Un doble toque registra un solo pago.
3. **Crédito** (lo que los clientes deben): agregar pagos mensuales y un cobro
   único sin crédito. Ambos aparecen en la lista y en el total.
4. Registrar un cobro parcial: se aplica al pago pendiente más antiguo.
5. Camino infeliz: faltan datos, pago mayor al saldo y red caída. Lo capturado
   no se pierde.
