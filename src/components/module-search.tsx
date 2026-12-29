"use client";

import { Search, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { PhoneOptions } from "@/components/phone-options";
import { useIsPhone } from "@/components/use-is-phone";
import { Input } from "@/components/ui/input";
import { shortPlaceholder } from "@/lib/short-placeholder";
import { cn } from "@/lib/utils";

/**
 * Único filtro visible de un módulo. Normaliza la URL `?q=` para que la
 * búsqueda global y el filtro local no discrepen nunca. En el teléfono lleva al
 * lado el botón de opciones de la cabecera, si la pantalla tiene. Con `plain`
 * no lo lleva: la pantalla enseña todo, contador incluido.
 */
export function ModuleSearch({
  value,
  onChange,
  placeholder,
  resultCount,
  action,
  className,
  plain = false,
  aside,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  resultCount?: number;
  /** Un botón de la pantalla que va pegado al buscador. */
  action?: ReactNode;
  className?: string;
  plain?: boolean;
  /** Junto al contador, solo en el teléfono. */
  aside?: ReactNode;
}) {
  const isPhone = useIsPhone();
  const [draft, setDraft] = useState(value);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const mounted = useRef(false);

  useEffect(() => {
    const initial = new URLSearchParams(window.location.search).get("q");
    if (initial && initial !== value) {
      setDraft(initial);
      onChangeRef.current(initial);
    }
    mounted.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (mounted.current) setDraft(value);
  }, [value]);

  useEffect(() => {
    if (!mounted.current || draft === value) return;
    const timer = window.setTimeout(() => {
      onChangeRef.current(draft);
      const url = new URL(window.location.href);
      if (draft.trim()) url.searchParams.set("q", draft.trim());
      else url.searchParams.delete("q");
      window.history.replaceState(null, "", url);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [draft, value]);

  function clear() {
    setDraft("");
    onChangeRef.current("");
    const url = new URL(window.location.href);
    url.searchParams.delete("q");
    window.history.replaceState(null, "", url);
  }

  return (
    <div className={cn("flex flex-wrap items-center gap-3", className)}>
      <div className={cn("relative min-w-0 flex-1 sm:min-w-[220px]", plain && aside && "max-md:basis-full")}>
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-3"
          strokeWidth={1.8}
          aria-hidden
        />
        <Input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={isPhone ? shortPlaceholder(placeholder, plain ? 32 : undefined) : placeholder}
          aria-label={placeholder}
          className={cn("h-10 max-md:h-11 rounded-lg border-border bg-background pl-9 text-sm shadow-xs", draft ? "pr-9" : "pr-3")}
        />
        {draft ? (
          <button
            type="button"
            onClick={clear}
            aria-label="Limpiar búsqueda"
            title="Limpiar búsqueda"
            className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-text-3 transition-colors hover:bg-bg-hover hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
          </button>
        ) : null}
      </div>
      {action}
      {plain ? null : <PhoneOptions inSearch />}
      {resultCount !== undefined ? (
        <span data-phone-extra={draft || plain ? undefined : ""} className={cn("text-xs tabular-nums text-text-2", aside ? "max-md:flex-1" : "max-md:basis-full")}>
          {resultCount} {resultCount === 1 ? "resultado" : "resultados"}
        </span>
      ) : null}
      {aside}
    </div>
  );
}
