"use client";

import { Building2, ImagePlus, Trash2 } from "lucide-react";
import { request } from "@/components/catalog/flyer-editor-shell";
import { Button } from "@/components/ui/button";
import { resolveLogo, type FlyerLogoChoice } from "@/lib/flyer/model";
import type { FlyerLogo } from "@/lib/flyer/pen";

/** Logo del volante: el de la empresa sale solo; se puede quitar, cambiar o dejar sin logo. */
export function FlyerLogoField({ value, businessLogo, busy, run, onChange }: {
  value: FlyerLogoChoice;
  businessLogo: FlyerLogo | null;
  busy: boolean;
  run: (action: () => Promise<string>) => Promise<boolean>;
  onChange: (value: FlyerLogoChoice) => void;
}) {
  const logo = resolveLogo(value, businessLogo);

  function upload(file: File | undefined) {
    if (!file) return;
    void run(async () => {
      const form = new FormData();
      form.set("file", file);
      onChange((await request<{ logo: Exclude<FlyerLogoChoice, string> }>("/api/volantes/logos", "POST", form)).logo);
      return "Logo agregado.";
    });
  }

  return <div className="col-span-full space-y-2" data-flyer-logo-field={value === "auto" ? (logo ? "empresa" : "sin-logo-de-empresa") : value === "none" ? "ninguno" : "propio"}>
    <p className="text-xs font-medium">Logo</p>
    <div className="flex flex-wrap items-center gap-2">
      {/* eslint-disable-next-line @next/next/no-img-element -- imagen privada servida con sesión; el optimizador no la puede leer. */}
      {logo && <img src={`/api/volantes/logos/${logo.id}`} alt="Logo del volante" className={`h-14 w-24 rounded-md border object-contain p-1 ${logo.light ? "bg-brand" : "bg-white"}`} />}
      <label className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-border-strong px-4 text-sm font-semibold focus-within:ring-2 focus-within:ring-ring max-md:h-11 ${busy ? "pointer-events-none opacity-50" : "hover:border-foreground"}`}>
        <ImagePlus className="h-4 w-4" aria-hidden /> {logo ? "Cambiar logo" : "Subir logo"}
        <input id="flyer-logo" type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={busy} onChange={(event) => { upload(event.target.files?.[0]); event.target.value = ""; }} />
      </label>
      {logo && <Button type="button" size="sm" variant="ghost" className="max-md:h-11" disabled={busy} onClick={() => onChange("none")}><Trash2 className="h-3.5 w-3.5" aria-hidden /> Quitar logo</Button>}
      {value !== "auto" && businessLogo && <Button type="button" size="sm" variant="ghost" className="max-md:h-11" disabled={busy} onClick={() => onChange("auto")}><Building2 className="h-3.5 w-3.5" aria-hidden /> Usar el de la empresa</Button>}
    </div>
    <p className="text-xs text-muted-foreground">{
      value === "auto" && logo ? "Es el logo de Datos de empresa. Si lo cambias allá, también cambia aquí."
        : logo ? "Este logo solo se usa en volantes."
          : value === "auto" ? "Aún no hay logo en Datos de empresa. Mientras, se imprime el texto de Marca."
            : "Sin logo: se imprime el texto de Marca. Si también lo borras, no sale nada."}</p>
  </div>;
}
