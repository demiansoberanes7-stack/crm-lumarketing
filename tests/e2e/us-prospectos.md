# Guion E2E: Prospectos y conversión a cliente

Automatizado en `scripts/e2e-prospectos.mjs` (`pnpm test:e2e:prospectos`, base vacía y `GLOBAL_CHANNEL=on`).

1. Una solicitud del formulario web, otra de la página de un asesor y un mensaje de la Bandeja caen en Prospectos y no en Clientes.
2. Un asesor solo ve los prospectos que tiene asignados.
3. Con los tipos renombrados a «Exclusiva» y «Venta», el botón dice «Convertir a cliente» en la tarjeta y en la ficha. Lo pasa a Clientes con sus notas, sin cambiar su tipo ni su pipeline.
4. Sin conexión, el botón avisa y el prospecto sigue en la lista.
5. Un cliente que repite el formulario o vuelve a escribir sigue en Clientes.
6. Cambiar el tipo o el pipeline no convierte a nadie; «Regresar a Prospectos» deshace la conversión sin tocar el tipo.
7. «Renta» se elige en el desplegable, se renombra en Configuración y tiene su propio pipeline; un mensaje nuevo no la saca de ahí.
8. Alta, importación, exportación y buscador respetan el módulo.

## Formularios web

Automatizado en `scripts/e2e-formularios-web.mjs` (`pnpm test:e2e:formularios-web`, base vacía y `GLOBAL_CHANNEL=on`; `PORTAFOLIO_DIR` apunta a una copia de portafolio-propiedades para llenar su página real).

1. Portafolio, propiedades y asesoría gratuita: cada solicitud crea un prospecto con lo que escribió la persona.
2. Sin la conexión del sitio creada, el portafolio avisa y ofrece WhatsApp; nunca dice «Gracias».
3. La web del asesor y el formulario del plugin de WordPress también caen en Prospectos.
4. Ninguno aparece en Clientes hasta que alguien pulsa «Convertir a cliente».
