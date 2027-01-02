/**
 * Avisos breves que cualquier pantalla puede pedir sin conocer a quien los
 * dibuja. Con los efectos apagados nadie escucha y no pasa nada.
 */
export type Toast = { id: number; text: string };
export type IslandNotice = { title: string; href: string | null };

const listeners = { toast: new Set<(toast: Toast) => void>(), island: new Set<(notice: IslandNotice) => void>() };
let next = 1;

/** Letrero que se apila abajo y se va solo: «Foto subida», «Enlace copiado». Nunca para un error. */
export function toast(text: string): void {
  const item = { id: next++, text };
  listeners.toast.forEach((listen) => listen(item));
}
/** Píldora de arriba con el aviso que acaba de llegar. */
export function showIsland(notice: IslandNotice): void {
  listeners.island.forEach((listen) => listen(notice));
}
export function onToast(listen: (toast: Toast) => void): () => void {
  listeners.toast.add(listen);
  return () => { listeners.toast.delete(listen); };
}
export function onIsland(listen: (notice: IslandNotice) => void): () => void {
  listeners.island.add(listen);
  return () => { listeners.island.delete(listen); };
}
