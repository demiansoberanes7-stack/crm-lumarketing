import { useEffect, useRef } from "react";

/** Más cerca del final que esto, la persona está viendo lo último. */
const NEAR_BOTTOM = 160;

/**
 * Mantiene a la vista lo último de una conversación: al abrirla, al llegar un
 * mensaje, cuando una foto termina de cargar y cuando el teclado encoge la caja.
 * Si la persona subió a leer, lo que carga tarde no la baja.
 *
 * `box` va en la caja que se desplaza y `content` en su único hijo.
 */
export function useLatestInView(conversation: string | null | undefined, count: number) {
  const box = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(true);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    following.current = true;
    el.scrollTop = el.scrollHeight;
  }, [conversation, count]);

  useEffect(() => {
    const el = box.current;
    const inner = content.current;
    if (!el || !inner) return;
    let top = el.scrollTop;
    let height = el.clientHeight;
    const onScroll = () => {
      const near = el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_BOTTOM;
      // Solo subir cuenta como «dejé de ver lo último»: si el contenido creció,
      // también queda lejos del final, pero nadie se movió.
      if (near) following.current = true;
      else if (el.scrollTop < top - 1) following.current = false;
      top = el.scrollTop;
    };
    // Se miden las cajas y no el viewport: al abrir el teclado el hilo encoge un
    // render DESPUÉS del aviso del navegador, y el último mensaje quedaba tapado.
    const observer = new ResizeObserver(() => {
      if (following.current || el.clientHeight < height) el.scrollTop = el.scrollHeight;
      height = el.clientHeight;
    });
    el.addEventListener("scroll", onScroll, { passive: true });
    observer.observe(el);
    observer.observe(inner);
    return () => {
      el.removeEventListener("scroll", onScroll);
      observer.disconnect();
    };
  }, [conversation]);

  return { box, content };
}
