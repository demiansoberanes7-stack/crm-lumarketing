"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import { findOption, placeMenu, stepOption, type MenuOption } from "@/lib/select-menu";
import { cn } from "@/lib/utils";

type Open = { select: HTMLSelectElement; options: MenuOption[]; active: number };

const TAP_PX = 10;
const TYPING_MS = 700;
const PAGE = 8;

/** El `<select>` que se puede abrir con nuestra lista, si lo hay en ese punto. */
function selectAt(target: EventTarget | null): HTMLSelectElement | null {
  if (!(target instanceof Element)) return null;
  // Tocar el nombre del campo también lo abre, como en el teléfono.
  const select = target instanceof HTMLSelectElement
    ? target
    : target.closest("a, button, input, textarea") ? null : target.closest("label")?.control;
  if (!(select instanceof HTMLSelectElement) || select.multiple || select.size > 1) return null;
  return select.matches(":disabled, [data-native-select]") ? null : select;
}

function readOptions(select: HTMLSelectElement): MenuOption[] {
  return Array.from(select.options).flatMap((option, index) => {
    if (option.hidden) return [];
    const group = option.parentElement instanceof HTMLOptGroupElement ? option.parentElement : null;
    return [{ index, label: option.label.trim() || "—", disabled: option.disabled || Boolean(group?.disabled), group: group?.label ?? null }];
  });
}

/**
 * La lista desplegable del CRM, para todos los `<select>` a la vez.
 *
 * Los módulos siguen escribiendo un `<select>` normal: conserva su valor, su
 * etiqueta, su validación y su teclado. Esto solo sustituye la lista que abre
 * el navegador (en el iPhone, la rueda gris) por la nuestra, y al elegir avisa
 * con el mismo `change` de siempre. Un `<select data-native-select>` queda fuera.
 *
 * El foco nunca sale del `<select>`: así las ventanas que retienen el foco y
 * los datos que se guardan al salir del campo no se enteran. Un lector de
 * pantalla de teléfono, que activa el control sin tocarlo, abre la del sistema.
 */
export function SelectMenu() {
  const [open, setOpen] = useState<Open | null>(null);
  const [more, setMore] = useState({ up: false, down: false });
  const current = useRef<Open | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();

  const show = useCallback((next: Open | null) => { current.current = next; setOpen(next); }, []);

  useEffect(() => {
    let finger: { x: number; y: number } | null = null;
    let swallowClick = false;
    let typed = "";
    let typedAt = 0;

    const start = (select: HTMLSelectElement) => {
      const options = readOptions(select);
      if (options.length === 0) return;
      typed = "";
      show({ select, options, active: Math.max(0, options.findIndex((option) => option.index === select.selectedIndex)) });
    };
    const choose = (position: number) => {
      const menu = current.current;
      const option = menu?.options[position];
      if (!menu || !option || option.disabled) return;
      show(null);
      if (option.index === menu.select.selectedIndex) return;
      menu.select.selectedIndex = option.index;
      menu.select.dispatchEvent(new Event("input", { bubbles: true }));
      menu.select.dispatchEvent(new Event("change", { bubbles: true }));
    };
    const inside = (event: Event) => event.target instanceof Node && Boolean(panel.current?.contains(event.target));

    // Lo que pasa dentro de la lista no llega a la pantalla: ni cierra la
    // ventana de atrás ni cuenta como deslizar.
    const contain = (event: Event) => {
      if (!inside(event)) return;
      event.stopImmediatePropagation();
      // Sin esto el `<select>` perdería el foco.
      if (event.type === "mousedown") event.preventDefault();
    };

    const onMouseDown = (event: MouseEvent) => {
      swallowClick = false;
      if (inside(event)) { contain(event); return; }
      const menu = current.current;
      const select = event.target instanceof HTMLSelectElement ? selectAt(event.target) : null;
      if (select && event.button === 0) {
        event.preventDefault();
        select.focus({ preventScroll: true });
        if (menu?.select === select) show(null);
        else start(select);
      } else if (menu) {
        // Tocar fuera solo cierra la lista, no lo que haya debajo.
        event.preventDefault();
        event.stopImmediatePropagation();
        swallowClick = true;
        show(null);
      }
    };
    const onClick = (event: MouseEvent) => {
      if (inside(event)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        const target = event.target as Element;
        const scroll = target.closest<HTMLElement>("[data-menu-scroll]");
        if (scroll) list.current?.scrollBy({ top: Number(scroll.dataset.menuScroll) * list.current.clientHeight * 0.8, behavior: "smooth" });
        const option = target.closest<HTMLElement>("[data-menu-option]");
        if (option) choose(Number(option.dataset.menuOption));
      } else if (swallowClick) {
        swallowClick = false;
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };

    const onTouchStart = (event: TouchEvent) => {
      const touch = event.touches[0];
      finger = event.touches.length === 1 && touch ? { x: touch.clientX, y: touch.clientY } : null;
      contain(event);
    };
    const onTouchEnd = (event: TouchEvent) => {
      if (inside(event)) { contain(event); return; }
      const began = finger;
      finger = null;
      const touch = event.changedTouches[0];
      if (!began || !touch || !event.cancelable || Math.hypot(touch.clientX - began.x, touch.clientY - began.y) > TAP_PX) return;
      const menu = current.current;
      const select = selectAt(event.target);
      if (!select && !menu) return;
      // El toque ya no genera clic: el teléfono no abre su propia lista.
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!select || menu?.select === select) { show(null); return; }
      // Guarda el teclado si se estaba escribiendo. No se enfoca el `<select>`:
      // en el iPhone, enfocarlo abre la lista del sistema.
      if (document.activeElement instanceof HTMLElement && document.activeElement.matches("input, textarea")) document.activeElement.blur();
      start(select);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const menu = current.current;
      const { key } = event;
      if (!menu) {
        if (event.ctrlKey || event.metaKey || !(event.target instanceof HTMLSelectElement)) return;
        const select = selectAt(event.target);
        if (!select || !["Enter", " ", "ArrowDown", "ArrowUp", "F4"].includes(key)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        start(select);
        return;
      }
      const move = (active: number) => show({ ...menu, active });
      if (key === "Tab") { choose(menu.active); show(null); return; }
      if (["Shift", "Control", "Alt", "Meta"].includes(key)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const typing = typed !== "" && event.timeStamp - typedAt < TYPING_MS;
      if (key === "Escape") show(null);
      else if (key === "Enter" || (key === " " && !typing)) choose(menu.active);
      else if (key === "ArrowDown") move(stepOption(menu.options, menu.active, 1));
      else if (key === "ArrowUp") move(stepOption(menu.options, menu.active, -1));
      else if (key === "PageDown") move(stepOption(menu.options, menu.active, PAGE));
      else if (key === "PageUp") move(stepOption(menu.options, menu.active, -PAGE));
      else if (key === "Home") move(stepOption(menu.options, -1, 1));
      else if (key === "End") move(stepOption(menu.options, menu.options.length, -1));
      else if (key.length === 1 && !event.ctrlKey && !event.metaKey) {
        typed = typing ? typed + key : key;
        typedAt = event.timeStamp;
        const found = findOption(menu.options, typed, menu.active);
        if (found !== null) move(found);
      }
    };

    const contained = ["pointerdown", "pointerup", "mouseup", "touchmove"] as const;
    // En `window` y en captura: antes que cualquier ventana o gesto del CRM.
    window.addEventListener("mousedown", onMouseDown, true);
    window.addEventListener("click", onClick, true);
    window.addEventListener("touchstart", onTouchStart, { capture: true, passive: true });
    window.addEventListener("touchend", onTouchEnd, { capture: true, passive: false });
    window.addEventListener("keydown", onKeyDown, true);
    for (const name of contained) window.addEventListener(name, contain, { capture: true, passive: true });
    return () => {
      window.removeEventListener("mousedown", onMouseDown, true);
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("touchstart", onTouchStart, true);
      window.removeEventListener("touchend", onTouchEnd, true);
      window.removeEventListener("keydown", onKeyDown, true);
      for (const name of contained) window.removeEventListener(name, contain, true);
    };
  }, [show]);

  const select = open?.select ?? null;

  // Sigue al campo mientras está abierta (la ventana entra con animación, el
  // teclado se guarda, la lista de atrás se desplaza) y se va si el campo se va.
  useLayoutEffect(() => {
    if (!select) return;
    let frame = 0;
    const follow = () => {
      const box = panel.current;
      const field = select.getBoundingClientRect();
      const view = window.visualViewport;
      const top = view?.offsetTop ?? 0;
      const bottom = top + (view?.height ?? window.innerHeight);
      if (!select.isConnected || select.disabled || field.width === 0 || field.bottom < top || field.top > bottom) { show(null); return; }
      if (box && list.current) {
        const chrome = box.offsetHeight - list.current.clientHeight;
        const place = placeMenu(field, { width: box.scrollWidth, height: list.current.scrollHeight + chrome }, { left: 0, top, right: document.documentElement.clientWidth, bottom });
        box.style.left = `${place.left}px`;
        box.style.top = `${place.top}px`;
        box.style.minWidth = `${place.width}px`;
        box.style.maxHeight = `${place.maxHeight}px`;
        const { scrollTop, scrollHeight, clientHeight } = list.current;
        const next = { up: scrollTop > 4, down: scrollTop + clientHeight < scrollHeight - 4 };
        setMore((old) => (old.up === next.up && old.down === next.down ? old : next));
      }
      frame = requestAnimationFrame(follow);
    };
    follow();
    // Hay listas que terminan de llegar cuando ya se abrieron.
    const observer = new MutationObserver(() => {
      const menu = current.current;
      if (!menu) return;
      const options = readOptions(select);
      if (options.length === 0) show(null);
      else show({ ...menu, options, active: Math.min(menu.active, options.length - 1) });
    });
    observer.observe(select, { childList: true, subtree: true, characterData: true });
    return () => { cancelAnimationFrame(frame); observer.disconnect(); };
  }, [select, show]);

  // Para el lector de pantalla: qué lista controla el campo y en qué opción va.
  const active = open?.active ?? -1;
  useEffect(() => {
    if (!select) return;
    select.setAttribute("aria-expanded", "true");
    select.setAttribute("aria-controls", `${id}list`);
    return () => ["aria-expanded", "aria-controls", "aria-activedescendant"].forEach((name) => select.removeAttribute(name));
  }, [select, id]);
  useLayoutEffect(() => {
    if (!select) return;
    select.setAttribute("aria-activedescendant", `${id}${active}`);
    document.getElementById(`${id}${active}`)?.scrollIntoView({ block: "nearest" });
  }, [select, active, id]);

  if (!open) return null;
  const arrow = "cursor-pointer absolute inset-x-0 z-10 flex h-8 items-center justify-center bg-popover text-text-2";
  return createPortal(
    <div
      ref={panel}
      data-select-menu
      className="select-menu fixed left-0 top-0 z-[2147483000] flex w-max max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-[16px] border border-border-strong bg-popover text-popover-foreground shadow-pop"
    >
      {more.up && <div aria-hidden data-menu-scroll={-1} className={cn(arrow, "top-0")}><ChevronUp className="h-4 w-4" /></div>}
      <div ref={list} id={`${id}list`} role="listbox" aria-label={open.select.getAttribute("aria-label") ?? open.select.labels[0]?.textContent?.trim() ?? "Opciones"} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5">
        {open.options.map((option, position) => {
          const chosen = option.index === open.select.selectedIndex;
          return (
            <div key={option.index} role="presentation">
              {option.group && option.group !== open.options[position - 1]?.group && <p role="presentation" className="px-3 pb-1 pt-2 text-xs font-semibold text-text-2">{option.group}</p>}
              <div
                id={`${id}${position}`}
                role="option"
                aria-selected={chosen}
                aria-disabled={option.disabled || undefined}
                data-menu-option={position}
                onMouseMove={() => { if (position !== current.current?.active && !option.disabled) show({ ...open, active: position }); }}
                className={cn(
                  "flex min-h-9 cursor-pointer select-none scroll-my-9 items-center gap-2.5 rounded-[10px] py-1.5 pl-3 pr-4 text-sm leading-snug max-md:min-h-12 max-md:text-base",
                  chosen ? "bg-brand font-semibold text-brand-fg" : position === active && "bg-accent",
                  chosen && position === active && "ring-2 ring-inset ring-brand-hover",
                  option.disabled && "cursor-default opacity-50",
                )}
              >
                <Check className={cn("h-4 w-4 shrink-0", !chosen && "invisible")} strokeWidth={2.6} aria-hidden />
                <span className="min-w-0 [overflow-wrap:anywhere]">{option.label}</span>
              </div>
            </div>
          );
        })}
      </div>
      {more.down && <div aria-hidden data-menu-scroll={1} className={cn(arrow, "bottom-0")}><ChevronDown className="h-4 w-4" /></div>}
    </div>,
    document.body,
  );
}
