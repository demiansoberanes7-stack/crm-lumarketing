"use client";

import { VoiceBars } from "@/components/effects/parts";
import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Send, Square, Trash2 } from "lucide-react";
import { encodeWav, webmOpusToOgg } from "@/lib/voice-note/encode";

/** Cinco minutos de WAV pesan unos 10 MB, dentro del límite de todas las redes. */
const MAX_MS = 5 * 60_000;
const MIN_MS = 700;
const WAV_RATE = 16_000;

type Stage = "starting" | "recording" | "converting" | "ready" | "sending" | "failed";

function microphoneError(error: unknown): string {
  const name = error instanceof Error ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "El navegador no tiene permiso para usar el micrófono. Actívalo en los permisos de este sitio y vuelve a intentar.";
  }
  if (name === "NotFoundError") return "No se encontró un micrófono en este equipo.";
  if (name === "NotReadableError") return "Otra aplicación está usando el micrófono. Ciérrala y vuelve a intentar.";
  return "Este navegador no puede grabar audio.";
}

/** Deja la grabación en el formato que acepta el canal. */
async function convert(blob: Blob, channel: string): Promise<File> {
  const data = await blob.arrayBuffer();
  const type = blob.type.split(";")[0]!;
  if (channel === "whatsapp") {
    if (type === "audio/webm") return new File([webmOpusToOgg(new Uint8Array(data))], "nota-de-voz.ogg", { type: "audio/ogg" });
    // Firefox ya graba OGG; un Safari anterior entrega M4A y llega como audio común.
    return new File([data], type === "audio/ogg" ? "nota-de-voz.ogg" : "nota-de-voz.m4a", { type });
  }
  const audio = await new OfflineAudioContext(1, 1, WAV_RATE).decodeAudioData(data);
  const mono = audio.getChannelData(0).slice();
  for (let channelIndex = 1; channelIndex < audio.numberOfChannels; channelIndex++) {
    audio.getChannelData(channelIndex).forEach((value, i) => { mono[i]! += value; });
  }
  if (audio.numberOfChannels > 1) mono.forEach((value, i) => { mono[i] = value / audio.numberOfChannels; });
  return new File([encodeWav(mono, audio.sampleRate)], "nota-de-voz.wav", { type: "audio/wav" });
}

const clock = (ms: number) => {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

/**
 * Graba, deja escuchar y envía una nota de voz. Empieza a grabar al montarse
 * (quien lo abre acaba de pulsar el micrófono) y suelta el micrófono al
 * desmontarse, también si se cambia de conversación a media grabación.
 */
export function VoiceRecorder({
  channel,
  onSend,
  onClose,
}: {
  channel: string;
  /** Devuelve el motivo si no se pudo enviar. */
  onSend: (file: File) => Promise<string | null>;
  onClose: () => void;
}) {
  const [stage, setStage] = useState<Stage>("starting");
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [listening, setListening] = useState<MediaStream | null>(null);
  const [note, setNote] = useState<{ file: File; url: string } | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const sendWhenReady = useRef(false);

  const send = useCallback(async (file: File) => {
    setStage("sending");
    setError(null);
    const problem = await onSend(file).catch(() => "No se pudo enviar. Revisa tu conexión y el hilo antes de reintentar.");
    if (!problem) return onClose();
    // La grabación se conserva para no tener que repetirla.
    setError(problem);
    setStage("ready");
  }, [onSend, onClose]);
  const sendRef = useRef(send);
  sendRef.current = send;

  useEffect(() => {
    let gone = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    const release = () => {
      clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };

    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
        });
        if (gone) return release();
        const opus = ["audio/ogg;codecs=opus", "audio/webm;codecs=opus"].find((type) => MediaRecorder.isTypeSupported(type));
        const recorder = new MediaRecorder(stream, {
          audioBitsPerSecond: channel === "whatsapp" ? 24_000 : 64_000,
          ...(channel === "whatsapp" && opus ? { mimeType: opus } : {}),
        });
        const chunks: Blob[] = [];
        let startedAt = 0;
        recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
        recorder.onstart = () => {
          startedAt = Date.now();
          setStage("recording");
          setListening(stream);
          timer = setInterval(() => {
            setElapsed(Date.now() - startedAt);
            if (Date.now() - startedAt >= MAX_MS && recorder.state === "recording") recorder.stop();
          }, 200);
        };
        recorder.onstop = () => {
          release();
          if (gone) return;
          setListening(null);
          if (Date.now() - startedAt < MIN_MS) {
            setError("La grabación quedó muy corta.");
            setStage("failed");
            return;
          }
          setStage("converting");
          convert(new Blob(chunks, { type: recorder.mimeType }), channel).then(
            (file) => {
              if (gone) return;
              setNote({ file, url: URL.createObjectURL(file) });
              setStage("ready");
              if (sendWhenReady.current) void sendRef.current(file);
            },
            () => {
              if (gone) return;
              setError("No se pudo preparar la grabación. Vuelve a intentar.");
              setStage("failed");
            }
          );
        };
        recorderRef.current = recorder;
        recorder.start();
      } catch (cause) {
        release();
        if (gone) return;
        setError(microphoneError(cause));
        setStage("failed");
      }
    })();

    return () => {
      gone = true;
      if (recorderRef.current?.state === "recording") recorderRef.current.stop();
      release();
    };
  }, [channel]);

  useEffect(() => () => { if (note) URL.revokeObjectURL(note.url); }, [note]);

  const stop = (thenSend: boolean) => {
    sendWhenReady.current = thenSend;
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  };
  const busy = stage === "converting" || stage === "sending" || stage === "starting";

  return (
    <div>
      <div
        role="group"
        aria-label="Nota de voz"
        className="flex min-h-[46px] items-center gap-1 rounded-[23px] border border-border-strong bg-background p-0.5 shadow-sm sm:gap-2 sm:px-1.5 sm:py-1.5"
      >
        <button
          type="button"
          onClick={onClose}
          disabled={stage === "sending"}
          aria-label="Descartar nota de voz"
          title="Descartar"
          className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-text-3 transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-40"
        >
          <Trash2 className="h-[18px] w-[18px]" strokeWidth={1.7} />
        </button>
        <div className="flex min-w-0 flex-1 items-center gap-2 text-sm">
          {stage === "recording" && (
            <>
              <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-destructive motion-reduce:animate-none" />
              <span className="truncate">Grabando</span>
              <span className="font-mono text-xs tabular-nums text-text-3">{clock(elapsed)} / {clock(MAX_MS)}</span>
              <VoiceBars stream={listening} />
            </>
          )}
          {busy && (
            <span role="status" className="flex items-center gap-2 text-text-3">
              <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
              {stage === "starting" ? "Abriendo el micrófono…" : stage === "sending" ? "Enviando…" : "Preparando…"}
            </span>
          )}
          {stage === "ready" && note && <audio controls src={note.url} className="h-10 w-full min-w-0" />}
          {stage === "failed" && <span className="text-text-3">No hay grabación</span>}
        </div>
        {stage === "recording" && (
          <button
            type="button"
            onClick={() => stop(false)}
            aria-label="Detener y escuchar"
            title="Detener y escuchar"
            className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-text-2 transition-colors hover:bg-secondary"
          >
            <Square className="h-4 w-4 fill-current" strokeWidth={1.7} />
          </button>
        )}
        <button
          type="button"
          onClick={() => (stage === "recording" ? stop(true) : note && void send(note.file))}
          disabled={stage !== "recording" && stage !== "ready"}
          aria-label="Enviar nota de voz"
          title="Enviar nota de voz"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand text-brand-fg transition-[opacity,background-color] hover:bg-brand-hover disabled:opacity-40"
        >
          <Send className="h-4 w-4" strokeWidth={1.7} />
        </button>
      </div>
      {error && <p role="alert" className="mt-1.5 text-xs text-destructive">{error}</p>}
    </div>
  );
}
