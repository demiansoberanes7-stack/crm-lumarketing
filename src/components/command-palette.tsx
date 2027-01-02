"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Package, Search, Share2, UserPlus } from "lucide-react";
import { NAV_FOOTER, navItemsFor, type NavItem, type NavPreferences } from "@/config/nav";
import { quickActionsFor, type QuickActionId } from "@/lib/quick-start";
import { useEffectsOn } from "@/components/effects/context";
import { useIsPhone } from "@/components/use-is-phone";
import { cn } from "@/lib/utils";

type DataResult = { id: string; kind: string; module?: string; title: string; detail: string; href: string };
type PaletteResult = { id: string; kind: "module" | "data" | "action"; label: string; detail: string; href: string; icon?: NavItem["icon"]; module?: string };

const ACTIONS: Record<QuickActionId, { label: string; icon: NavItem["icon"] }> = {
  inventario: { label: "Agregar a inventario", icon: Package },
  prospecto: { label: "Agregar prospecto", icon: UserPlus },
  compartir: { label: "Compartir inventario", icon: Share2 },
};

function normalize(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function matchesLetters(query: string, value: string) {
  const q = normalize(query.trim());
  const text = normalize(value);
  if (!q || text.includes(q)) return true;
  let position = 0;
  for (const letter of text) if (letter === q[position]) position++;
  return position === q.length;
}

/** Búsqueda global de módulos y registros de negocio, con coincidencias parciales. */
export function CommandPalette({ open, agenda, navPreferences, role, landingEnabled = false, onOpenChange }: { open: boolean; agenda: boolean; navPreferences: NavPreferences; role: string; landingEnabled?: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [dataResults, setDataResults] = useState<DataResult[]>([]);
  const [searching, setSearching] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const device = useIsPhone() ? "mobile" : "desktop";
  const listRef = useRef<HTMLDivElement>(null);

  const items = useMemo(
    () => [...navItemsFor({ agenda }, navPreferences, role).filter((item) => !item.device || item.device === device), ...NAV_FOOTER
      .filter((item) => item.href === "/settings" || !navPreferences.hidden.includes(item.href))
      .map((item) => ({ ...item, label: navPreferences.labels[item.href]?.trim() || item.label }))],
    [agenda, device, navPreferences, role]
  );
  const moduleResults = useMemo(
    () => items.filter((item) => matchesLetters(query, `${item.label} ${item.href}`)),
    [items, query]
  );
  const effects = useEffectsOn();
  const actionResults = useMemo(
    () => (effects ? quickActionsFor({ role, navPreferences, agenda, landingEnabled }) : [])
      .map((action) => ({ ...action, ...ACTIONS[action.id] }))
      .filter((action) => matchesLetters(query, action.label)),
    [agenda, effects, landingEnabled, navPreferences, query, role]
  );
  const paletteResults = useMemo<PaletteResult[]>(() => [
    ...moduleResults.map((item) => ({ id: item.href, kind: "module" as const, label: item.label, detail: item.href, href: item.href, icon: item.icon })),
    ...dataResults.map((item) => ({ id: `${item.kind}:${item.id}`, kind: "data" as const, label: item.title, detail: item.detail, href: item.href, module: item.module ?? item.kind })),
    ...actionResults.map((item) => ({ id: `accion:${item.id}`, kind: "action" as const, label: item.label, detail: "Abrir y empezar", href: item.href, icon: item.icon, module: "Acción" })),
  ], [actionResults, dataResults, moduleResults]);

  const close = useCallback(() => {
    onOpenChange(false);
    setQuery("");
    setDataResults([]);
    setIndex(0);
  }, [onOpenChange]);

  const go = useCallback((href: string) => {
    close();
    router.push(href);
  }, [close, router]);

  useEffect(() => {
    if (!open) return;
    // En el teléfono se ven los módulos primero; el teclado sale al tocar «Buscar».
    const touch = window.matchMedia("(pointer: coarse)").matches;
    (touch ? panelRef.current : inputRef.current)?.focus();
  }, [open]);

  useEffect(() => {
    setIndex(0);
  }, [query]);

  useEffect(() => {
    const q = query.trim();
    if (!open || q.length < 2) {
      setDataResults([]);
      setSearching(false);
      return;
    }
    setDataResults([]);
    setSearching(true);
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: controller.signal });
        const data = response.ok ? await response.json() as { results?: DataResult[] } : null;
        if (!controller.signal.aborted) setDataResults(data?.results ?? []);
      } catch {
        if (!controller.signal.aborted) setDataResults([]);
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 180);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [open, query]);

  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector(`[data-palette-index="${index}"]`) as HTMLElement | null;
    el?.scrollIntoView({ block: "nearest" });
  }, [index, open, paletteResults]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center bg-overlay pt-[18vh]" onClick={close} role="presentation">
      <div ref={panelRef} tabIndex={-1} className="fx-palette w-[min(92vw,38rem)] overflow-hidden rounded-xl border border-border bg-card shadow-pop outline-none" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-label="Búsqueda global">
        <div className="flex items-center gap-2 border-b border-border px-3">
          <Search className="h-4 w-4 shrink-0 text-text-3" strokeWidth={1.8} />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") close();
              if (event.key === "ArrowDown" && paletteResults.length) {
                event.preventDefault();
                setIndex((current) => Math.min(current + 1, paletteResults.length - 1));
              }
              if (event.key === "ArrowUp" && paletteResults.length) {
                event.preventDefault();
                setIndex((current) => Math.max(current - 1, 0));
              }
              if (event.key === "Enter" && paletteResults[index]) go(paletteResults[index]!.href);
            }}
            placeholder={device === "mobile" ? "Buscar en todo el CRM…" : "Buscar clientes, propiedades, tareas…"}
            className="h-11 w-full bg-transparent text-sm text-foreground outline-none placeholder:text-text-3"
            aria-label="Buscar en todo el CRM"
          />
          {searching && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Buscando" />}
          <kbd className="pointer-events-none hidden shrink-0 rounded border border-border bg-subtle px-1.5 py-0.5 font-mono text-[10px] text-text-3 sm:block">esc</kbd>
        </div>
        <div ref={listRef} className="max-h-[360px] overflow-y-auto p-1.5">
          {paletteResults.length === 0 && !searching && (
            <p className="px-3 py-6 text-center text-sm text-text-3">{query.trim().length < 2 ? "Escribe al menos 2 letras" : "Sin coincidencias"}</p>
          )}
          {paletteResults.map((item, itemIndex) => {
            const Icon = item.icon ?? Search;
            return (
              <button
                key={item.id}
                data-palette-index={itemIndex}
                type="button"
                onClick={() => go(item.href)}
                onMouseEnter={() => setIndex(itemIndex)}
                className={cn("flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-text-2 transition-colors", itemIndex === index && "bg-accent text-foreground")}
              >
                <Icon className="h-4 w-4 shrink-0 text-text-3" strokeWidth={1.8} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{item.label}</span>
                  <span className="block truncate text-[10.5px] text-text-3">{item.detail}</span>
                </span>
                {item.kind !== "module" && <span className="shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">{item.module}</span>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** Atajo global ⌘K / Ctrl+K. Se monta una vez en el shell. */
export function useCommandPaletteShortcut(onOpen: () => void): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpen();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onOpen]);
}
