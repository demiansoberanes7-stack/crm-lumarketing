# Guion E2E: Prospectos y conversión a cliente

Automatizado en `scripts/e2e-prospectos.mjs` (`pnpm test:e2e:prospectos`, base vacía y `GLOBAL_CHANNEL=on`).

1. Una solicitud del formulario web, otra de la página de un asesor y un mensaje de la Bandeja caen en Prospectos y no en Clientes.
2. Un asesor solo ve los prospectos que tiene asignados.
3. «Convertir en cliente», en la tarjeta y en la ficha, lo pasa a Clientes con sus notas y mueve su oportunidad al pipeline Clientes.
4. Sin conexión, el botón avisa y el prospecto sigue en la lista.
5. Un cliente que repite el formulario o vuelve a escribir sigue en Clientes.
6. Entrar al pipeline Clientes convierte; editar el tipo de contacto permite regresar.
7. Alta, importación, exportación y buscador respetan el módulo.
