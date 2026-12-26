/**
 * Abrir el teclado sin que la pantalla salte.
 *
 * Al tocar un campo, Safari en iPhone empuja toda la página para enseñarlo, a la
 * vez que la app ya se acomoda por su cuenta: los dos movimientos se sumaban y la
 * pantalla quedaba en blanco casi medio segundo. Con `preventScroll` Safari no la
 * empuja, pero solo se puede pedir si el foco lo pone la app y no el toque.
 */
const FIELD =
  'textarea, input:not([type]), input[type="text"], input[type="search"], input[type="tel"], input[type="email"], input[type="url"], input[type="number"], input[type="password"]';
const TAP_MS = 350;
const TAP_PX = 10;

export function focusSoftly(field: HTMLElement): void {
  field.focus({ preventScroll: true });
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return;
  // Correo y número no admiten mover el cursor.
  try { field.setSelectionRange(field.value.length, field.value.length); } catch { /* se queda donde lo puso el navegador */ }
}

/** Un toque corto sobre un campo sin foco lo enfoca con suavidad. El segundo toque mueve el cursor como siempre. */
export function installSoftFocus(root: Document): () => void {
  let start: { x: number; y: number; at: number } | null = null;
  const onStart = (event: TouchEvent) => {
    const touch = event.touches[0];
    start = event.touches.length === 1 && touch ? { x: touch.clientX, y: touch.clientY, at: event.timeStamp } : null;
  };
  const onEnd = (event: TouchEvent) => {
    const began = start;
    start = null;
    const touch = event.changedTouches[0];
    if (!began || !touch || !event.cancelable || event.defaultPrevented) return;
    if (event.timeStamp - began.at > TAP_MS || Math.hypot(touch.clientX - began.x, touch.clientY - began.y) > TAP_PX) return;
    const field = event.target instanceof Element ? event.target.closest<HTMLElement>(FIELD) : null;
    if (!field || field === root.activeElement || field.matches(":disabled, [readonly]")) return;
    event.preventDefault();
    focusSoftly(field);
    field.click(); // El toque ya no lo genera, y algunos campos abren su lista con él.
  };
  root.addEventListener("touchstart", onStart, { passive: true });
  root.addEventListener("touchend", onEnd, { passive: false });
  return () => {
    root.removeEventListener("touchstart", onStart);
    root.removeEventListener("touchend", onEnd);
  };
}

const GLIDE_MS = 280;
const gliding = new WeakMap<HTMLElement, () => void>();

/** Desplaza con la misma cadencia que el teclado. Un dedo sobre la pantalla lo detiene. */
export function glideTo(scroller: HTMLElement, top: number): void {
  gliding.get(scroller)?.();
  const from = scroller.scrollTop;
  const target = Math.max(0, Math.min(top, scroller.scrollHeight - scroller.clientHeight));
  if (Math.abs(target - from) < 1) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { scroller.scrollTop = target; return; }
  const began = performance.now();
  let frame = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    scroller.removeEventListener("touchstart", stop);
    gliding.delete(scroller);
  };
  const step = (now: number) => {
    const t = Math.min(1, Math.max(0, (now - began) / GLIDE_MS));
    scroller.scrollTop = from + (target - from) * (1 - (1 - t) ** 3);
    if (t < 1) frame = requestAnimationFrame(step);
    else stop();
  };
  gliding.set(scroller, stop);
  scroller.addEventListener("touchstart", stop, { passive: true });
  frame = requestAnimationFrame(step);
}

/** Deja el desplazamiento donde esté. */
export const stopGlide = (scroller: HTMLElement) => gliding.get(scroller)?.();
