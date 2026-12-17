# ENG-01 — Línea base de confiabilidad

## Alcance y entornos

Todas las mediciones se hicieron el 2026-12-17 en staging local aislado; no se llamó a producción ni a proveedores externos. La app Next.js de producción corrió en Docker sobre Node 22 con **512 MiB de memoria** y **1.5 GiB de swap**. La primera muestra fue ligera; la segunda usó un DB nuevo/efímero con datos sintéticos de volumen conocido.

El ejecutor `scripts/eng01-load.mjs` limita destino y origen a loopback, autentica un operador sintético, consume el cuerpo de cada respuesta y obtiene un snapshot antes/después para estimar deltas de latencia DB. La base `eng01_workbench_20261217` se creó dentro del PostgreSQL de pruebas y se eliminó después; los otros DB/volúmenes preexistentes quedaron intactos.

## Muestra ligera inicial

30 contactos borrador; 120 GET (20 por grupo); concurrencia 5; 0 respuestas HTTP no exitosas; 108.51 solicitudes/s. Pool PostgreSQL: 4 sesiones visibles, 0 lock waiters. RSS 419,905,536 B, heap 265,162,224 B, memoria cgroup actual 383,680,512/536,870,912 B (71.5%); event loop p99 49.84 ms, máximo 1,855.98 ms con solo 18 s de uptime. Outbox procesó 30 eventos. Valores de una muestra breve, no SLO.

| Grupo | p50 | p95 | p99 | máximo |
|---|---:|---:|---:|---:|
| salud | 15.54 ms | 86.30 ms | 103.73 ms | 103.73 ms |
| contactos | 59.57 ms | 193.23 ms | 199.72 ms | 199.72 ms |
| pipeline | 70.36 ms | 117.15 ms | 119.52 ms | 119.52 ms |
| catálogo | 19.12 ms | 101.16 ms | 101.22 ms | 101.22 ms |
| dashboard | 19.25 ms | 26.25 ms | 29.70 ms | 29.70 ms |
| conversaciones | 32.46 ms | 46.10 ms | 49.16 ms | 49.16 ms |

Esta muestra calentó las rutas antes de medir; el dashboard tiene una caché por proceso de 60 s y su cifra es principalmente de lectura caliente.

## Muestra representativa: tenant sintético

Se insertaron en la base efímera 2,000 contactos no borrador, 2,000 leads, 1,000 conversaciones, 5,000 mensajes y 1,000 productos; después se ejecutó `ANALYZE`. El runner midió 120 GET, 20 por grupo, concurrencia 3, completando cuerpo/transferencia, con 0 errores HTTP.

| Medida | Resultado |
|---|---:|
| Tiempo / throughput | 6,369.33 ms / 18.84 solicitudes/s |
| RSS / heap usado | 391,913,472 B / 213,496,624 B |
| cgroup actual / límite | 421,482,496 B / 536,870,912 B (78.3%) |
| event loop | p95 45.74 ms; p99 88.21 ms; máximo 111.02 ms |
| PostgreSQL | 4 sesiones visibles, 0 lock waiters, `deadlocksTotal=0` |
| pool postgres.js | 5 conexiones; 3 idle, 1 leased durante el snapshot; 0 esperando |

| Grupo | p50 | p95 | p99 | máximo |
|---|---:|---:|---:|---:|
| salud | 6.09 ms | 7.87 ms | 8.77 ms | 8.77 ms |
| contactos | 45.45 ms | 71.84 ms | 89.94 ms | 89.94 ms |
| pipeline | 179.52 ms | 245.60 ms | 258.88 ms | 258.88 ms |
| catálogo | 19.19 ms | 78.72 ms | 81.01 ms | 81.01 ms |
| dashboard | 10.15 ms | 13.54 ms | 15.05 ms | 15.05 ms |
| conversaciones | 658.58 ms | 694.40 ms | 697.78 ms | 697.78 ms |

### Tiempos DB observados durante esa carga

El delta se calcula entre snapshots justo antes y después de las 120 solicitudes. Incluye llamadas DB del propio snapshot y workers que corrieron durante la ventana; no se asocia a un identificador de query o request.

| Métrica del driver | Muestras | media | p95 acotado por bucket | máximo acotado por bucket |
|---|---:|---:|---:|---:|
| SELECT, espera cola→envío (pool/scheduler) | 853 | 0.038 ms | ≤0.1 ms | ≤5 ms |
| SELECT, round-trip envío→resultado completo | 853 | 19.532 ms | ≤100 ms | ≤1,000 ms |
| SELECT, envío→primer byte | 853 | 3.129 ms | ≤25 ms | ≤250 ms |
| SELECT, primer byte→resultado completo | 853 | 16.403 ms | ≤25 ms | ≤1,000 ms |

También se observaron 40 INSERT en la ventana, media de espera 0.013 ms y round-trip medio de 1.05 ms. Las tasas y percentiles son histogramas de buckets; p95/p99 reflejan el extremo superior del bucket, no un valor exacto. El max por bucket es conservador. `sent→complete` incluye procesamiento PostgreSQL, red, lectura y parseo del resultado; no es tiempo de CPU exclusivo del motor. `queued→sent` refleja espera del driver/cola antes del envío.

Postgres.js se actualizó de 3.4.9 a 4.3.0 para usar los canales públicos de tracing y pool. `src/lib/db/index.ts` fija `infer: true`, que conserva la inferencia cliente de parámetros de v3, además del pool máximo existente de 5.

## EXPLAIN (ANALYZE, BUFFERS) y cuellos observados

Planes ejecutados sobre SELECT solamente, en el workbench sintético; se eliminaron los datos junto con la base. No se devolvieron filas de negocio.

1. **Conversaciones — principal cuello confirmado en este fixture.** El listado tiene dos subconsultas correlacionadas a `message` por cada conversación (preview y último inbound). Para 1,000 conversaciones/5,000 mensajes, ambas hicieron `Seq Scan` 1,000 veces; cada una descartó aproximadamente 4,995 filas por iteración y acumuló cerca de 109,000 shared-buffer hits. El plan completo devolvió 1,000 filas, incluyó sort/JIT y reportó 1,243.63 ms de ejecución. El índice disponible es org-first (`message_org_conv_idx`), mientras las subconsultas filtran por conversación sin `organization_id`; no lo aprovecha. La ruta tuvo p95 cliente 694.40 ms. Evidencia: `src/server/inbox/queries.ts:12-21,34-73`.
2. **Pipeline — latencia de aplicación/serialización destacada.** El board produjo 2,000 filas, utilizó 6,066 buffer hits, hizo búsquedas PK de contacto por lead y ordenó por posición; EXPLAIN de ese SELECT reportó 6.512 ms. La ruta completa alcanzó p95 245.60 ms, lo que indica que no debe atribuirse todo a ejecución SQL; incluye más lecturas, permisos y armado/transferencia de DTO. Evidencia: `src/app/api/pipeline/board/route.ts:15-70`.
3. **Contactos — filtros por texto sin índice funcional.** El listado base sobre 2,000 filas hizo seq scan + top-N sort, 47 buffer hits y 1.660 ms. El filtro substring normalizado `lower(translate(...)) LIKE '%eng01 synthetic contact%'` también hizo seq scan/sort y tomó 11.872 ms; un B-tree ordinario no cubre ese patrón. Ruta completa p95 71.84 ms. Evidencia: `src/modules/contacts/infrastructure/contact-query-repository.ts:47-151`.

**Catálogo, foco cercano:** con 1,000 productos, EXPLAIN mostró seq scan + top-N sort, 150 buffer hits, planificación 1.891 ms y ejecución 3.975 ms para 50 resultados. El endpoint agrupa lecturas de imagen/coste/galería/contactos y su p95 cliente fue 78.72 ms.

No se aplicaron índices, cambios de query ni optimizaciones en ENG-01: el objetivo era medir antes de modificar reglas o planes de acceso.

## Instrumentación, interpretación y límites

- Postgres.js publica canales `tracing:postgres:query:asyncEnd` y `postgres:pool`; la implementación guarda solo comando allowlisted, duración, outcome y contadores. No persiste SQL, parámetros, nombre de DB, host, usuario ni valores del evento.
- `db_pool_wait_ms` mide cola del cliente hasta envío; `db_query_round_trip_ms` mide envío a resultado completo; `db_first_byte_ms` separa primer byte; `db_result_transfer_ms` mide primer byte a resultado completo. El motor no expone aquí CPU/ejecución SQL pura por consulta.
- Las métricas son agregadas, en memoria y por proceso. Se reinician al reiniciar; no hay consolidación entre réplicas.
- La primera muestra incluyó un pico de event loop máximo de arranque; la segunda muestra ya estaba más caliente, pero no reemplaza carga normal/pico ni producción.
- `deadlocksTotal` es el contador de `pg_stat_database` desde el último reset; no es una tasa.
- Los resultados representan un tenant sintético de 2,000 contactos/leads, no cargas extremas, proveedores externos, concurrencia SSE alta ni un tenant real.

## Reproducción

Solo en una DB local desechable, poblarla con los mismos tamaños sintéticos y correr `ANALYZE`. Ejemplo del runner:

```bash
ENG01_ITERATIONS=20 ENG01_CONCURRENCY=3 ENG01_CONTACTS=0 ENG01_ALL_CONTACTS=true node scripts/eng01-load.mjs
```

El ejecutor permite solo loopback. La medición representativa usó base nueva, usuario de prueba sintético y contenedor con 512 MiB/1.5 GiB; borrar la DB y detener el contenedor efímero al concluir. No apuntar el runner ni EXPLAIN a producción.
