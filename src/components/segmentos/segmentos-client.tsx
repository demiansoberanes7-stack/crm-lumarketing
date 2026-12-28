"use client";

import { useCallback, useEffect, useState } from "react";
import { Calculator, Plus, Save, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import {
  SEGMENT_ENTITIES,
  SEGMENT_FIELDS,
  SEGMENT_OPERATORS,
  type SegmentDefinition,
  type SegmentEntity,
  type SegmentField,
  type SegmentOperator,
  type SegmentRule,
} from "@/lib/segments";
import { CREDITS, OPERATIONS, PAYMENTS, TIMELINES } from "@/lib/lead-questions";
import { SUBMISSION_KINDS } from "@/lib/property-submission";
import { cn } from "@/lib/utils";
import { contactTypeOptions } from "@/lib/contact-type-labels";
import { useContactTypeLabels } from "@/components/contacts/use-contact-type-labels";
import { confirmAction } from "@/components/ui/confirm";

const FIELD_LABELS: Record<SegmentField, string> = {
  name: "Nombre", phone: "Teléfono", estado: "Tipo", customerStatus: "Estado cliente",
  source: "Fuente", medium: "Medio", priority: "Prioridad", stageName: "Etapa",
  amountCents: "Monto (MXN)", assignedUserId: "Responsable", archived: "Archivado", isDraft: "Borrador",
  operacion: "Comprar o rentar", tipoInmueble: "Tipo de propiedad", zona: "Zona de interés", presupuesto: "Presupuesto (MXN)",
  formaPago: "Forma de pago", tipoCredito: "Tipo de crédito", plazo: "Para cuándo", campana: "Campaña", visited: "Ya visitó una propiedad",
};
const OPERATOR_LABELS: Record<SegmentOperator, string> = {
  contains: "contiene", equals: "es igual a", not_equals: "es diferente de",
  gt: "mayor que", lt: "menor que", is_empty: "está vacío", is_not_empty: "no está vacío",
};
const plain = (values: readonly string[]) => values.map((value) => ({ value, label: value }));
const FIELD_OPTIONS: Partial<Record<SegmentField, { value: string; label: string }[]>> = {
  customerStatus: [
    { value: "activo", label: "Activo" }, { value: "pausado", label: "Pausado" },
    { value: "cerrado", label: "Cerrado" }, { value: "perdido", label: "Perdido" },
  ],
  source: [
    { value: "referido", label: "Referido" }, { value: "organico", label: "Orgánico" },
    { value: "anuncio", label: "Anuncio" }, { value: "conocido", label: "Conocido" },
    { value: "compra", label: "Compra" }, { value: "landing", label: "Landing web" }, { value: "otro", label: "Otro" },
  ],
  medium: [
    { value: "red_social", label: "Red social" }, { value: "llamada", label: "Llamada" },
    { value: "correo", label: "Correo" }, { value: "presencial", label: "Presencial" }, { value: "sitio_web", label: "Sitio web" },
  ],
  priority: [{ value: "alta", label: "Alta" }, { value: "media", label: "Media" }, { value: "baja", label: "Baja" }],
  archived: [{ value: "false", label: "No" }, { value: "true", label: "Sí" }],
  isDraft: [{ value: "false", label: "No" }, { value: "true", label: "Sí" }],
  visited: [{ value: "true", label: "Sí" }, { value: "false", label: "No" }],
  operacion: plain(OPERATIONS), tipoInmueble: plain(SUBMISSION_KINDS), formaPago: plain(PAYMENTS), tipoCredito: plain(CREDITS), plazo: plain(TIMELINES),
};
const IDEAS: { name: string; rules: Omit<SegmentRule, "id">[] }[] = [
  { name: "Quieren comprar", rules: [{ field: "operacion", operator: "equals", value: "Comprar" }] },
  { name: "Quieren rentar", rules: [{ field: "operacion", operator: "equals", value: "Rentar" }] },
  { name: "Buscan terreno", rules: [{ field: "tipoInmueble", operator: "equals", value: "Terreno" }] },
  { name: "Crédito Infonavit", rules: [{ field: "tipoCredito", operator: "contains", value: "Infonavit" }] },
  { name: "Crédito FOVISSSTE", rules: [{ field: "tipoCredito", operator: "contains", value: "FOVISSSTE" }] },
  { name: "Crédito bancario", rules: [{ field: "tipoCredito", operator: "contains", value: "Bancario" }] },
  { name: "Presupuesto de 1 a 3 millones", rules: [{ field: "presupuesto", operator: "gt", value: "999999.99" }, { field: "presupuesto", operator: "lt", value: "3000000.01" }] },
  { name: "Ya visitaron una propiedad", rules: [{ field: "visited", operator: "equals", value: "true" }] },
  { name: "La necesitan este mes", rules: [{ field: "plazo", operator: "equals", value: "Este mes" }] },
];

export function SegmentosClient() {
  const contactTypeLabels = useContactTypeLabels();
  const [name, setName] = useState("Clientes con seguimiento pendiente");
  const [entity, setEntity] = useState<SegmentEntity>("contacts");
  const [match, setMatch] = useState<"all" | "any">("all");
  const [rules, setRules] = useState<SegmentRule[]>([
    { id: "r1", field: "estado", operator: "equals", value: "cliente" },
    { id: "r2", field: "stageName", operator: "is_not_empty" },
  ]);
  const [saved, setSaved] = useState<SegmentDefinition[]>([]);
  const [preview, setPreview] = useState<{ count: number; total: number; sample: { id: string; name: string; stageName: string | null }[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stages, setStages] = useState<{ id: string; name: string }[]>([]);
  const [members, setMembers] = useState<{ id: string; name: string }[]>([]);

  useEffect(() => {
    void fetch("/api/pipeline/stages").then((r) => r.ok ? r.json() : null).then((d: { stages?: { id: string; name: string }[] } | null) => setStages(d?.stages ?? [])).catch(() => {});
    void fetch("/api/members").then((r) => r.ok ? r.json() : null).then((d: { members?: { id: string; name: string }[] } | null) => setMembers(d?.members ?? [])).catch(() => {});
  }, []);

  const optionsFor = (field: SegmentField): { value: string; label: string }[] => {
    if (field === "stageName") return stages.map((stage) => ({ value: stage.name, label: stage.name }));
    if (field === "assignedUserId") return members.map((member) => ({ value: member.id, label: member.name }));
    if (field === "estado") return contactTypeOptions(contactTypeLabels);
    return FIELD_OPTIONS[field] ?? [];
  };

  const definition = (): SegmentDefinition => ({ name, entity, match, rules });

  const loadSaved = useCallback(async () => {
    const res = await fetch("/api/segments").catch(() => null);
    const data = await res?.json().catch(() => null) as { segments?: SegmentDefinition[] } | null;
    if (res?.ok) setSaved(data?.segments ?? []);
  }, []);

  useEffect(() => { void loadSaved(); }, [loadSaved]);

  async function runPreview() {
    setLoading(true);
    setError(null);
    setMessage(null);
    const res = await fetch("/api/segments", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(definition()),
    }).catch(() => null);
    const data = await res?.json().catch(() => null) as { count?: number; total?: number; sample?: { id: string; name: string; stageName: string | null }[]; error?: { message?: string } } | null;
    setLoading(false);
    if (!res?.ok) { setError(data?.error?.message ?? "No se pudo calcular el segmento."); return; }
    setPreview({ count: data?.count ?? 0, total: data?.total ?? 0, sample: data?.sample ?? [] });
  }

  async function save() {
    setLoading(true);
    setError(null);
    setMessage(null);
    const res = await fetch("/api/segments/saved", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(definition()),
    }).catch(() => null);
    setLoading(false);
    if (!res?.ok) { setError("No se pudo guardar el segmento."); return; }
    setMessage("Segmento guardado.");
    await loadSaved();
  }

  async function remove({ id, name: segment }: SegmentDefinition) {
    if (!id) return;
    if (!(await confirmAction({ title: `¿Eliminar el segmento «${segment}»?`, description: "Los contactos no se tocan; solo se borra este filtro guardado.", confirmLabel: "Eliminar segmento", tone: "danger" }))) return;
    setError(null);
    const res = await fetch(`/api/segments/saved?id=${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) {
      const data = await res?.json().catch(() => null) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "No se pudo eliminar el segmento.");
      return;
    }
    await loadSaved();
  }

  function updateRule(id: string, patch: Partial<SegmentRule>) {
    setRules((current) => current.map((rule) => {
      if (rule.id !== id) return rule;
      const next = { ...rule, ...patch };
      if (patch.field && patch.field !== rule.field) {
        next.operator = optionsFor(patch.field).length ? "equals" : "contains";
        next.value = optionsFor(patch.field)[0]?.value ?? "";
      }
      if (patch.operator === "is_empty" || patch.operator === "is_not_empty") next.value = null;
      return next;
    }));
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <PageHeader
        module="Operación · Segmentos"
        title="Segmentos"
        description="Encuentra grupos de contactos u oportunidades con reglas y guárdalos para volver a consultarlos."
      />
      <div className="mx-auto w-full max-w-6xl p-4 sm:p-6">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Reglas del segmento</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs text-text-2">
                  Nombre
                  <Input value={name} onChange={(event) => setName(event.target.value)} />
                </label>
                <label className="space-y-1 text-xs text-text-2">
                  Origen
                  <select value={entity} onChange={(event) => setEntity(event.target.value as SegmentEntity)} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
                    {SEGMENT_ENTITIES.map((item) => <option key={item} value={item}>{item === "contacts" ? "Contactos" : "Oportunidades"}</option>)}
                  </select>
                </label>
              </div>
              <div role="group" aria-label="Cómo se combinan las reglas" className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-text-2">Debe cumplir</span>
                {(["all", "any"] as const).map((item) => (
                  <button key={item} type="button" aria-pressed={match === item} onClick={() => setMatch(item)} className={cn("rounded-full border px-3 py-1", match === item ? "border-brand bg-brand-tint text-foreground" : "border-border-strong text-text-2")}>
                    {item === "all" ? "Todas las reglas" : "Cualquier regla"}
                  </button>
                ))}
              </div>
              <p className="rounded-lg bg-subtle p-3 text-xs text-text-2">
                Mostrar {entity === "contacts" ? "contactos" : "oportunidades"} donde{" "}
                {rules.length ? rules.map((rule) => {
                  const value = optionsFor(rule.field).find((option) => option.value === String(rule.value))?.label ?? String(rule.value ?? "");
                  return `${FIELD_LABELS[rule.field]} ${OPERATOR_LABELS[rule.operator]}${value ? ` ${value}` : ""}`;
                }).join(match === "all" ? " y " : " o ") : "no haya reglas"}.
              </p>
              <div className="space-y-2">
                {rules.map((rule, index) => (
                  <div key={rule.id} className="grid gap-2 rounded-lg border p-2 sm:grid-cols-[auto_1fr_1fr_1fr_auto] sm:items-center">
                    <span className="text-xs font-semibold text-text-3">{index + 1}</span>
                    <select aria-label={`Regla ${index + 1}: dato`} value={rule.field} onChange={(event) => updateRule(rule.id, { field: event.target.value as SegmentField })} className="h-9 rounded-md border border-input bg-background px-2 text-sm">
                      {SEGMENT_FIELDS.map((field) => <option key={field} value={field}>{FIELD_LABELS[field]}</option>)}
                    </select>
                    <select aria-label={`Regla ${index + 1}: condición`} value={rule.operator} onChange={(event) => updateRule(rule.id, { operator: event.target.value as SegmentOperator })} className="h-9 rounded-md border border-input bg-background px-2 text-sm">
                      {SEGMENT_OPERATORS.map((operator) => <option key={operator} value={operator}>{OPERATOR_LABELS[operator]}</option>)}
                    </select>
                    {rule.operator === "is_empty" || rule.operator === "is_not_empty" ? (
                      <span className="flex h-9 items-center text-xs text-text-3">sin valor</span>
                    ) : optionsFor(rule.field).length > 0 ? (
                      <select aria-label={`Regla ${index + 1}: valor`} value={String(rule.value ?? "")} onChange={(event) => updateRule(rule.id, { value: event.target.value })} className="h-9 rounded-md border border-input bg-background px-2 text-sm">
                        <option value="">Elige valor…</option>
                        {optionsFor(rule.field).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                      </select>
                    ) : rule.field === "amountCents" || rule.field === "presupuesto" ? (
                      <NumberInput aria-label={`Regla ${index + 1}: monto`} value={String(rule.value ?? "")} onValueChange={(value) => updateRule(rule.id, { value })} placeholder="MXN" />
                    ) : (
                      <Input
                        aria-label={`Regla ${index + 1}: valor`}
                        value={String(rule.value ?? "")}
                        onChange={(event) => updateRule(rule.id, { value: event.target.value })}
                        placeholder="Valor"
                      />
                    )}
                    <button type="button" aria-label={`Quitar regla ${index + 1}`} onClick={() => setRules((current) => current.filter((item) => item.id !== rule.id))} className="grid h-9 w-9 place-items-center justify-self-end rounded-md text-text-3 hover:bg-danger-tint hover:text-danger-text">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
                <Button variant="outline" size="sm" onClick={() => setRules((current) => [...current, { id: `r_${Date.now()}`, field: "name", operator: "contains", value: "" }])}>
                  <Plus className="h-4 w-4" /> Agregar regla
                </Button>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button disabled={loading || !name.trim() || rules.length === 0} onClick={() => void runPreview()}>
                  <Calculator className="h-4 w-4" /> Calcular
                </Button>
                <Button variant="outline" disabled={loading || !name.trim() || rules.length === 0} onClick={() => void save()}>
                  <Save className="h-4 w-4" /> Guardar segmento
                </Button>
              </div>
              {message && <p role="status" className="text-sm text-success-text">{message}</p>}
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            </CardContent>
          </Card>

          <div className="space-y-4">
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">Segmentos listos para usar</CardTitle></CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                {IDEAS.map((idea) => (
                  <button key={idea.name} type="button" onClick={() => { setName(idea.name); setEntity("contacts"); setMatch("all"); setPreview(null); setRules(idea.rules.map((rule, index) => ({ ...rule, id: `idea_${index}` }))); }}
                    className="min-h-10 rounded-full border border-border-strong px-3 text-xs text-text-2 hover:bg-accent hover:text-foreground">{idea.name}</button>
                ))}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">Segmentos guardados</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                {saved.length === 0 ? <p className="text-xs text-text-3">Aún no hay ninguno. Arma tus reglas y pulsa «Guardar segmento».</p> : saved.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-1 rounded-lg border pl-3 text-[13px]">
                    <button type="button" className="min-h-10 min-w-0 flex-1 truncate text-left font-medium hover:underline" onClick={() => { setName(item.name); setEntity(item.entity); setMatch(item.match); setRules(item.rules); }}>
                      {item.name}
                    </button>
                    <button type="button" aria-label={`Eliminar ${item.name}`} onClick={() => void remove(item)} className="grid h-10 w-10 shrink-0 place-items-center rounded-md text-text-3 hover:bg-danger-tint hover:text-danger-text"><Trash2 className="h-4 w-4" /></button>
                  </div>
                ))}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">Vista previa</CardTitle></CardHeader>
              <CardContent>
                {preview ? (
                  <>
                    <p className="text-3xl font-semibold text-brand-text">{preview.count}</p>
                    <p className="text-xs text-text-2">de {preview.total} registros coinciden</p>
                    <ul className="mt-3 space-y-1 text-xs text-text-2">
                      {preview.sample.map((row) => <li key={row.id}>{row.name}{row.stageName ? ` · ${row.stageName}` : ""}</li>)}
                    </ul>
                  </>
                ) : <p className="text-xs text-text-3">Pulsa «Calcular» para ver cuántos registros cumplen las reglas.</p>}
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
