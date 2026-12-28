/** Lo que la lista desplegable necesita y se puede comprobar sin navegador. */

export type MenuOption = { index: number; label: string; disabled: boolean; group: string | null };

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/** Siguiente opción que se puede elegir en esa dirección; si no hay, se queda. */
export function stepOption(options: readonly MenuOption[], from: number, delta: number): number {
  const direction = delta < 0 ? -1 : 1;
  let position = from;
  let left = Math.abs(delta);
  for (let next = from + direction; left > 0 && next >= 0 && next < options.length; next += direction) {
    if (options[next]!.disabled) continue;
    position = next;
    left -= 1;
  }
  return position;
}

/**
 * Opción que empieza con lo tecleado, sin distinguir acentos. Con una sola
 * letra busca a partir de la siguiente, para recorrer las que empiezan igual.
 */
export function findOption(options: readonly MenuOption[], typed: string, from: number): number | null {
  const wanted = plain(typed);
  if (!wanted) return null;
  const start = wanted.length === 1 ? from + 1 : Math.max(from, 0);
  for (let step = 0; step < options.length; step += 1) {
    const position = (start + step) % options.length;
    const option = options[position]!;
    if (!option.disabled && plain(option.label).startsWith(wanted)) return position;
  }
  return null;
}

type Box = { left: number; top: number; bottom: number; width: number };
type Area = { left: number; top: number; right: number; bottom: number };

const GAP = 6;
const EDGE = 8;
const MAX_HEIGHT = 340;

/** Dónde va la lista: debajo del campo, o arriba cuando abajo no cabe. */
export function placeMenu(field: Box, menu: { width: number; height: number }, area: Area) {
  const below = area.bottom - field.bottom - GAP - EDGE;
  const above = field.top - area.top - GAP - EDGE;
  const wanted = Math.min(menu.height, MAX_HEIGHT);
  const up = below < wanted && above > below;
  const maxHeight = Math.max(96, Math.min(MAX_HEIGHT, up ? above : below));
  const height = Math.min(wanted, maxHeight);
  const width = Math.min(Math.max(field.width, menu.width), area.right - area.left - EDGE * 2);
  return {
    left: Math.max(area.left + EDGE, Math.min(field.left, area.right - EDGE - width)),
    top: up ? field.top - GAP - height : field.bottom + GAP,
    width,
    maxHeight,
    up,
  };
}
