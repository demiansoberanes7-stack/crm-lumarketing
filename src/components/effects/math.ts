/** Cálculos de los efectos, sin pantalla, para poder probarlos. */
export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** El tirón se resiste: cuanto más se jala, menos avanza. */
export const PULL_AT = 72;
export const pullDistance = (dy: number) => (dy <= 0 ? 0 : Math.min(110, dy * 0.55));

/** Inclinación de la burbuja, en grados, según la velocidad (px por ms). */
export const bubbleTilt = (speed: number) => clamp(speed * -22, -28, 28);

/** Giro de la tarjeta según dónde está el puntero (0 a 1 en cada eje). */
export const cardTilt = (x: number, y: number) => ({ rx: (0.5 - clamp(y, 0, 1)) * 8, ry: (clamp(x, 0, 1) - 0.5) * 8 });

/** Centro del botón de un `range`, que no llega a los bordes de la barra. */
export function thumbCenter(value: number, min: number, max: number, width: number, thumb = 18): number {
  const ratio = max > min ? clamp((value - min) / (max - min), 0, 1) : 0;
  return thumb / 2 + ratio * (width - thumb);
}

/** ¿Se arrastró lo suficiente para confirmar? */
export const slidesEnough = (x: number, room: number) => room > 0 && x >= room * 0.92;

/** Días seguidos, contados hacia atrás desde hoy; hoy todavía puede estar pendiente. */
export function streakOf(days: string[], today: string): number {
  const done = new Set(days);
  const before = (day: string) => new Date(Date.parse(`${day}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  let day = done.has(today) ? today : before(today);
  let total = 0;
  while (done.has(day)) { total++; day = before(day); }
  return total;
}
