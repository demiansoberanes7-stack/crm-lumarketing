"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberInput } from "@/components/ui/number-input";
import type { NotificationSchedule } from "@/lib/notifications/catalog";
import { cn } from "@/lib/utils";

export const selectClass = "h-10 w-full rounded-md border bg-background px-3 text-sm";

export function Field({ id, label, hint, children, className }: { id: string; label: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0 space-y-1", className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-text-3">{hint}</p>}
    </div>
  );
}

export function Check({ checked, onChange, children, disabled }: { checked: boolean; onChange: (checked: boolean) => void; children: React.ReactNode; disabled?: boolean }) {
  return (
    <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm">
      <input type="checkbox" className="h-4 w-4 shrink-0 accent-[var(--brand)]" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <span className="min-w-0 break-words">{children}</span>
    </label>
  );
}

const UNITS = { minutos: 1, horas: 60, días: 1440 } as const;
type Unit = keyof typeof UNITS;

/** Se guarda en minutos; se escribe en la unidad que resulte natural. */
export function DurationField({ id, label, hint, minutes, onChange }: { id: string; label: string; hint?: string; minutes: number; onChange: (minutes: number) => void }) {
  const [unit, setUnit] = useState<Unit>(minutes > 0 && minutes % 1440 === 0 ? "días" : minutes > 0 && minutes % 60 === 0 ? "horas" : "minutos");
  return (
    <Field id={id} label={label} hint={hint}>
      <div className="flex gap-2">
        <NumberInput id={id} decimals={0} min={0} value={String(Math.round((minutes / UNITS[unit]) * 100) / 100)} onValueChange={(value) => onChange(Math.round(Number(value || 0) * UNITS[unit]))} />
        <select aria-label={`Unidad de ${label.toLowerCase()}`} className={cn(selectClass, "w-28 shrink-0")} value={unit}
          onChange={(event) => { const next = event.target.value as Unit; onChange(Math.round((minutes / UNITS[unit]) * UNITS[next])); setUnit(next); }}>
          {Object.keys(UNITS).map((name) => <option key={name}>{name}</option>)}
        </select>
      </div>
    </Field>
  );
}

const DAYS = [[1, "Lun"], [2, "Mar"], [3, "Mié"], [4, "Jue"], [5, "Vie"], [6, "Sáb"], [0, "Dom"]] as const;
const WORKDAY: NotificationSchedule = { days: [1, 2, 3, 4, 5], from: "09:00", to: "18:00" };

export function ScheduleField({ id, value, onChange, always, limited }: {
  id: string; value: NotificationSchedule | null; onChange: (value: NotificationSchedule | null) => void; always: string; limited: string;
}) {
  return (
    <div className="space-y-2">
      <select id={id} className={selectClass} value={value ? "limited" : "always"} onChange={(event) => onChange(event.target.value === "limited" ? WORKDAY : null)}>
        <option value="always">{always}</option>
        <option value="limited">{limited}</option>
      </select>
      {value && (
        <>
          <div role="group" aria-label="Días" className="flex flex-wrap gap-1.5">
            {DAYS.map(([day, name]) => {
              const on = value.days.includes(day);
              return (
                <button key={day} type="button" aria-pressed={on}
                  onClick={() => onChange({ ...value, days: on ? value.days.filter((item) => item !== day) : [...value.days, day] })}
                  className={cn("min-h-10 min-w-12 rounded-md border px-2 text-sm", on ? "border-brand bg-brand-tint font-semibold text-brand-text" : "text-text-2 hover:bg-accent")}>
                  {name}
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field id={`${id}-from`} label="Desde"><Input id={`${id}-from`} type="time" value={value.from} onChange={(event) => onChange({ ...value, from: event.target.value })} /></Field>
            <Field id={`${id}-to`} label="Hasta"><Input id={`${id}-to`} type="time" value={value.to} onChange={(event) => onChange({ ...value, to: event.target.value })} /></Field>
          </div>
        </>
      )}
    </div>
  );
}

export function Tabs<T extends string>({ label, tabs, active, onChange }: { label: string; tabs: Record<T, string>; active: T; onChange: (tab: T) => void }) {
  return (
    <div role="group" data-swipe-tabs aria-label={label} className="flex gap-1 overflow-x-auto border-b">
      {(Object.keys(tabs) as T[]).map((tab) => (
        <button key={tab} type="button" aria-pressed={tab === active} onClick={() => onChange(tab)}
          className={cn("min-h-11 shrink-0 border-b-2 px-3 text-sm font-semibold", tab === active ? "border-brand text-foreground" : "border-transparent text-text-2 hover:text-foreground")}>
          {tabs[tab]}
        </button>
      ))}
    </div>
  );
}
