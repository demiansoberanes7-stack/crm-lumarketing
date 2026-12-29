"use client";

import { useCallback, useEffect, useState } from "react";
import { Handshake, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm";
import { DataFields } from "@/components/ui/data-fields";
import { formatMoneyCents } from "@/lib/money";
import type { ClosingItem } from "@/server/closings/service";
import { ClosingDialog, type ClosingPrefill } from "./closing-dialog";

type Item = Omit<ClosingItem, "earningCents" | "collectedCents"> & { earningCents: number | null; collectedCents: number | null };
type Data = { closings: Item[]; canCharge: boolean; canAssign: boolean };
const day = (value: string) => new Date(value).toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric" });

function useClosings(contactId: string) {
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const res = await fetch(`/api/contacts/${contactId}/cierres`).catch(() => null);
    if (!res?.ok) return setFailed(true);
    setFailed(false);
    setData(await res.json() as Data);
  }, [contactId]);
  useEffect(() => { setData(null); void load(); }, [load]);
  return { data, failed, load };
}

/** Los cierres del cliente: uno por operación. Es lo que cuentan el Dashboard y los reportes. */
export function ClosingsCard({ contactId, name, advisorUserId, closedAt, onChanged, onUnmark }: { contactId: string; name: string; advisorUserId: string | null; closedAt: string | null; onChanged: () => void; onUnmark: () => Promise<void> }) {
  const { data, failed, load } = useClosings(contactId);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const closings = data?.closings ?? [];

  async function remove(item: Item) {
    if (!(await confirmAction({
      title: `¿Quitar el cierre de ${name}?`,
      description: "Deja de contar en el Dashboard y en los reportes. Si su cuenta por cobrar no tiene abonos, se cancela; lo ya cobrado se conserva.",
      confirmLabel: "Quitar cierre", tone: "danger",
    }))) return;
    const res = await fetch(`/api/cierres/${item.id}`, { method: "DELETE" }).catch(() => null);
    setError(res?.ok ? "" : "No se pudo quitar el cierre. Inténtalo de nuevo.");
    await load();
    onChanged();
  }

  return (
    <section className="form-dialog-section mt-4" data-contact-closing aria-label="Cierres">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-sm font-semibold"><Handshake className="h-5 w-5 shrink-0" aria-hidden />Cierres{closings.length > 0 && ` (${closings.length})`}</p>
          {data && closings.length === 0 && (closedAt
            ? <p className="mt-0.5 text-sm text-text-2">Cuenta como cierre desde el {day(closedAt)}. Regístralo para guardar propiedad, monto y asesor. <button type="button" className="min-h-11 font-semibold underline" onClick={() => void onUnmark().catch(() => setError("No se pudo quitar la marca. Inténtalo de nuevo."))}>Quitar marca</button></p>
            : <p className="mt-0.5 text-sm text-text-2">Regístralo cuando se concrete la operación.</p>)}
        </div>
        <Button type="button" variant="outline" className="min-h-11 max-sm:w-full" disabled={!data} onClick={() => setAdding(true)}>Registrar cierre</Button>
      </div>
      {failed && <p role="alert" className="mt-2 text-sm">No se pudieron leer los cierres. <button type="button" className="min-h-11 font-semibold underline" onClick={() => void load()}>Reintentar</button></p>}
      {error && <p role="alert" className="mt-2 text-sm text-danger-text">{error}</p>}
      {closings.length > 0 && <ul className="mt-3 space-y-3">{closings.map((item) => (
        <li key={item.id} data-closing-id={item.id} className="rounded-lg border p-3">
          <div className="flex items-start justify-between gap-2">
            <p className="min-w-0 break-words text-sm font-semibold">{item.propertyName ?? "Operación sin propiedad"}</p>
            <button type="button" aria-label={`Quitar el cierre del ${day(item.closedAt)}`} className="-m-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-text-2 hover:bg-accent" onClick={() => void remove(item)}><Trash2 className="h-4 w-4" aria-hidden /></button>
          </div>
          <DataFields layout="lines" items={[
            { label: "Fecha", value: day(item.closedAt) },
            item.amountCents !== null && { label: "Monto", value: formatMoneyCents(item.amountCents, item.currency) },
            { label: "Asesor", value: item.advisorName ?? "Sin asesor" },
            Boolean(item.earningCents) && { label: "Por cobrar", value: `${formatMoneyCents(item.collectedCents ?? 0, item.currency)} de ${formatMoneyCents(item.earningCents!, item.currency)}` },
            item.notes && { label: "Notas", value: item.notes },
          ]} />
        </li>
      ))}</ul>}
      {adding && data && <ClosingDialog contactId={contactId} contactName={name} prefill={{ advisorUserId }} canCharge={data.canCharge} canAssign={data.canAssign} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); void load(); onChanged(); }} />}
    </section>
  );
}

/** En una oferta o cotización aceptada: registrar su cierre con los datos ya puestos, o decir que ya está. */
export function RegisterClosing({ contactId, contactName, prefill, onSaved }: { contactId: string; contactName: string; prefill: ClosingPrefill; onSaved?: () => void }) {
  const { data, load } = useClosings(contactId);
  const [open, setOpen] = useState(false);
  if (!data) return null;
  const done = data.closings.find((item) => (prefill.offerId ? item.offerId === prefill.offerId : item.quoteId === prefill.quoteId));
  if (done) return <p className="flex min-h-11 items-center gap-2 text-sm font-semibold" data-closing-done><Handshake className="h-5 w-5 shrink-0" aria-hidden />Cierre registrado el {day(done.closedAt)}</p>;
  return <>
    <Button type="button" className="min-h-11 max-sm:w-full" onClick={() => setOpen(true)}><Handshake className="mr-1 h-4 w-4" aria-hidden />Registrar cierre</Button>
    {open && <ClosingDialog contactId={contactId} contactName={contactName} prefill={prefill} canCharge={data.canCharge} canAssign={data.canAssign} onClose={() => setOpen(false)} onSaved={() => { setOpen(false); void load(); onSaved?.(); }} />}
  </>;
}
