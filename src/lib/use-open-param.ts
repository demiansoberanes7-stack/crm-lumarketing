"use client";

import { useEffect, useRef } from "react";
import { OPEN_PARAM } from "@/lib/quick-start";

/**
 * Corre `run` si se llegó con `?abrir=<value>`. Quita el parámetro para que
 * recargar o volver atrás no abra lo mismo otra vez.
 */
export function useOpenParam(value: string, run: () => void, enabled = true) {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    if (!enabled) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get(OPEN_PARAM) !== value) return;
    url.searchParams.delete(OPEN_PARAM);
    window.history.replaceState(window.history.state, "", url);
    latest.current();
  }, [value, enabled]);
}
