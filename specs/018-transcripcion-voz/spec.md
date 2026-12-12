# B4 — Transcripción de notas de voz

## Decisión

Se aplica D1: el adaptador público usa un endpoint OpenAI-compatible de
`/audio/transcriptions`. `TRANSCRIPTION_PROVIDER=cloud` exige una clave inyectada
por entorno; `self-hosted` no exige secreto. La bandera `TRANSCRIPTION` está
apagada por defecto. La credencial nunca se persiste en claro, se devuelve al
cliente ni se escribe en logs.

## Comportamiento observable

- Una nota `audio/ogg` o `audio/opus` de hasta 16 MiB se descarga y transcribe
  después de `ensureAssetAvailable`, antes de automatizaciones y del agente.
- El texto se guarda en `media_asset.transcript`, aparece debajo del reproductor
  y alimenta las automatizaciones por palabras clave.
- El historial del modelo recibe `[Nota de voz transcrita]` seguido del texto.
- Imagen, video y documento no muestran texto artificial en la bandeja; el
  modelo recibe un marcador interno (`[Adjunto: tipo]`) y no un saludo adicional.
- Proveedor apagado, formato/tamaño inválido o proveedor caído conservan el
  mensaje y el adjunto, omiten transcripción y no bloquean la ingesta.
- El mock de media del entorno de desarrollo puede servir audio para probar el
  camino sin tocar Meta; las rutas mock siguen protegidas por `WA_MOCK_ENABLED`.

## Fuera de alcance

No se añade una cola externa, diarización, traducción, almacenamiento de audio
fuera del volumen local ni transcripción de video/documentos.
