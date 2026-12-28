# 026 — Formularios de Meta en Prospectos

**Estado**: construido; falta probarlo con la cuenta real. **Guía**: [docs/formularios-meta.md](../../docs/formularios-meta.md)

## Historias y criterios

1. **Recibir**: un formulario de campaña llenado aparece en Prospectos sin intervención,
   una sola vez, con sus respuestas y su campaña. Un corte o una caída de Meta no pierde
   a nadie.
2. **Mejorar campañas**: el alta, la calificación y la conversión a cliente se le
   reportan a Meta una vez cada una, sin datos personales.
3. **Entender una falla**: la tarjeta de Ajustes dice qué permiso o activo falta.

## Decisiones

- **Barrido y no webhook**: no obliga a publicar la app de Meta ni a compartir la única
  dirección de `page` con Messenger, y se recupera solo tras una caída.
- **Sin bandera de despliegue**: igual que Meta Ads, existe pero no hace nada hasta que
  el propietario lo conecta; desconectarlo lo apaga.
- **Un token**: el de la tarjeta de Meta Ads.
- **Solo el número de envío de Meta** en el avance: es el identificador de mayor
  prioridad y evita mandar correo o teléfono.
