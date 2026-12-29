# Formularios de Meta (Lead Ads) en Prospectos

Quien llena un formulario instantáneo de una campaña de Facebook o Instagram entra
solo a Prospectos, y el CRM le cuenta a Meta quién avanzó para que su IA busque gente
parecida a la que sí compra. Se configura en **Ajustes → Marketing**; sin configurar,
no hace nada. No necesita variables de entorno.

## Conectar

1. **Crea o renueva el token** en Meta: Configuración del negocio → Usuarios del
   sistema → tu usuario → Generar token. Permisos:
   `ads_read`, `ads_management`, `leads_retrieval`, `pages_show_list`,
   `pages_read_engagement` y `pages_manage_ads`. Es el mismo token de las métricas.
2. **Asigna activos** a ese usuario del sistema: la página de Facebook, la cuenta
   publicitaria y el conjunto de datos (antes píxel).
3. **Acceso a clientes potenciales**: si el negocio lo restringe (Configuración del
   negocio → Integraciones → Acceso a clientes potenciales), agrega al usuario del
   sistema y a la app. Es la causa más común de «Meta no deja leer los formularios».
4. En el CRM, guarda el token y la cuenta en la tarjeta **Meta Ads** y pulsa
   **Conectar formularios** en la tarjeta de abajo.

Para probar, usa la [herramienta de pruebas de Meta](https://developers.facebook.com/tools/lead-ads-testing):
entra como «Prueba de Meta» y no se le reporta de regreso.

## Qué entra

- El CRM revisa cada 2 minutos. Si estuvo apagado, recoge lo atrasado.
- Con teléfono: prospecto en la primera etapa del Pipeline, origen «Anuncio», correo,
  campaña y formulario en su ficha y todas sus respuestas en una nota.
- Lo que contestó sobre comprar o rentar, tipo, presupuesto, zona, recámaras, pago,
  crédito y plazo se guarda también como dato en la ficha, si la pregunta se reconoce.
- Con el [reparto](reparto-prospectos.md) encendido, llega con asesor.
- Teléfono que ya existe: no se duplica ni cambian sus datos; suma la nota y reabre su
  oportunidad.
- Se guardan los números de campaña, conjunto, anuncio, formulario y prospecto en Meta.
  Con ellos se sigue hasta la venta ([trazabilidad.md](trazabilidad.md)).
- Sin teléfono: entra como borrador, sin oportunidad, hasta que se complete.

## Qué se le envía a Meta

Solo si se elige un conjunto de datos. Por cada avance viaja el número con el que Meta
identifica el envío, el nombre de la etapa y la fecha. **No** viajan nombre, teléfono,
correo, respuestas ni montos.

| Evento | Cuándo |
|---|---|
| `Prospecto nuevo` | Entra al CRM |
| `Prospecto calificado` | Llega a la etapa calificada de su pipeline o a una posterior |
| `Cliente` | Etapa ganada o «Convertir a cliente» |

Cada uno se envía una vez. Si Meta no responde se reintenta hasta 7 días, que es lo que
Meta acepta. No cambies estos nombres: para Meta serían etapas nuevas.

## Usarlo en las campañas

En Administrador de eventos → el conjunto de datos, configura el embudo con esas tres
etapas. En campañas de clientes potenciales con formulario instantáneo, elige el
objetivo de rendimiento de **clientes potenciales de conversión** cuando Meta lo
ofrezca. Meta pide al menos 7 días de datos, dos etapas o más, y que la etapa elegida
ocurra antes de 28 días y en 1 % a 40 % de los prospectos: en inmobiliaria suele
convenir `Prospecto calificado`, no `Cliente`.
([requisitos](https://developers.facebook.com/documentation/ads-commerce/conversions-api/conversion-leads-integration/faq))

## Código

`src/server/meta-leads/` (`graph` lectura, `sync` alta, `events` avance, `worker`
barrido) · `src/lib/meta-form-lead.ts` (respuestas) · tablas `meta_form_lead` y
`meta_lead_event`. Las respuestas se borran de `meta_form_lead` al dar de alta el
prospecto. Es independiente de `ATRIBUCION`, que cubre los anuncios que abren WhatsApp.
Recorrido: `scripts/e2e-formularios-meta.mjs`.
