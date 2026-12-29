"use client";

import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";

/**
 * Lo último que se vio de cada módulo, para enseñarlo al instante al regresar
 * mientras llega lo actual. Vive solo en la memoria de esta pestaña: se pierde
 * al recargar o cerrar sesión, y se borra si cambia el negocio, la persona o su
 * rol. En el servidor no guarda ni entrega nada, porque ahí se compartiría entre
 * todos.
 */
const memory = new Map<string, unknown>();
const MAX = 40;
let owner = "";

export function setMemoryOwner(next: string): void {
  if (typeof window === "undefined" || next === owner) return;
  owner = next;
  memory.clear();
}
export function remember(key: string, value: unknown): void {
  if (typeof window === "undefined") return;
  memory.delete(key);
  memory.set(key, value);
  if (memory.size > MAX) memory.delete(memory.keys().next().value!);
}
export function recall<T>(key: string): T | undefined {
  return typeof window === "undefined" ? undefined : (memory.get(key) as T | undefined);
}

/**
 * Como `useState`, pero arranca con lo último que hubo. El tercer valor dice si
 * ya se sabe algo: mientras sea falso hay que enseñar la carga y no «no hay nada».
 * Con un filtro puesto se pasa `keep` en falso: al regresar no hay filtro.
 */
export function useRemembered<T>(key: string, initial: T, keep = true): [T, Dispatch<SetStateAction<T>>, boolean] {
  const [state, setState] = useState<{ value: T; known: boolean }>(() => {
    const value = recall<T>(key);
    return value === undefined ? { value: initial, known: false } : { value, known: true };
  });
  const set = useCallback<Dispatch<SetStateAction<T>>>((next) => {
    setState((current) => ({ value: typeof next === "function" ? (next as (value: T) => T)(current.value) : next, known: true }));
  }, []);
  useEffect(() => { if (state.known && keep) remember(key, state.value); }, [key, state, keep]);
  return [state.value, set, state.known];
}

const pending = new Map<string, Promise<unknown>>();
const ready = new Map<string, { at: number; request: Promise<unknown> }>();
const WARM_MS = 10_000;
/** Adelanta una lectura que otra parte va a pedir en cuanto aparezca. Se usa una sola vez. */
export function warm(url: string): void {
  ready.set(url, { at: Date.now(), request: getShared(url) });
}
/** Lectura compartida: varias partes de una pantalla que piden lo mismo a la vez hacen una sola petición. Nulo si falla. */
export function getShared<T>(url: string): Promise<T | null> {
  const early = ready.get(url);
  ready.delete(url);
  if (early && Date.now() - early.at < WARM_MS) return early.request as Promise<T | null>;
  const same = pending.get(url);
  if (same) return same as Promise<T | null>;
  const request = fetch(url).then((response) => (response.ok ? (response.json() as Promise<T>) : null)).catch(() => null).finally(() => pending.delete(url));
  pending.set(url, request);
  return request;
}
