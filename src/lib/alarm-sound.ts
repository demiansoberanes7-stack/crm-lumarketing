/**
 * Timbre de alarma hecho en el navegador, sin archivos. Los navegadores no dejan
 * sonar a una página que nadie ha tocado: `prepareAlarmSound` aprovecha el primer
 * toque para que después pueda sonar sola.
 */
type AudioSessionNavigator = Navigator & { audioSession?: { type: string } };

let context: AudioContext | null = null;

function wakeContext(): void {
  try {
    context ??= new AudioContext();
    // En iPhone queda «interrupted» tras una llamada o al volver de otra app.
    if (context.state !== "running") void context.resume().catch(() => undefined);
  } catch { /* navegador sin audio: queda la ventana */ }
}

/** Escucha los toques de la pantalla. Devuelve cómo dejar de hacerlo. */
export function prepareAlarmSound(): () => void {
  const events = ["pointerup", "keydown"] as const;
  const onTouch = () => { if (context?.state !== "running") wakeContext(); };
  for (const name of events) window.addEventListener(name, onTouch, true);
  return () => { for (const name of events) window.removeEventListener(name, onTouch, true); };
}

const PERIOD_MS = 1_600;
/** Dos golpes de dos tonos y una pausa: se distingue de un aviso común. */
const NOTES = [[0, 988], [0.16, 1319], [0.42, 988], [0.58, 1319]] as const;

function strike(audio: AudioContext, output: AudioNode): void {
  for (const [offset, frequency] of NOTES) {
    const at = audio.currentTime + 0.02 + offset;
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.type = "triangle";
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(0.0001, at);
    volume.gain.exponentialRampToValueAtTime(0.9, at + 0.015);
    volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.15);
    tone.connect(volume).connect(output);
    tone.start(at);
    tone.stop(at + 0.16);
  }
}

/** Suena hasta que se llame a lo que devuelve, o hasta cumplir `forMs`. */
export function startAlarm(forMs: number): () => void {
  wakeContext();
  const audio = context;
  const session = (navigator as AudioSessionNavigator).audioSession;
  // Como el despertador: también suena con el iPhone en silencio (iOS 17 o más nuevo).
  if (session) session.type = "playback";
  const output = audio?.createGain();
  if (audio && output) output.connect(audio.destination);
  const ring = () => {
    wakeContext();
    // Detenido no se acumulan golpes que después sonarían juntos.
    if (audio && output && audio.state === "running") strike(audio, output);
    navigator.vibrate?.([400, 150, 400]);
  };
  ring();
  const timer = window.setInterval(ring, PERIOD_MS);
  const limit = window.setTimeout(stop, forMs);
  function stop() {
    window.clearInterval(timer);
    window.clearTimeout(limit);
    output?.disconnect();
    navigator.vibrate?.(0);
    if (session) session.type = "auto";
  }
  return stop;
}
