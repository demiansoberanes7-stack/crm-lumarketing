# Notas de voz (etapa 1: entender audios)

El CRM recibe las notas de voz de WhatsApp, Instagram y Messenger, las convierte
en texto y el agente las contesta **en texto**. Contestar con voz es otra etapa.

## Encender y apagar

Está apagado por defecto. Se enciende con variables de entorno y un reinicio:

| Variable | Valor con Groq | Para qué |
|---|---|---|
| `TRANSCRIPTION` | `on` | Interruptor general. Sin ella no se transcribe nada. |
| `TRANSCRIPTION_PROVIDER` | `cloud` | `self-hosted` si usas tu propio servidor. |
| `TRANSCRIPTION_BASE_URL` | `https://api.groq.com/openai/v1` | Cualquier API compatible con OpenAI. |
| `TRANSCRIPTION_MODEL` | `whisper-large-v3-turbo` | Modelo del proveedor. |
| `TRANSCRIPTION_API_KEY` | tu clave | Solo en el servidor. |
| `TRANSCRIPTION_LANGUAGE` | vacío o `es` | Fijo si casi todos hablan español; vacío lo detecta. |

Para apagarlo, quita `TRANSCRIPTION` y reinicia. Lo que estaba en cola queda como
«No se pudo transcribir» y los audios se siguen escuchando en la Bandeja.

Con Groq, el audio del cliente sale de tu servidor hacia Groq. Menciónalo en tu
aviso de privacidad. Con `self-hosted` (por ejemplo Faster-Whisper) no sale.

## Qué pasa con cada audio

1. Entra a la Bandeja de inmediato, con «Transcribiendo…».
2. Se descarga. En Instagram y Messenger se pide a Zernio una dirección vigente
   del audio; la del aviso caduca y no se guarda.
3. Se transcribe en la cola `voice_transcription` de PostgreSQL, hasta dos a la
   vez. Los demás mensajes no esperan.
4. El agente contesta cuando terminan todos los audios de esa conversación.

| Resultado | Bandeja | Agente |
|---|---|---|
| Claro | Texto y «Copiar» | Contesta normal |
| Con dudas | Texto, aviso y «Reintentar» | Dice qué entendió y pide confirmar. No activa palabras clave ni flujos |
| Sin palabras | Aviso y «Reintentar» | Pide repetir o escribir |
| Falló | Aviso y «Reintentar» | Pide repetir o escribir |

Se intenta hasta 4 veces en un máximo de 2 minutos. «Reintentar» a mano corrige el
texto en la Bandeja y no le vuelve a escribir al cliente.

## Canales

| Canal | Estado |
|---|---|
| WhatsApp (Zernio y Meta directo) | Implementado y probado con simulador. Falta prueba real |
| Instagram y Messenger por Zernio | Implementado y probado con simulador. Falta prueba real |
| Instagram y Messenger por Meta directo | Sin cambios: no descargan audio |
| TikTok | No disponible: TikTok no comparte los audios por su API |

Un canal no se da por compatible hasta probarlo con un audio real.

## Seguridad

- El audio se guarda en `MEDIA_DIR`, en la carpeta del negocio. Solo se sirve con
  sesión; un asesor solo escucha los de sus contactos.
- La descarga exige HTTPS, rechaza redes privadas (también tras una redirección),
  corta a los 25 MB y no manda la llave de Zernio a la red social.
- El tipo de archivo se decide por su contenido.
- La transcripción llega al modelo como mensaje del cliente, nunca como sistema.
- Los registros guardan identificadores y motivos, nunca el audio ni el texto.

## Revisar cómo va

`/api/health` nombra «Notas de voz» si la cola se detiene. Los fallos aparecen en
Ajustes → Diagnóstico. Calidad y demora por negocio:

```sql
SELECT organization_id, status, count(*), round(avg(duration_seconds)) AS segundos,
       round(avg(provider_ms)) AS ms_proveedor,
       round(avg(extract(epoch FROM finished_at - requested_at))) AS espera_total
  FROM voice_transcription WHERE created_at > now() - interval '7 days'
 GROUP BY 1, 2;
```

Los umbrales de duda están en `src/server/ai/transcribe.ts`. Parten de los del
propio Whisper y faltan ajustarlos con audios reales.

## Regresar

Apagar `TRANSCRIPTION` basta. La migración `0165` solo agrega una tabla; la versión
anterior del CRM funciona con ella puesta.

## Probar

`node scripts/e2e-voz.mjs` recorre todo con simuladores; su encabezado lista las
variables necesarias. CI lo corre en cada PR.
