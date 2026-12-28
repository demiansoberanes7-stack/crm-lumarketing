"use client";

import { useEffect, useRef, type RefObject } from "react";
import { scrollsSideways } from "@/lib/use-swipe-menu";

const START_PX = 10;
/** Ancho del letrero «Ver datos» que asoma: hasta ahí se mueve el renglón. */
const REVEAL_PX = 96;
const OPEN_AT = 64;

/** ¿El gesto ya se decidió? `null` mientras el dedo casi no se mueve. */
export function rowIntent(dx: number, dy: number): "slide" | "ignore" | null {
  const across = Math.abs(dx);
  const down = Math.abs(dy);
  if (down > START_PX && down >= across) return "ignore";
  if (across < START_PX) return null;
  return dx < 0 && across >= down * 1.5 ? "slide" : "ignore";
}

/**
 * Deslizar un renglón (`data-swipe-open="<id>"`) a la izquierda abre los datos
 * de esa persona. Hacia la derecha no hace nada: ese gesto es del menú.
 */
export function useSwipeRows(list: RefObject<HTMLElement | null>, onOpen: (id: string) => void): void {
  const open = useRef(onOpen);
  open.current = onOpen;
  useEffect(() => {
    const root = list.current;
    if (!root) return;
    let drag: { row: HTMLElement; x: number; y: number; dx: number; on: boolean } | null = null;
    const release = () => {
      if (drag) { drag.row.style.transform = ""; delete drag.row.dataset.swiping; }
      drag = null;
    };
    const start = (event: TouchEvent) => {
      release();
      const touch = event.touches[0];
      const target = event.target instanceof Element ? event.target : null;
      const row = target?.closest<HTMLElement>("[data-swipe-open]");
      if (!touch || !row || event.touches.length > 1 || (window.visualViewport?.scale ?? 1) > 1.01 || scrollsSideways(target, root, "right")) return;
      drag = { row, x: touch.clientX, y: touch.clientY, dx: 0, on: false };
    };
    const move = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!drag || !touch) return;
      drag.dx = touch.clientX - drag.x;
      if (!drag.on) {
        const intent = rowIntent(drag.dx, touch.clientY - drag.y);
        if (intent === "ignore") drag = null;
        if (intent !== "slide" || !drag) return;
        drag.on = true;
        drag.row.dataset.swiping = "";
      }
      drag.row.style.transform = `translateX(${Math.min(0, Math.max(-REVEAL_PX, drag.dx))}px)`;
    };
    const end = () => {
      const id = drag?.on && drag.dx <= -OPEN_AT ? drag.row.dataset.swipeOpen : undefined;
      release();
      if (id) open.current(id);
    };
    root.addEventListener("touchstart", start, { passive: true });
    root.addEventListener("touchmove", move, { passive: true });
    root.addEventListener("touchend", end, { passive: true });
    root.addEventListener("touchcancel", release, { passive: true });
    return () => {
      release();
      root.removeEventListener("touchstart", start);
      root.removeEventListener("touchmove", move);
      root.removeEventListener("touchend", end);
      root.removeEventListener("touchcancel", release);
    };
  }, [list]);
}
