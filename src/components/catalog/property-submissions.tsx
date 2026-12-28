"use client";

import { useCallback, useEffect, useState } from "react";
import { Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm";
import { formatMoneyCents } from "@/lib/money";
import { isGoogleMapsUrl } from "@/lib/google-maps-location";
import type { SubmissionDto } from "@/lib/property-submission";

type Data = { pending: SubmissionDto[]; approved: SubmissionDto[] };

/**
 * Propiedades que mandó el público desde la página: esperan aquí hasta que
 * administración las publica o las rechaza. Sin ninguna, no ocupa lugar.
 */
export function PropertySubmissions({ onChanged, onOpen }: { onChanged: () => void; onOpen: (productId: string) => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/catalog/submissions").catch(() => null);
    const next = res?.ok ? await res.json().catch(() => null) as Data | null : null;
    if (Array.isArray(next?.pending)) setData(next);
  }, []);

  useEffect(() => {
    void load();
    // El aviso de «Propiedad por aprobar» llega directo a la revisión.
    if (new URLSearchParams(window.location.search).get("porAprobar")) setOpen(true);
    const refresh = () => void load();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);

  async function review(item: SubmissionDto, action: "aprobar" | "rechazar") {
    if (action === "rechazar" && !(await confirmAction({ title: `¿Rechazar «${item.title}»?`, description: "Se borran la ficha, sus fotos y los datos de quien la mandó. No se puede deshacer.", confirmLabel: "Rechazar", tone: "danger" }))) return;
    setBusy(item.id);
    setError("");
    const res = await fetch(`/api/catalog/submissions/${item.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) }).catch(() => null);
    const body = await res?.json().catch(() => null) as { error?: { message?: string } } | null;
    setBusy(null);
    if (!res?.ok) setError(body?.error?.message ?? "No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.");
    await load();
    onChanged();
  }

  if (!data || (!data.pending.length && !data.approved.length)) return null;
  const count = data.pending.length;
  const sender = (item: SubmissionDto) => (
    <p className="text-[13px] text-text-2">
      {item.sender.name}
      {item.sender.phone && <> · <a href={`tel:${item.sender.phone.replace(/[^\d+]/g, "")}`} className="inline-flex min-h-9 items-center gap-1 font-medium text-foreground underline"><Phone className="h-3.5 w-3.5" aria-hidden />{item.sender.phone}</a></>}
      {item.sender.email && <> · <a href={`mailto:${item.sender.email}`} className="break-all underline">{item.sender.email}</a></>}
    </p>
  );
  return (
    <>
      {count > 0 ? (
        <div data-submissions className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warning-soft bg-warning-tint px-4 py-3">
          <p className="text-sm font-semibold text-warning-text">{count === 1 ? "Una propiedad espera tu aprobación" : `${count} propiedades esperan tu aprobación`}</p>
          <Button className="h-11" onClick={() => setOpen(true)}>Revisar</Button>
        </div>
      ) : (
        <button type="button" data-phone-extra className="mb-3 min-h-9 text-[13px] font-medium text-text-2 underline" onClick={() => setOpen(true)}>Propiedades que mandó el público</button>
      )}
      {open && (
        <div className="sheet-overlay fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-overlay p-4" onClick={() => setOpen(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="submissions-title" className="sheet w-full max-w-2xl rounded-lg border bg-card p-5 shadow-xl" onClick={(event) => event.stopPropagation()}>
            <h3 id="submissions-title" className="sheet-head mb-1 font-semibold">Propiedades por aprobar</h3>
            <p className="mb-4 text-sm text-text-2">Las mandó el público desde tu página. Nadie más las ve hasta que las publiques.</p>
            {error && <p role="alert" className="mb-3 text-sm text-danger-text">{error}</p>}
            {count === 0 && <p className="py-4 text-sm text-text-2">No hay ninguna esperando.</p>}
            <ul className="space-y-3">
              {data.pending.map((item) => (
                <li key={item.id} data-submission className="rounded-2xl border p-3">
                  {item.photos.length > 0 && (
                    <div className="mb-3 flex gap-2 overflow-x-auto" tabIndex={0} role="group" aria-label={`Fotos de ${item.title}`}>
                      {item.photos.map((url, index) => (
                        // eslint-disable-next-line @next/next/no-img-element -- foto servida desde MEDIA_DIR
                        <img key={url} src={url} alt={`Foto ${index + 1}`} loading="lazy" className="h-28 w-36 shrink-0 rounded-xl object-cover" />
                      ))}
                    </div>
                  )}
                  <p className="font-semibold">{item.title}</p>
                  <p className="text-lg font-bold tabular-nums">{formatMoneyCents(item.priceCents, item.currency)}</p>
                  {item.location && <p className="text-[13px] text-text-2">{item.location}</p>}
                  {item.mapsUrl && isGoogleMapsUrl(item.mapsUrl) && <a href={item.mapsUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">Ver en Google Maps</a>}
                  {item.description && <p className="mt-1 line-clamp-4 whitespace-pre-line break-words text-sm">{item.description}</p>}
                  <div className="mt-2 border-t pt-2">{sender(item)}</div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button className="h-11 flex-1" disabled={busy !== null} onClick={() => void review(item, "aprobar")}>{busy === item.id ? "Guardando…" : "Publicar"}</Button>
                    <Button className="h-11 flex-1" variant="outline" disabled={busy !== null} onClick={() => { setOpen(false); onOpen(item.productId!); }}>Ver o corregir</Button>
                    <Button className="h-11" variant="ghost" disabled={busy !== null} onClick={() => void review(item, "rechazar")}>Rechazar</Button>
                  </div>
                </li>
              ))}
            </ul>
            {data.approved.length > 0 && (
              <details className="mt-4">
                <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold">Ya publicadas ({data.approved.length})</summary>
                <ul className="divide-y">{data.approved.map((item) => <li key={item.id} className="py-2"><p className="text-sm font-medium">{item.title}</p>{sender(item)}</li>)}</ul>
              </details>
            )}
            <div className="sheet-foot mt-5 flex justify-end"><Button variant="outline" onClick={() => setOpen(false)}>Cerrar</Button></div>
          </div>
        </div>
      )}
    </>
  );
}
