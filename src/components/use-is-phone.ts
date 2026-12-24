"use client";

import { useSyncExternalStore } from "react";

/** Teléfono en vertical, o acostado (ancho de tableta pero sin alto). */
const PHONE = "(max-width: 767px), (max-height: 500px) and (pointer: coarse)";

function subscribe(onChange: () => void) {
  const query = window.matchMedia(PHONE);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** `null` mientras se hidrata: el servidor no sabe qué pantalla hay del otro lado. */
export function useIsPhone(): boolean | null {
  return useSyncExternalStore<boolean | null>(
    subscribe,
    () => window.matchMedia(PHONE).matches,
    () => null
  );
}
