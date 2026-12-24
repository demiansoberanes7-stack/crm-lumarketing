"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useContactTypeLabels } from "@/components/contacts/use-contact-type-labels";
import { normalizeContactPhone } from "@/lib/contact-creation-validation";
import type { ContactType } from "@/lib/contact-type-labels";
import { cn } from "@/lib/utils";
import { CONTACT_KIND_LABELS, type ContactKind, type ContactPickerOption } from "./contact-picker";

export type CreatedContact = ContactPickerOption;

type ApiAnswer = {
  error?: { message?: string };
  contact?: { id: string; name: string; phone?: string | null; assignedUserId?: string | null };
  supplier?: { id: string; name: string; phone: string | null };
} | null;

/** El pipeline de sistema donde se está vendiendo ya dice el tipo. */
const TYPE_OF_PIPELINE: Record<string, ContactType> = { clientes: "cliente", prospectos: "prospecto" };

/**
 * Alta mínima dentro de otro formulario. No es un `<form>` porque vive dentro
 * de uno: por eso Enter se atiende a mano y todos los botones son `button`.
 */
export function QuickContactForm({ initial, kinds, defaultKind, pipeline, onCancel, onCreated }: {
  initial: string;
  kinds: ContactKind[];
  defaultKind?: ContactKind;
  pipeline?: string;
  onCancel: () => void;
  onCreated: (created: CreatedContact) => void;
}) {
  const id = useId();
  const labels = useContactTypeLabels();
  const typedPhone = /^[\d\s()+-]{7,}$/.test(initial.trim());
  const [name, setName] = useState(typedPhone ? "" : initial.trim());
  const [phone, setPhone] = useState(typedPhone ? initial.trim() : "");
  const [kind, setKind] = useState<ContactKind>(
    defaultKind && kinds.includes(defaultKind) ? defaultKind : kinds.includes("prospecto") ? "prospecto" : kinds[0]!
  );
  const fixedType = pipeline ? TYPE_OF_PIPELINE[pipeline] : undefined;
  const [chosenType, setChosenType] = useState<ContactType | null>(null);
  const type = fixedType ?? chosenType ?? (kind === "cliente" ? "cliente" : "prospecto");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [duplicate, setDuplicate] = useState<CreatedContact | null>(null);
  const first = useRef<HTMLInputElement>(null);
  const isSupplier = kind === "proveedor";

  useEffect(() => { first.current?.focus(); }, []);

  async function save() {
    if (busy) return;
    const digits = normalizeContactPhone(phone);
    if (!name.trim()) return setError("Escribe el nombre.");
    if (!isSupplier && (digits.length < 11 || digits.length > 15)) {
      return setError("Escribe el teléfono con código de país. Para México, 52 y los 10 dígitos.");
    }
    setBusy(true);
    setError("");
    setDuplicate(null);
    const res = await fetch(isSupplier ? "/api/suppliers" : "/api/contacts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(isSupplier
        ? { name: name.trim(), phone: phone.trim() || null }
        : { name: name.trim(), phone: digits, isCustomer: kind === "cliente", tipo: type, skipLead: Boolean(pipeline) }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => null) ?? null) as ApiAnswer;
    setBusy(false);
    const saved = data?.supplier ?? data?.contact;
    if (res?.status === 409 && data?.contact) {
      setDuplicate(data.contact);
    } else if (!res?.ok || !saved) {
      setError(data?.error?.message ?? (res ? "No se pudo guardar. Intenta de nuevo." : "No hay conexión. Revisa tu internet e intenta de nuevo."));
    } else {
      onCreated({ ...saved, kind });
    }
  }

  const field = "h-11 text-base sm:h-10 sm:text-sm";
  return (
    <div
      role="group"
      aria-label="Agregar contacto"
      data-quick-contact
      className="space-y-3 rounded-lg border border-border-strong bg-card p-3"
      onKeyDown={(event) => {
        if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
          event.preventDefault();
          void save();
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      {kinds.length > 1 && (
        <div role="group" aria-label="Se guarda como" className="flex flex-wrap gap-2">
          {kinds.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={kind === option}
              onClick={() => { setKind(option); setError(""); setDuplicate(null); }}
              className={cn(
                "min-h-11 flex-1 rounded-lg border px-3 text-sm font-medium sm:min-h-10",
                kind === option ? "border-foreground bg-foreground text-background" : "border-border-strong text-text-2 hover:border-foreground"
              )}
            >
              {CONTACT_KIND_LABELS[option]}
            </button>
          ))}
        </div>
      )}
      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor={`${id}-name`}>Nombre</label>
        <Input ref={first} id={`${id}-name`} className={field} maxLength={isSupplier ? 255 : 120} autoComplete="off" value={name} onChange={(event) => setName(event.target.value)} />
      </div>
      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor={`${id}-phone`}>{isSupplier ? "Teléfono (opcional)" : "Teléfono con código de país"}</label>
        <Input id={`${id}-phone`} className={field} type="tel" maxLength={30} autoComplete="off" placeholder="52 664 123 4567" value={phone} onChange={(event) => setPhone(event.target.value)} />
      </div>
      {!isSupplier && !fixedType && (
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor={`${id}-type`}>Tipo de contacto</label>
          <select id={`${id}-type`} className={cn(field, "w-full rounded-md border border-input bg-background px-3")} value={type} onChange={(event) => setChosenType(event.target.value as ContactType)}>
            {(Object.keys(labels) as ContactType[]).map((key) => <option key={key} value={key}>{labels[key]}</option>)}
          </select>
        </div>
      )}
      {duplicate && (
        <div className="rounded-md border border-warning-soft bg-warning-tint p-3 text-sm text-warning-text">
          <p>Ese teléfono ya es de <strong>{duplicate.name}</strong>.</p>
          <Button type="button" size="sm" variant="secondary" className="mt-2" onClick={() => onCreated(duplicate)}>Usar a {duplicate.name}</Button>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>Cancelar</Button>
        <Button type="button" disabled={busy} onClick={() => void save()}>{busy ? "Guardando…" : `Guardar ${CONTACT_KIND_LABELS[kind].toLowerCase()}`}</Button>
      </div>
    </div>
  );
}
