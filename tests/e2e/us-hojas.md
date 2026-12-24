# Hojas de cálculo

Automatizado en `scripts/e2e-hojas.mjs` (`pnpm test:e2e:hojas`, app en localhost con `ALLOW_SIGNUP=true`). Repetirlo muchas veces seguidas agota el límite de altas por IP.

1. **Plantillas y captura** (menú Hojas de cálculo → Nueva hoja): siete plantillas sin datos. Fórmulas en español, montos con formato, listas, calendario y resumen entre hojas. Se guarda solo.
2. **Edición**: insertar filas, deshacer y rehacer mueven las fórmulas de todas las hojas; copiar, pegar desde Excel, arrastrar la esquina, ordenar, filtrar, formato, comentarios y títulos de columna.
3. **Archivos**: baja a Excel con fórmulas vivas y a CSV; importa Excel (valores) y CSV.
4. **Equipo**: privado, el equipo ve o el equipo edita. Un asesor no alcanza lo privado de otros; otro negocio, nada.
5. **Camino infeliz**: dos personas guardando a la vez, sin red, Excel dañado, referencia circular y contenido con HTML o código, que nunca se ejecuta.
