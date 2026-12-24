# Web del asesor (Ajustes › Vinculación web)

Automatizado: `pnpm test:e2e:web-asesor` (no necesita la app ni la base).

1. Abrir la web publicada, entrar a una propiedad y volver con el nombre del
   asesor o con «Inicio»: vuelven su foto, su logotipo y sus propiedades.
2. El botón de WhatsApp abre WhatsApp: usa el número del portal o, si no hay,
   el teléfono del asesor. Sin ninguno de los dos, no aparece.
3. Facebook, Instagram y TikTok solo aparecen si su enlace es de esa red.
   Ajustes avisa al capturar uno que no lo es.
4. Camino infeliz: si una foto, el logotipo o el catálogo no cargan, se ve la
   imagen de respaldo y nunca el icono de imagen rota.
