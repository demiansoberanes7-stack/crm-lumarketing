# Capacidad máxima del CRM

Prueba del 25 de diciembre de 2026 sobre el commit `4f9a63d`, en una copia aislada con datos ficticios. No se usó producción. En este documento, «instancia» significa un negocio dentro del CRM.

## Resultado

Con el plan gratuito de Supabase caben **unos 3 negocios medianos en uso diario**. El primer límite es el tráfico mensual de la base, no el espacio ni el servidor.

| Recurso | Límite | Uso de un negocio mediano | Caben |
| --- | --- | --- | --- |
| Tráfico de la base | 5 GB al mes (proveedor) | 1.7 GB al mes (estimado) | 3 |
| Espacio de la base | 500 MB (proveedor) | 13 MB por año de datos (medido) | 36 con un año |
| Personas a la vez | 100 con buena velocidad (medido) | 3 (supuesto) | 33 |
| Avisos entrantes | unos 50 por minuto entre todos (medido) | 2,500 al mes (estimado) | Solo limita en picos |

Negocio mediano (supuesto), por año: 1,000 contactos, 800 chats, 12,000 mensajes, 400 tratos, 500 citas, 60 propiedades con 8 fotos y 150 cotizaciones.

El tráfico estimado supone 1,000 mensajes al mes con la Bandeja abierta la mitad del tiempo (1.15 MB cada uno) y 3,960 pantallas de 0.28 MB.

## Equipo de la copia

- CRM: 2 núcleos, 3 GB de memoria y 120 procesos.
- PostgreSQL 16: 1 núcleo, memoria configurada como en producción y `jit` apagado.
- Distancia simulada entre CRM y base: 56 ms de ida y vuelta.
- Datos: 5 negocios de 4 a 64 MB; después, 34 negocios, 459,665 mensajes y 476 MB.

Los límites exactos del plan de Hostinger no están publicados. Su procesador puede ser más lento que el de la copia.

## Carga

Cada usuario abría una pantalla completa cada 10 segundos.

| Usuarios | Pantallas/s | Mediana | Percentil 95 | Errores | Memoria máxima |
| --- | --- | --- | --- | --- | --- |
| 10 | 0.6 | 0.60 s | 1.16 s | 0 | 496 MB |
| 50 | 2.9 | 0.74 s | 1.32 s | 0 | 714 MB |
| 100 | 6.0 | 1.03 s | 1.81 s | 0 | 1,313 MB |
| 200 | 9.5 | 2.15 s | 8.49 s | 0 | 1,330 MB |
| 400 | 8.6 | 13.6 s | 33.9 s | 0 | 1,356 MB |
| 100, base de 476 MB | 6.0 | 0.84 s | 1.32 s | 0 | 1,187 MB |

La primera corrida de 50 usuarios tuvo un corte de conexión reutilizada del cliente de prueba. Se agregó un reintento al cliente.

- Techo: unas 9 pantallas por segundo. Se agotan casi a la vez el núcleo de la base y el hilo principal del CRM.
- 1,000 usuarios sin pausas: sin respuesta cerca de 65 segundos. El proceso no se cerró y se recuperó solo. No se contaron los errores.
- Base apagada 12 segundos: el CRM volvió en unos 3 segundos sin reiniciarse.
- CRM limitado a 1 GB: atendió a 100 usuarios con 739 MB, más lento y sin cerrarse.

## Cuellos de botella

1. **Bandeja completa en cada evento (corregido, REN-03).** Cada mensaje entrante recargaba 2 veces la lista completa: 1,153 KB de salida de la base en un negocio mediano. Ahora la lista llega en páginas de 40 y cada aviso lee solo el chat que cambió: **9 KB**. Abrir la lista bajó de 638 a 17 KB (1,000 chats) y de 2,878 a 22 KB (4,000 chats). Medido en la misma copia.
2. **Cola de avisos en serie.** `inbound-queue.ts` procesa cada aviso en cerca de 1.2 segundos a 56 ms de la base. Cada mensaje enviado puede generar 3 avisos de estado.

## Cuándo crecer

- Las cifras de tráfico de la tabla son anteriores a REN-03. Con ese cambio caben más negocios en los mismos 5 GB; falta confirmarlo con el uso real.
- Contratar Supabase Pro (25 USD al mes, 250 GB de tráfico y 8 GB de disco) al acercarse a 4 GB de tráfico al mes o a 350 MB de base.
- Con Pro, el siguiente límite es el procesador: unas 100 personas activas a la vez.

## Sin medir

IA, envío de campañas, carga de fotos, consumo de otros sitios de la misma cuenta y gráficas reales de Hostinger. Para estas últimas se necesita «Uso de recursos» en hPanel.

## Fuentes de los límites

- [Precios de Supabase](https://supabase.com/pricing)
- [Tráfico de Supabase](https://supabase.com/docs/guides/platform/manage-your-usage/egress)
- [Tamaño de la base](https://supabase.com/docs/guides/platform/database-size)
- [Límites de Hostinger](https://www.hostinger.com/support/6976044-parameters-and-limits-of-hosting-plans-in-hostinger/)
