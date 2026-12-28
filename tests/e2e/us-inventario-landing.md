# Landing pública del inventario (Inventario › Compartir inventario)

Automatizado: `pnpm test:e2e:inventario-landing` contra la app en localhost, con
`ALLOW_SIGNUP=true`.

1. Con la página apagada, su enlace responde 404.
2. Administración pulsa «Compartir inventario» › «Activar página» y copia el
   enlace. Un asesor solo puede copiarlo; no la enciende ni la apaga.
3. Una visita sin cuenta ve el logo del negocio y su inventario disponible y
   reservado, busca, cambia de página y abre una ficha con sus fotos.
4. No aparece lo vendido, rentado, retirado ni borrador, ni nada de otro negocio.
5. Propietario, asesor, comisión, calle y número, mapa y observaciones internas no
   salen ni en el HTML ni en los datos de la página.
6. Al apagarla, el mismo enlace vuelve a responder 404.
7. En la ficha de una propiedad publicada, «Sitio web» muestra sin capturarlo el
   enlace de esa propiedad con la clave de su asesor asignado: quien lo abre le
   escribe a ese número. Se copia y se abre desde ahí.
8. Lo escrito a mano manda; al borrarlo vuelve el enlace automático. Lo vendido, lo
   no disponible y una página apagada no dan enlace, y la ficha dice por qué.
