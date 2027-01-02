"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

type CollapsibleSectionProps = {
  title: ReactNode;
  summary?: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  storageKey?: string;
  className?: string;
  contentClassName?: string;
};

/** Panel compacto para conservar el resumen visible y revelar el detalle al tocarlo. */
export function CollapsibleSection({
  title,
  summary,
  children,
  defaultOpen = false,
  storageKey,
  className,
  contentClassName,
}: CollapsibleSectionProps) {
  const [open, setOpen] = useState(defaultOpen);
  const rawId = useId();
  const contentId = `collapsible-${rawId.replace(/:/g, "")}`;

  useEffect(() => {
    if (!storageKey) return;
    try {
      const saved = window.localStorage.getItem(storageKey);
      if (saved !== null) setOpen(saved === "1");
    } catch {
      // La sección sigue funcionando aunque el navegador no permita almacenamiento.
    }
  }, [storageKey]);

  function toggle() {
    setOpen((current) => {
      const next = !current;
      if (storageKey) {
        try { window.localStorage.setItem(storageKey, next ? "1" : "0"); } catch { /* noop */ }
      }
      return next;
    });
  }

  return (
    <section className={cn("overflow-hidden rounded-[var(--radius-card)] border bg-card shadow-xs", className)}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={toggle}
        className="flex min-h-[62px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-soft sm:px-5"
      >
        <span className="min-w-0">
          <span className="block truncate text-xs font-medium text-muted-foreground">{title}</span>
          {summary ? <span className="mt-1 block truncate text-xl font-bold tabular-nums text-foreground">{summary}</span> : null}
        </span>
        <ChevronDown className={cn("h-5 w-5 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden="true" />
      </button>
      {open ? <div className="fx-open"><div id={contentId} className={cn("border-t px-4 py-3 sm:px-5", contentClassName)}>{children}</div></div> : null}
    </section>
  );
}
