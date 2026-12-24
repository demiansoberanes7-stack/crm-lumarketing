# B4 — Transcripción de notas de voz

Guía de operación: [docs/notas-de-voz.md](../../docs/notas-de-voz.md).

## Decisión

El adaptador público usa un endpoint OpenAI-compatible de `/audio/transcriptions`.
`TRANSCRIPTION_PROVIDER=cloud` exige una clave inyectada por entorno;
`self-hosted` no exige secreto. La bandera `TRANSCRIPTION` está apagada por
defecto. La credencial nunca se persiste en claro, se devuelve al cliente ni se
escribe en logs.

**Etapa 1 (2026-12-24)**: la transcripción sale de la ingesta y pasa a una cola
durable propia (`voice_transcription`). Hacerla dentro de la ingesta detenía hasta
90 segundos los mensajes de todos los negocios y no reintentaba. Se suman los
audios de Instagram y Messenger por Zernio.

## Comportamiento observable

- Una nota de WhatsApp, Instagram o Messenger (Zernio) de hasta 25 MiB aparece de
  inmediato en la Bandeja y se transcribe aparte. Se aceptan los formatos que
  reconoce `src/server/voice/audio-format.ts`, por contenido y no por tipo declarado.
- El turno del agente espera a los audios pendientes de su conversación (máximo 5
  minutos) y los contesta juntos con lo escrito.
- El texto se guarda en `media_asset.transcript`; `message.text` lleva la marca que
  leen el modelo y la vista previa (`src/server/voice/notes.ts`).
- Baja confianza, silencio y fallo son estados distintos. Solo un texto confiable
  activa palabras clave, etapas y flujos.
- Los fallos pasajeros se reintentan (4 veces, 2 minutos). Una persona puede
  reintentar después sin que se le vuelva a escribir al cliente.
- Un audio se transcribe una vez aunque el aviso llegue repetido.
- Con la bandera apagada el audio se conserva y se escucha; el agente pide que lo
  escriban.
- Imagen, video y documento no cambian.

## Fuera de alcance

Contestar con voz, límites y métricas por negocio en pantalla, audio de TikTok,
audio de Instagram y Messenger por Meta directo, diarización, traducción y borrado
automático de audios antiguos.
