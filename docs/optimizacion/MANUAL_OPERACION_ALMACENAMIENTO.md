# Operación

**Ajustes → Rendimiento** (solo quien opera la instancia):

- **Revisar ahora:** recorre el disco. También corre solo a los 3 minutos de arrancar y cada 6 horas.
- **Unir repetidos:** libera espacio sin borrar originales. Si el hosting no admite enlaces duros, no cambia nada.
- **Sin registro que los use:** es un aviso. Para borrar está «Restos de datos», que respalda antes.

## Variables opcionales

`PRODUCT_IMAGE_MAX_BYTES_MB` (ahora 20; antes 5), `ALERT_P95_MS`, `ALERT_5XX_PERCENT`, `ALERT_RSS_MB`, `ALERT_EVENT_LOOP_MS`, `ALERT_HEAP_GROWTH_MB_HOUR`, `PERF_SAMPLE_RATE`. Ver `.env.example`. Las alertas se ven en el panel; no mandan correo.

Guardar originales ocupa más disco que antes. Vigila «Almacenamiento total» las primeras semanas.

## Migración

`0195_stored_files.sql` crea dos tablas vacías, `stored_file` y `file_transfer_daily`. No toca datos existentes.

## Regresar

1. Revierte la propuesta en GitHub y **conserva** `drizzle/0195_stored_files.sql` y su entrada en el journal.
2. Las tablas pueden quedarse: la versión anterior no las usa.
3. `derived/` se puede borrar en cualquier momento.
4. Las fotos subidas entre tanto son originales grandes. La versión anterior las muestra, pero omite en la ficha PDF las que pasen de su límite y no tengan recorte.

## Respaldos

El respaldo del CRM guarda la base, **no los archivos** de `MEDIA_DIR`. Ver [respaldos.md](../respaldos.md).
