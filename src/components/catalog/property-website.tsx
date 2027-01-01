"use client";

import { toast } from "@/components/effects/signals";
import { useState } from "react";
import { InlineField } from "@/components/ui/inline-field";
import type { PropertyPage } from "@/lib/inventory-landing";
import { webHref } from "@/lib/safe-url";

const ACTION = "inline-flex shrink-0 items-center rounded-sm text-xs font-medium text-primary underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11 max-md:px-2 max-md:text-sm";

/**
 * «Sitio web» de una ficha. Sin nada escrito a mano muestra el enlace de la
 * propiedad en la página del negocio, con el número de su asesor.
 */
export function PropertyWebsite({ written, page, onSave }: {
  written: string | null;
  page?: PropertyPage | null;
  /** Sin él es de solo lectura. */
  onSave?: (value: string) => Promise<void>;
}) {
  const [copied, setCopied] = useState("");
  const manual = written?.trim() ?? "";
  const href = manual ? webHref(manual) : page?.url ?? null;
  if (!onSave && !href) return null;
  const note = copied === "error"
    ? "Tu navegador no dejó copiar. Ábrelo y copia la dirección."
    : manual ? (page?.url ? "Escrito a mano. Bórralo para usar el enlace de tu página." : "") : page?.note ?? "";

  async function copy(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(link);
      toast("Enlace copiado");
    } catch {
      setCopied("error");
    }
  }

  return (
    <div>
      <InlineField
        label="Sitio web" kind="url" value={manual} limit={1024}
        display={manual || page?.url?.replace(/^https?:\/\//, "")}
        placeholder={page?.url ? "Vacío: usa el enlace de tu página" : undefined}
        onSave={onSave}
        action={href ? (
          <span className="flex gap-3 max-md:gap-1">
            <button type="button" className={ACTION} onClick={() => void copy(href)}>{copied === href ? "Copiado" : "Copiar"}</button>
            <a className={ACTION} href={href} target="_blank" rel="noopener noreferrer">Abrir</a>
          </span>
        ) : undefined}
      />
      {note && <p role={copied === "error" ? "alert" : undefined} className="text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}
