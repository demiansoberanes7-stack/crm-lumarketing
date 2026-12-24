# Volantes

Automatizado en `scripts/e2e-volantes.mjs` (`pnpm test:e2e:volantes`, app en localhost con `ALLOW_SIGNUP=true`).

1. **De una propiedad** (Inventario → Descargar → Volante publicitario): se llena con los datos, las fotos y el asesor de la ficha. Al elegir otro asesor cambian nombre, teléfono y correo. Lo escrito a mano se guarda en la propiedad; lo demás sigue al inventario.
2. **Plantillas**: guardan marca, leyenda, colores, etiqueta de precio y QR. Solo quien la creó o administración la cambia; administración elige la predeterminada.
3. **Diseño libre** (menú Volantes): todos los textos y colores se escriben, una foto por volante y QR al WhatsApp capturado. Un asesor solo ve los suyos.
4. **Camino infeliz**: archivo que no es foto, texto que no cabe, propiedad ajena y cierre con cambios sin guardar.
