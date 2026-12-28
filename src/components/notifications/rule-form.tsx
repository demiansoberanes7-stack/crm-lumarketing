"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { TEXT_FIELDS, fillText, EVENT_TYPES, MODULES, OPERATORS, PRIORITIES, PRIORITY_LABELS, eventDefinition, operatorsFor, type EventType, type ModuleKey, type Operator, type RuleCondition } from "@/lib/notifications/catalog";
import { request } from "./api";
import { Check, DurationField, Field, ScheduleField, selectClass } from "./fields";
import type { Overview, Rule } from "./notification-settings";

type Draft = Omit<Rule, "id" | "systemKey" | "scope" | "summary">;
type Preview = { summary: string; recipients: string[]; includesResponsible: boolean; matchedEvents: number | null; days: number };

const NEW_RULE: Draft = {
  name: "", description: null, eventType: "lead.created", match: "all", conditions: [], thresholdMinutes: null, minCount: 1, windowMinutes: null,
  titleText: null, bodyText: null, priority: "media", recipients: { responsible: true, admins: false, groupIds: [], userIds: [] }, schedule: null, channels: ["email", "push"], cooldownMinutes: 30, maxPerDay: 20, active: true,
};

/** Ejemplos inventados para la vista previa. */
const SAMPLES: Partial<Record<ModuleKey, { label: string; detail: string }>> = {
  insumos: { label: "Harina de trigo", detail: "Quedan 1 kg y el mínimo es 2" },
  finanzas: { label: "Ana López", detail: "$5,000.00" },
  cotizaciones: { label: "COT-0012 de Ana López", detail: "$1,200,000.00" },
  tareas: { label: "Llamar a Ana López", detail: "Vence hoy" },
  calendario: { label: "Ana López", detail: "Mañana a las 10:00 a.m." },
};

function OwnText({ id, label, max, value, placeholder, onChange }: { id: string; label: string; max: number; value: string | null; placeholder: string; onChange: (value: string | null) => void }) {
  return (
    <div className="space-y-1.5">
      <Field id={id} label={label}><Input id={id} maxLength={max} value={value ?? ""} placeholder={placeholder} onChange={(e) => onChange(e.target.value || null)} /></Field>
      <div className="flex gap-2">
        {Object.entries(TEXT_FIELDS).map(([key, name]) => (
          <button key={key} type="button" aria-label={`Agregar ${name} al ${label.toLowerCase()}`} className="min-h-10 rounded-full border px-3 text-sm font-medium" onClick={() => onChange(`${value ?? ""}${value ? " " : ""}${key}`.slice(0, max))}>+ {name}</button>
        ))}
      </div>
    </div>
  );
}

export function RuleForm({ rule, overview, onClose, onSaved }: { rule: Rule | null; overview: Overview; onClose: () => void; onSaved: () => Promise<void> }) {
  const [draft, setDraft] = useState<Draft>(() => {
    if (!rule) return NEW_RULE;
    const { name, description, eventType, match, conditions, thresholdMinutes, minCount, windowMinutes, priority, recipients, titleText, bodyText, schedule, channels, cooldownMinutes, maxPerDay, active } = rule;
    return { name, description, eventType, match, conditions, thresholdMinutes, minCount, windowMinutes, priority, recipients, titleText, bodyText, schedule, channels, cooldownMinutes, maxPerDay, active };
  });
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const event = eventDefinition(draft.eventType);
  const fields = Object.entries(event.fields);
  const sample = SAMPLES[event.module] ?? { label: "Ana López", detail: "Hola, me interesa la casa" };
  const platform = event.scope === "plataforma";
  const change = (next: Partial<Draft>) => { setDraft((current) => ({ ...current, ...next })); setPreview(null); };
  const recipients = (next: Partial<Draft["recipients"]>) => change({ recipients: { ...draft.recipients, ...next } });
  const toggle = (list: string[], id: string, on: boolean) => on ? [...list, id] : list.filter((item) => item !== id);
  const condition = (index: number, next: RuleCondition) => change({ conditions: draft.conditions.map((item, i) => i === index ? next : item) });

  function chooseEvent(eventType: EventType) {
    const next = eventDefinition(eventType);
    change({
      eventType, conditions: [], thresholdMinutes: next.threshold?.defaultMinutes ?? null, priority: next.priority,
      ...(next.scope === "plataforma" ? { recipients: { responsible: false, admins: true, groupIds: [], userIds: [] } } : {}),
    });
  }
  function emptyCondition(field: string): RuleCondition {
    const definition = event.fields[field]!;
    const numeric = definition.type === "number" || definition.type === "money";
    return { field, operator: numeric ? "gte" : "eq", value: numeric ? 0 : Object.keys(definition.options ?? {})[0] ?? "" };
  }

  async function review() {
    setBusy(true);
    const result = await request<Preview>("/api/settings/notifications/rules/preview", "POST", draft);
    setBusy(false);
    if (result.ok) { setPreview(result.data); setError(""); } else setError(result.message);
  }
  async function save(submit: React.FormEvent) {
    submit.preventDefault();
    setBusy(true);
    const result = await request(rule ? `/api/settings/notifications/rules/${rule.id}` : "/api/settings/notifications/rules", rule ? "PUT" : "POST", draft);
    setBusy(false);
    if (!result.ok) { setError(result.message); return; }
    await onSaved();
  }

  return (
    <form onSubmit={save} className="space-y-6">
      <h3 className="text-lg font-semibold">{rule ? "Editar regla" : "Nueva regla"}</h3>
      <Field id="rule-name" label="Nombre"><Input id="rule-name" required minLength={3} maxLength={120} value={draft.name} onChange={(e) => change({ name: e.target.value })} /></Field>
      <Field id="rule-description" label="Descripción (opcional)"><Input id="rule-description" maxLength={500} value={draft.description ?? ""} onChange={(e) => change({ description: e.target.value || null })} /></Field>

      <fieldset className="space-y-3">
        <legend className="mb-2 text-sm font-semibold">Cuándo avisar</legend>
        <Field id="rule-event" label="Evento" hint={rule?.systemKey ? "El evento de una regla incluida no se cambia. Para otro evento, crea una regla nueva." : undefined}>
          <select id="rule-event" className={selectClass} disabled={Boolean(rule?.systemKey)} value={draft.eventType} onChange={(e) => chooseEvent(e.target.value as EventType)}>
            {(Object.keys(MODULES) as ModuleKey[]).map((key) => {
              const types = EVENT_TYPES.filter((type) => eventDefinition(type).module === key && overview.scopes.includes(eventDefinition(type).scope));
              return types.length > 0 && <optgroup key={key} label={MODULES[key]}>{types.map((type) => <option key={type} value={type}>{eventDefinition(type).label}</option>)}</optgroup>;
            })}
          </select>
        </Field>
        {event.threshold && (
          <DurationField key={draft.eventType} id="rule-threshold" label={event.threshold.label.replace("Minutos", "Tiempo")} hint={event.threshold.defaultMinutes === 0 ? "Con 0 se avisa al momento." : undefined} minutes={draft.thresholdMinutes ?? 0} onChange={(thresholdMinutes) => change({ thresholdMinutes })} />
        )}
        {fields.length > 0 && (
          <div className="space-y-2">
            {draft.conditions.length > 1 && (
              <select aria-label="Cómo se combinan las condiciones" className={selectClass} value={draft.match} onChange={(e) => change({ match: e.target.value as Draft["match"] })}>
                <option value="all">Deben cumplirse todas las condiciones</option>
                <option value="any">Basta con que se cumpla una</option>
              </select>
            )}
            {draft.conditions.map((item, index) => {
              const definition = event.fields[item.field];
              if (!definition) return null;
              const numeric = definition.type === "number" || definition.type === "money";
              return (
                <div key={index} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
                  <select aria-label={`Dato de la condición ${index + 1}`} className={selectClass} value={item.field} onChange={(e) => condition(index, emptyCondition(e.target.value))}>
                    {fields.map(([key, field]) => <option key={key} value={key}>{field.label}</option>)}
                  </select>
                  <select aria-label={`Comparación de la condición ${index + 1}`} className={selectClass} value={item.operator} onChange={(e) => condition(index, { ...item, operator: e.target.value as Operator })}>
                    {operatorsFor(definition.type).map((key) => <option key={key} value={key}>{OPERATORS[key]}</option>)}
                  </select>
                  {definition.options ? (
                    <select aria-label={`Valor de la condición ${index + 1}`} className={selectClass} value={String(item.value)} onChange={(e) => condition(index, { ...item, value: e.target.value })}>
                      {Object.entries(definition.options).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                    </select>
                  ) : numeric ? (
                    // El dinero se guarda en centavos y se escribe en pesos.
                    <NumberInput aria-label={`Valor de la condición ${index + 1}`} min={0} decimals={definition.type === "money" ? 2 : 0}
                      value={definition.type === "money" ? Number(item.value) / 100 : item.value}
                      onValueChange={(value) => condition(index, { ...item, value: definition.type === "money" ? Math.round(Number(value || 0) * 100) : Number(value || 0) })} />
                  ) : (
                    <Input aria-label={`Valor de la condición ${index + 1}`} required maxLength={120} value={String(item.value)} onChange={(e) => condition(index, { ...item, value: e.target.value })} />
                  )}
                  <Button type="button" size="icon" variant="ghost" className="h-10 w-10" aria-label={`Quitar la condición ${index + 1}`} onClick={() => change({ conditions: draft.conditions.filter((_, i) => i !== index) })}><X className="h-4 w-4" /></Button>
                </div>
              );
            })}
            {draft.conditions.length < 8 && <Button type="button" size="lg" variant="outline" onClick={() => change({ conditions: [...draft.conditions, emptyCondition(fields[0]![0])] })}><Plus className="h-4 w-4" /> Agregar condición</Button>}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="rule-count" label="Veces que debe ocurrir"><NumberInput id="rule-count" decimals={0} min={1} max={1000} value={draft.minCount} onValueChange={(value) => { const minCount = Number(value || 0); change({ minCount, windowMinutes: minCount > 1 ? draft.windowMinutes ?? 60 : null }); }} /></Field>
          {draft.minCount > 1 && <DurationField id="rule-window" label="Dentro de" minutes={draft.windowMinutes ?? 60} onChange={(windowMinutes) => change({ windowMinutes })} />}
        </div>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="mb-1 text-sm font-semibold">Qué dice el aviso</legend>
        <p className="text-sm text-text-2">Vacío, se usa el texto del CRM. Toca «Nombre» o «Detalle» para que el aviso ponga el cliente, el insumo y sus datos.</p>
        <OwnText id="rule-title-text" label="Título" max={120} value={draft.titleText} placeholder={`${event.label}: {nombre}`} onChange={(titleText) => change({ titleText })} />
        <OwnText id="rule-body-text" label="Mensaje" max={300} value={draft.bodyText} placeholder="{detalle}" onChange={(bodyText) => change({ bodyText })} />
        <div className="rounded-xl border bg-subtle p-3" aria-label="Así se verá">
          <p className="text-xs text-text-3">Así se verá</p>
          <p className="mt-1 break-words text-sm font-semibold">{fillText(draft.titleText ?? `${event.label}: {nombre}`, sample)}</p>
          <p className="break-words text-sm text-text-2">{fillText(draft.bodyText ?? "{detalle}", sample)}</p>
        </div>
      </fieldset>

      <Field id="rule-priority" label="Prioridad" hint="Las informativas no encienden el contador. Las críticas llegan a cualquier hora y nadie puede silenciarlas.">
        <select id="rule-priority" className={selectClass} value={draft.priority} onChange={(e) => change({ priority: e.target.value as Draft["priority"] })}>
          {PRIORITIES.map((key) => <option key={key} value={key}>{PRIORITY_LABELS[key]}</option>)}
        </select>
      </Field>

      <fieldset>
        <legend className="mb-1 text-sm font-semibold">A quién</legend>
        {platform ? <p className="text-sm text-text-2">Este evento es de toda la plataforma: solo lo recibe el dueño de la instancia.</p> : (
          <>
            <Check checked={draft.recipients.responsible} onChange={(responsible) => recipients({ responsible })}>Persona responsable (su asesor o a quien se le asignó)</Check>
            <Check checked={draft.recipients.admins} onChange={(admins) => recipients({ admins })}>Administradores</Check>
            {overview.groups.map((group) => (
              <Check key={group.id} checked={draft.recipients.groupIds.includes(group.id)} onChange={(on) => recipients({ groupIds: toggle(draft.recipients.groupIds, group.id, on) })}>
                Grupo {group.name}{group.userIds.length === 0 ? " (sin personas)" : ""}
              </Check>
            ))}
            <details className="mt-1">
              <summary className="cursor-pointer py-2.5 text-sm font-medium">Personas específicas{draft.recipients.userIds.length > 0 ? ` (${draft.recipients.userIds.length})` : ""}</summary>
              {overview.team.map((person) => (
                <Check key={person.userId} checked={draft.recipients.userIds.includes(person.userId)} onChange={(on) => recipients({ userIds: toggle(draft.recipients.userIds, person.userId, on) })}>{person.name}</Check>
              ))}
            </details>
            <p className="mt-1 text-xs text-text-3">Llega a la campana del CRM. Si nadie de la lista puede ver el registro, el aviso va a los administradores.</p>
          </>
        )}
      </fieldset>

      <fieldset>
        <legend className="mb-1 text-sm font-semibold">Por dónde</legend>
        <p className="text-sm text-text-2">Siempre llega a la campana del CRM. Además:</p>
        <Check checked={draft.channels.includes("email")} onChange={(on) => change({ channels: toggle(draft.channels, "email", on) as Draft["channels"] })}>Correo, a la lista de la sección Correos</Check>
        <Check checked={draft.channels.includes("push")} onChange={(on) => change({ channels: toggle(draft.channels, "push", on) as Draft["channels"] })}>Celular o computadora de quien activó los avisos</Check>
      </fieldset>

      <Field id="rule-schedule" label="Horario" hint="Lo que ocurra fuera del horario se avisa al empezar el siguiente.">
        <ScheduleField id="rule-schedule" value={draft.schedule} onChange={(schedule) => change({ schedule })} always="A cualquier hora" limited="Solo en un horario" />
      </Field>

      <div className="grid gap-3 sm:grid-cols-2">
        <DurationField id="rule-cooldown" label="Espera entre avisos iguales" hint="0 = avisar siempre." minutes={draft.cooldownMinutes} onChange={(cooldownMinutes) => change({ cooldownMinutes })} />
        <Field id="rule-max" label="Máximo al día por persona"><NumberInput id="rule-max" decimals={0} min={1} max={200} value={draft.maxPerDay} onValueChange={(value) => change({ maxPerDay: Number(value || 0) })} /></Field>
      </div>

      <Check checked={draft.active} onChange={(active) => change({ active })}>Regla activa</Check>

      {preview && (
        <section aria-live="polite" aria-label="Vista previa" className="space-y-1 rounded-lg border bg-subtle p-3 text-sm">
          <p className="font-medium">{preview.summary}</p>
          <p className="text-text-2">Hoy llegaría a: {[...(preview.includesResponsible ? ["la persona responsable de cada registro"] : []), ...preview.recipients].join(", ") || "los administradores"}.</p>
          <p className="text-text-2">
            {preview.matchedEvents === null ? "El CRM lo revisa cada minuto." : `En los últimos ${preview.days} días ocurrió ${preview.matchedEvents} ${preview.matchedEvents === 1 ? "vez" : "veces"}.`}
          </p>
        </section>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="lg" disabled={busy}>Guardar regla</Button>
        <Button type="button" size="lg" variant="outline" disabled={busy} onClick={() => void review()}>Ver qué haría</Button>
        <Button type="button" size="lg" variant="ghost" onClick={onClose}>Cancelar</Button>
      </div>
    </form>
  );
}
