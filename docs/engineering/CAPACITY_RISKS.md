# ENG-01 — Riesgos de capacidad

Registro de riesgos observados en código y en el workbench sintético; no es predicción de incidentes ni promesa de capacidad en producción.

| Riesgo | Evidencia | Implicación / siguiente validación |
|---|---|---|
| Métricas y eventos por proceso | Métricas/SSE/workers viven en `globalThis`, mapas, EventEmitter y timers del proceso. | Reinicio borra histogramas; réplicas no comparten agregados ni suscriptores. No escalar horizontalmente sin diseño aparte. |
| Margen de memoria sin medir a pico | Muestra representativa: cgroup actual 421.5 MB/512 MiB; RSS 391.9 MB, heap 213.5 MB. | Es un instante, no el pico. Repetir más tiempo, capturar máximo cgroup/GC y variar concurrencia antes de dimensionar. |
| Event loop durante carga | p99 88.21 ms y máximo 111.02 ms en el escenario representativo; la muestra ligera anterior registró 1.856 s al inicio frío. | Repetir frío/caliente y ventanas más largas para aislar arranque y tareas de fondo. |
| Round-trip no equivale a CPU SQL | Postgres.js 4.3 separa cola→envío, primer byte y envío→resultado; esto último incluye servidor, red y recepción. | Mantener esa semántica. `pg_stat_statements`/CPU SQL puro requiere extensión/configuración PostgreSQL que no se habilita en ENG-01. |
| Búsqueda de texto de contactos | Con 2,000 filas, `lower(translate(...)) LIKE '%...%'` hizo seq scan/top-N sort; EXPLAIN 11.872 ms. | Riesgo medido al crecer; revisar estrategias/índices solo en fase de optimización con fixture mayor. |
| Pipeline y payload | Con 2,000 leads/contactos y 1,000 conversaciones, EXPLAIN del SELECT principal: 6.512 ms, 6,066 buffer hits; p95 HTTP 245.60 ms. | Diferencia atribuible a otras lecturas, transformación/serialización y transferencia; no imputarla toda a SQL. |
| Subconsultas correlacionadas del inbox | 1,000 conversaciones/5,000 mensajes: dos subplanes recorrieron `message` 1,000 veces cada uno, ~109k buffer hits cada uno; EXPLAIN total 1,243.63 ms; p95 HTTP 694.40 ms. | Principal riesgo SQL observado. Subqueries filtran por `conversation_id` y el índice existente `message_org_conv_idx` empieza por organización; no se usa en ese patrón. No cambiar query/índice en ENG-01. |
| Catálogo ancho y varias consultas | 1,000 productos; EXPLAIN de la lista principal 3.975 ms para 50 resultados, con scan y top-N sort. La ruta además lee imágenes, costes, galería y contactos enlazados; p95 HTTP 78.72 ms. | Medir cada query adicional y payload antes de optimizar agrupación/paginación. |
| Dashboard con caché | CTE de varias tablas, transacción y timeout de 15 s; caché en memoria por proceso de 60 s. | Medir cache miss y hit por separado en un workbench mayor; p95 caliente no representa el peor caso. |
| Polling in-process | Timers y claims viven en Next; workers de proveedores tienen intervalos largos. | La demora depende de cadencia; reinicio/replicas requieren validar coordinación. No cambiar cadencia en ENG-01. |
| Dependencias externas no ejercitadas | El escenario GET no invocó LLM, Graph API ni destinos de webhook. | Proveedores, rate limits y retries pueden dominar flujos reales; medir con mocks y prueba controlada aparte. |
| SSE y almacenamiento | La carga no abrió streams concurrentes ni subió archivos; solo se observó statfs. | Requiere pruebas dedicadas de conexiones, fan-out y cuotas de volumen antes de estimar capacidad. |

## Guardarraíles

- No extrapolar 18.84 solicitudes/s a usuarios reales, réplicas, proveedores externos o datasets mayores.
- Mantener labels agregados; nunca incluir IDs, paths crudos, query strings, tenant/usuario, contenido o parámetros.
- La actualización de Postgres.js a 4.3.0 usa `infer: true` para conservar el modo de parámetros de v3; mantener los gates y la verificación de despliegue antes de integrarla.
- Pool, transacciones, caché, índices, concurrencia, replicación, colas e infraestructura quedan fuera de esta fase.
