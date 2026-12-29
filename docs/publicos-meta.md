# Públicos de Meta

Un segmento del CRM se vuelve un público personalizado en Meta para mostrarle anuncios a esa
gente. Solo entra quien dio un permiso aparte para anuncios.

## Encenderlo

1. Ajustes, Equipo y permisos, Reparto de prospectos: **Preguntar si acepta ver tus anuncios**.
   La casilla de la página pública es opcional y sale sin marcar.
2. Quien ya aceptó por otro medio se registra en Consentimientos, eligiendo «Anuncios en
   Facebook e Instagram». El permiso de WhatsApp no cuenta para esto.
3. Guarda el segmento en Segmentos.
4. Ajustes, Marketing, **Públicos de Meta** (solo el propietario): elige el segmento y créalo.

El token de Meta Ads necesita `ads_management`, y la cuenta publicitaria debe pertenecer a un
negocio y haber aceptado las condiciones de públicos personalizados.

## Qué hace

- Manda teléfono y correo en SHA-256 ([guía oficial](https://developers.facebook.com/docs/marketing-api/audiences/guides/custom-audiences)).
  Nunca nombres, presupuesto, crédito ni notas.
- Cada hora suma a los nuevos y retira a quien ya no está en el segmento, se archivó o retiró su
  permiso. Retirar el permiso dispara la salida en ese momento.
- El permiso es un evento `anuncios_meta` en `contact_consent_event`: manda el último.
- La lista de lo enviado se guarda cifrada en `integration`. No hay tablas ni variables nuevas.
- Borrar el segmento vacía el público. **Quitar** lo borra también en Meta.

## Límites

- Meta tarda hasta un día en aplicar cambios y puede no entregar a públicos muy pequeños.
- Hasta 20,000 personas por público.
- Los anuncios de vivienda hacia Estados Unidos, Canadá o Europa entran en una categoría
  especial de Meta con reglas propias para los públicos.
- Cambiar de cuenta publicitaria o quitar el token deja el público anterior en Meta: quítalo antes.
- Probado con un Graph simulado, no con una cuenta real.

Recorrido: `pnpm test:e2e:publicos-meta`.
