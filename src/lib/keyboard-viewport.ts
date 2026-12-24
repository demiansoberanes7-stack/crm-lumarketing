/** Menos que esto es la barra del navegador, no un teclado. */
const KEYBOARD_MIN_HEIGHT = 120;

type VisibleArea = { height: number; scale: number };

/**
 * ¿El teclado virtual está tapando la página?
 *
 * `innerHeight` solo no basta: en iPhone puede encoger junto con lo visible, y
 * entonces la resta da cero con el teclado abierto. El alto del documento no lo
 * descuenta, así que se compara contra el mayor de los dos.
 */
export function isKeyboardOpen(view: VisibleArea, heights: { inner: number; layout: number }): boolean {
  return view.scale <= 1.01 && Math.max(heights.inner, heights.layout) - view.height > KEYBOARD_MIN_HEIGHT;
}

/** Área visible arriba del teclado, o null si está cerrado. */
export function keyboardViewport(): VisualViewport | null {
  const view = window.visualViewport;
  if (!view) return null;
  const heights = { inner: window.innerHeight, layout: document.documentElement.clientHeight };
  return isKeyboardOpen(view, heights) ? view : null;
}
