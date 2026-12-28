# Formularios de Meta en Prospectos

Automatizado: `scripts/e2e-formularios-meta.mjs` (trae su propio Graph simulado).

1. Sin Meta Ads guardado, la tarjeta «Formularios de Meta» explica qué falta.
2. Con el token guardado, elegir página y conjunto de datos y pulsar «Guardar conexión».
3. Quien llenó el formulario está en Prospectos con lada, origen «Anuncio», campaña y nota.
4. Un teléfono que ya existía no se duplica; sin teléfono entra como borrador.
5. Moverlo a una etapa calificada o convertirlo a cliente se reporta una sola vez.
6. Token vencido, conjunto de datos sin acceso y Meta caído: se avisa y se recupera.
