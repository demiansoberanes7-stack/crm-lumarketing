"use client";

import { useId, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SPECIALTIES } from "@/lib/lead-distribution";
import { cn } from "@/lib/utils";

/** Una casilla con su explicación; todo el renglón se puede tocar. */
export function CheckRow({ label, help, checked, onChange, disabled }: { label: ReactNode; help?: ReactNode; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean }) {
  return (
    <label className={cn("flex min-h-11 items-start gap-3 py-2 text-sm", disabled && "opacity-60")}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} className="mt-0.5 h-5 w-5 shrink-0" />
      <span className="min-w-0"><span className="font-medium">{label}</span>{help && <span className="block text-xs leading-snug text-text-2">{help}</span>}</span>
    </label>
  );
}

export function SpecialtyPicker({ value, onChange, label }: { value: string[]; onChange: (value: (typeof SPECIALTIES)[number][]) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {SPECIALTIES.map((item) => {
        const on = value.includes(item);
        return (
          <button key={item} type="button" aria-pressed={on} onClick={() => onChange(SPECIALTIES.filter((other) => (other === item ? !on : value.includes(other))))}
            className={cn("min-h-11 rounded-full border px-3 text-sm sm:min-h-9", on ? "border-brand bg-brand font-medium text-brand-fg" : "border-border-strong text-text-2 hover:bg-accent")}>
            {item}
          </button>
        );
      })}
    </div>
  );
}

/** Zonas escritas una por una. Lo que quede sin agregar entra al salir del campo. */
export function ZonePicker({ value, onChange, label }: { value: string[]; onChange: (value: string[]) => void; label: string }) {
  const [draft, setDraft] = useState("");
  const id = useId();
  const add = () => {
    const next = draft.split(",").map((item) => item.trim().slice(0, 60)).filter((item) => item && !value.some((zone) => zone.toLowerCase() === item.toLowerCase()));
    setDraft("");
    if (next.length) onChange([...value, ...new Set(next)].slice(0, 20));
  };
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-sm font-medium">{label}</label>
      <div className="flex gap-2">
        <Input id={id} value={draft} maxLength={200} placeholder="Ej. Playas de Tijuana" onChange={(event) => setDraft(event.target.value)} onBlur={add}
          onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); add(); } }} />
        <Button type="button" variant="outline" onClick={add} disabled={!draft.trim()}>Agregar</Button>
      </div>
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {value.map((zone) => (
            <li key={zone} className="inline-flex items-center rounded-full border bg-card pl-3 text-sm">
              {zone}
              <button type="button" aria-label={`Quitar ${zone}`} onClick={() => onChange(value.filter((item) => item !== zone))} className="grid h-10 w-10 place-items-center text-text-2 hover:text-danger-text sm:h-8 sm:w-8"><X className="h-4 w-4" /></button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
