"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ExternalLink, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { InventoryLanding } from "@/lib/inventory-landing";

/**
 * «Compartir inventario»: enciende la landing pública y da su enlace. Solo
 * administración la enciende o apaga; un asesor la comparte si ya está encendida.
 */
export function ShareInventory({ landing: initial, canManage, properties = true }: { landing: InventoryLanding; canManage: boolean; /** El inventario incluye inmuebles: el público puede mandar los suyos. */ properties?: boolean }) {
  const [landing, setLanding] = useState(initial);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [number, setNumber] = useState(initial.whatsapp ? `+${initial.whatsapp}` : "");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);

  if (!canManage && !landing.enabled) return null;
  const url = open ? new URL(landing.path, window.location.origin).href : "";

  async function save(change: { enabled?: boolean; submissions?: boolean; whatsapp?: string }, problem: string) {
    setSaving(true);
    setError("");
    setCopied(false);
    const response = await fetch("/api/catalog/landing", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(change),
    }).catch(() => null);
    const body = await response?.json().catch(() => null) as (InventoryLanding & { error?: { message?: string } }) | null | undefined;
    setSaving(false);
    if (response?.ok && body) {
      setLanding(body);
      if (change.whatsapp !== undefined) setNumber(body.whatsapp ? `+${body.whatsapp}` : "");
    } else setError(response?.status === 422 && change.whatsapp !== undefined ? "Escribe el número con 10 dígitos, o con + y la lada del país." : problem);
  }
  const toggle = (enabled: boolean) => save({ enabled }, enabled ? "No se pudo activar la página. Inténtalo de nuevo." : "No se pudo apagar la página. Inténtalo de nuevo.");

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // Sin permiso de portapapeles queda seleccionado para copiarlo a mano.
      input.current?.select();
      setError("Tu navegador no dejó copiar. El enlace quedó seleccionado para que lo copies.");
    }
  }

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => { setError(""); setCopied(false); setOpen(true); }}>
        <Share2 className="mr-1.5 h-4 w-4" strokeWidth={1.8} aria-hidden />
        Compartir inventario
      </Button>
      {/* Fuera de la cabecera: en el teléfono sus acciones se guardan al tocar una y se llevaban la ventana. */}
      {open && createPortal(
        <div className="sheet-overlay fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-overlay p-4" onClick={() => setOpen(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="share-inventory-title" className="sheet w-full max-w-md rounded-lg border bg-card p-5 shadow-xl" onClick={(event) => event.stopPropagation()}>
            <h3 id="share-inventory-title" className="sheet-head mb-1 font-semibold">Compartir inventario</h3>
            <p className="mb-4 text-sm text-muted-foreground">
              {landing.enabled
                ? "Cualquiera con este enlace ve tu logo y tu inventario disponible. Se actualiza solo cuando cambias una ficha."
                : "Crea una página web con tu logo y tu inventario disponible. No muestra propietarios, comisiones, asesores ni la calle."}
            </p>
            {landing.enabled && (
              <div className="space-y-2">
                <Input ref={input} readOnly value={url} aria-label="Enlace del inventario" onFocus={(event) => event.target.select()} />
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => void copy()}>{copied ? "Enlace copiado" : "Copiar enlace"}</Button>
                  <a href={url} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-2 rounded-lg border border-border-strong px-4 text-sm font-semibold hover:border-foreground">
                    Abrir página <ExternalLink className="h-4 w-4" aria-hidden />
                  </a>
                </div>
              </div>
            )}
            {landing.enabled && canManage && (
              <form className="mt-4 border-t pt-4 text-sm" onSubmit={(event) => { event.preventDefault(); void save({ whatsapp: number }, "No se pudo guardar el número. Inténtalo de nuevo."); }}>
                <label htmlFor="landing-whatsapp" className="block font-semibold">WhatsApp para recibir mensajes</label>
                <p className="mb-2 text-muted-foreground">
                  {landing.whatsapp ? "Cada propiedad tiene su botón de WhatsApp con este número." : "Guarda un número y cada propiedad tendrá su botón de WhatsApp. El número se verá en la página."}
                </p>
                <div className="flex gap-2">
                  <Input id="landing-whatsapp" type="tel" autoComplete="tel" maxLength={32} placeholder="664 000 0000" value={number} disabled={saving} onChange={(event) => { setNumber(event.target.value); setError(""); }} />
                  <Button type="submit" className="shrink-0" disabled={saving || number.replace(/\D/g, "") === landing.whatsapp}>Guardar</Button>
                </div>
                {landing.whatsapp && (
                  <div className="mt-1 flex flex-wrap gap-x-4">
                    <a href={`https://wa.me/${landing.whatsapp}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-medium underline">Probar el número</a>
                    <button type="button" className="min-h-11 font-medium text-text-2 underline" disabled={saving} onClick={() => void save({ whatsapp: "" }, "No se pudo quitar. Inténtalo de nuevo.")}>Quitar el botón</button>
                  </div>
                )}
              </form>
            )}
            {landing.enabled && canManage && properties && (
              <label className="mt-4 flex min-h-11 cursor-pointer items-start gap-3 border-t pt-4 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 h-5 w-5 shrink-0 accent-primary"
                  checked={landing.submissions}
                  disabled={saving}
                  onChange={(event) => void save({ submissions: event.target.checked }, "No se pudo guardar. Inténtalo de nuevo.")}
                />
                <span>
                  <span className="block font-semibold">Recibir propiedades de otras personas</span>
                  <span className="text-muted-foreground">Agrega a tu página el botón «Publicar mi propiedad». Lo que manden queda en borrador hasta que administración lo apruebe.</span>
                </span>
              </label>
            )}
            {error && <p role="alert" className="mt-3 text-sm text-danger-text">{error}</p>}
            <div className="sheet-foot mt-5 flex flex-wrap justify-end gap-2">
              {canManage && landing.enabled && (
                <Button variant="ghost" disabled={saving} onClick={() => void toggle(false)}>{saving ? "Apagando…" : "Apagar página"}</Button>
              )}
              <Button variant={landing.enabled ? "outline" : "ghost"} onClick={() => setOpen(false)}>Cerrar</Button>
              {!landing.enabled && <Button disabled={saving} onClick={() => void toggle(true)}>{saving ? "Activando…" : "Activar página"}</Button>}
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
