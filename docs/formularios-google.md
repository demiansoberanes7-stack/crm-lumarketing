# Formularios de Google Ads

Quien llena un formulario de clientes potenciales de Google entra a Prospectos con sus
respuestas, su prioridad y su asesor, igual que los de Meta.

## Conectarlo

1. Ajustes, Conexiones, Marketing: **Conectar formularios de Google** (solo el propietario).
2. Copia la URL y la clave. La clave se muestra una sola vez.
3. En Google Ads abre el formulario, busca la integración con webhook y pega ambas.
4. Envía datos de prueba desde Google. La tarjeta muestra la fecha de la prueba; la prueba
   no crea prospectos.

## Qué hace

- Google entrega en `POST /api/webhooks/google-leads/{negocio}` con la clave en
  `google_key` ([guía oficial](https://developers.google.com/google-ads/webhook/docs/implementation)).
- Responde 200 `{}` si lo recibió, 4XX si no debe reintentar y 5XX si debe hacerlo.
- Un `lead_id` repetido no se registra dos veces. Un teléfono conocido suma la nota y no
  cambia de datos ni de asesor.
- La clave se guarda cifrada. Crear otra invalida la anterior.
- Guarda los números de campaña, grupo y anuncio, y el `gclid`, para seguirlo hasta la
  venta ([trazabilidad.md](trazabilidad.md)).

## Límites

- Google manda el número de la campaña, no su nombre. El nombre y la inversión aparecen
  al leer la cuenta de Google Ads; sin ella no hay costo por prospecto.
- Probado con la forma que documenta Google, no con una cuenta real.

Recorrido: `pnpm test:e2e:google-formularios`.
