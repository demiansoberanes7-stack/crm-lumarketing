"use client";

import { useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";

const DELETE_AT = 96;

/**
 * Renglón que se borra deslizándolo de lado, con el dedo o con dos dedos en el
 * panel táctil. `pan-y` deja al navegador el desplazamiento vertical; lo demás
 * se decide aquí. Quien no desliza tiene el botón «Borrar».
 */
export function SwipeRow({ label, onDelete, children }: { label: string; onDelete: () => void; children: React.ReactNode }) {
  const [x, setX] = useState(0);
  const [moving, setMoving] = useState(false);
  const start = useRef<{ id: number; x: number; y: number; sideways: boolean } | null>(null);
  const moved = useRef(false);
  const wheel = useRef<ReturnType<typeof setTimeout> | null>(null);
  const offset = useRef(0);
  const gone = useRef(false);

  const slide = (next: number) => { offset.current = next; setX(next); };
  function settle() {
    setMoving(false);
    if (Math.abs(offset.current) < DELETE_AT || gone.current) { if (!gone.current) slide(0); return; }
    gone.current = true;
    slide(Math.sign(offset.current) * 1000);
    setTimeout(onDelete, 160);
  }
  return (
    <li className="relative overflow-hidden border-b last:border-b-0" data-swipe-row>
      <span aria-hidden className={cn("absolute inset-0 flex items-center bg-danger px-5 text-sm font-semibold text-white", x > 0 ? "justify-start" : "justify-end", x === 0 && "invisible")}><Trash2 className="mr-2 h-4 w-4" />Borrar</span>
      <div
        className={cn("relative touch-pan-y overscroll-x-contain bg-card", !moving && "transition-transform duration-150 motion-reduce:transition-none")}
        style={x ? { transform: `translateX(${x}px)` } : undefined}
        onPointerDown={(event) => { moved.current = false; if (event.pointerType !== "mouse") start.current = { id: event.pointerId, x: event.clientX, y: event.clientY, sideways: false }; }}
        onPointerMove={(event) => {
          const from = start.current;
          if (!from || from.id !== event.pointerId || gone.current) return;
          const dx = event.clientX - from.x;
          if (!from.sideways) {
            if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(event.clientY - from.y)) return;
            from.sideways = true; moved.current = true; setMoving(true);
            event.currentTarget.setPointerCapture(event.pointerId);
          }
          slide(dx);
        }}
        onPointerUp={() => { if (start.current?.sideways) settle(); start.current = null; }}
        onPointerCancel={() => { start.current = null; setMoving(false); if (!gone.current) slide(0); }}
        // Al soltar después de deslizar, el navegador no debe abrir el aviso.
        onClickCapture={(event) => { if (moved.current) { event.preventDefault(); event.stopPropagation(); moved.current = false; } }}
        onWheel={(event) => {
          if (Math.abs(event.deltaX) <= Math.abs(event.deltaY) || gone.current) return;
          setMoving(true); slide(offset.current - event.deltaX);
          if (wheel.current) clearTimeout(wheel.current);
          wheel.current = setTimeout(settle, 120);
        }}
      >
        <div className="flex items-start gap-1 px-1">
          {children}
          <button type="button" onClick={onDelete} aria-label={`Borrar: ${label}`} title="Borrar"
            className="mt-1 h-10 w-10 shrink-0 items-center justify-center rounded-md text-text-3 hover:bg-accent hover:text-danger-text max-md:sr-only md:flex">
            <Trash2 className="h-4 w-4" strokeWidth={1.8} />
          </button>
        </div>
      </div>
    </li>
  );
}
