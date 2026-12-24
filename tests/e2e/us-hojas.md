# Hojas de cálculo

Automatizado en `scripts/e2e-hojas.mjs` (`pnpm test:e2e:hojas`, app en localhost con `ALLOW_SIGNUP=true`). Repetirlo muchas veces seguidas agota el límite de altas por IP.

1. **Plantillas y captura** (menú Hojas de cálculo → Nueva hoja): siete plantillas sin datos. Fórmulas en español, montos con formato, listas, calendario y resumen entre hojas. Se guarda solo.
2. **Edición**: insertar filas, deshacer y rehacer mueven las fórmulas de todas las hojas; copiar, pegar desde Excel, arrastrar la esquina, ordenar, filtrar, formato, comentarios y títulos de columna.
3. **Archivos**: baja a Excel con fórmulas vivas y a CSV; importa Excel (valores) y CSV.
4. **Equipo**: privado, el equipo ve o el equipo edita. Un asesor no alcanza lo privado de otros; otro negocio, nada.
5. **Camino infeliz**: dos personas guardando a la vez, sin red, Excel dañado, referencia circular y contenido con HTML o código, que nunca se ejecuta.

## En el teléfono (automatizado con gestos reales)

1. Deslizar recorre solo la hoja: el encabezado, la barra de escritura y las pestañas no se mueven, tampoco al llegar al borde, y no cambia la celda elegida ni sale el teclado.
2. Tocar una celda la elige; tocarla otra vez lleva a la barra de abajo. Con el teclado abierto se ven la barra y la celda. «Siguiente» guarda y baja; tocar otra celda guarda en la anterior; «Listo» cierra.
3. Una columna más ancha que la pantalla se encoge y su texto baja de renglón, sin cambiar el ancho guardado. Las columnas fijas se respetan mientras dejen ver el resto.
4. «Formato» abre todas las herramientas sin barra deslizable; buscar, descargar y compartir están en «Más opciones».

Queda fuera de lo automatizado el teclado real del iPhone: aquí solo se simulan sus medidas.
