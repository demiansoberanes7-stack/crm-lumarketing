"use client";

import { useCallback, useState } from "react";

/**
 * Listas largas: pinta las primeras y agrega el resto conforme uno se acerca al
 * final. Miles de tarjetas a la vez traban el teléfono aunque los datos ya estén.
 */
export function useProgressive<T>(rows: T[], step = 40): { visible: T[]; more: React.ReactNode } {
  const [shown, setShown] = useState(step);
  const pending = rows.length > shown;
  const watch = useCallback((node: HTMLElement | null) => {
    if (!node) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setShown((current) => current + step);
    }, { rootMargin: "600px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [step]);
  return {
    visible: pending ? rows.slice(0, shown) : rows,
    // La clave cambia con cada tanda: si sigue a la vista, vuelve a avisar.
    more: pending ? <span key={shown} ref={watch} data-more aria-hidden className="block h-px" /> : null,
  };
}
