"use client";

import { useMemo } from "react";
import { FlyerPreview } from "@/components/catalog/flyer-preview";
import type { FlyerArt } from "@/lib/flyer/layout";
import { FLYER_LAYOUTS, type FlyerLayoutId } from "@/lib/flyer/model";

/** Los tres diseños en miniatura, dibujados con el contenido del volante que se edita. */
export function FlyerLayoutPicker({ art, photoUrl, disabled, onChange }: {
  art: FlyerArt;
  photoUrl: (id: string) => string | undefined;
  disabled: boolean;
  onChange: (layout: FlyerLayoutId) => void;
}) {
  const options = useMemo(() => FLYER_LAYOUTS.map((option) => ({ ...option, arts: [{ ...art, layout: option.id }] })), [art]);
  return <section className="space-y-3">
    <h3 className="form-dialog-section-title border-b pb-1 !text-sm">Diseño</h3>
    <div role="group" aria-label="Diseño del volante" className="grid grid-cols-3 gap-2 sm:gap-3">
      {options.map((option) => {
        const active = option.id === art.layout;
        return <button key={option.id} type="button" data-flyer-layout={option.id} aria-pressed={active} aria-label={`Diseño ${option.name}`} disabled={disabled} onClick={() => onChange(option.id)}
          className={`overflow-hidden rounded-lg border-2 bg-card text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${active ? "border-primary" : "border-border hover:border-border-strong"}`}>
          <FlyerPreview arts={option.arts} selected={0} only thumbnail onSelect={() => undefined} photoUrl={photoUrl} className="h-auto w-full" />
          <span className={`block border-t px-1 py-1.5 text-xs font-semibold ${active ? "bg-primary text-primary-foreground" : ""}`}>{option.name}</span>
        </button>;
      })}
    </div>
    <p className="text-xs text-muted-foreground">{FLYER_LAYOUTS.find((option) => option.id === art.layout)?.hint} Puedes cambiarlo sin perder lo que escribiste.</p>
  </section>;
}
