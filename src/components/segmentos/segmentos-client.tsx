"use client";

import { useCallback, useEffect, useState } from "react";
import { Play, Plus, Save, Sparkles, Trash2, Users } from "lucide-react";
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
import { cn } from "@/lib/utils";
import { contactTypeOptions } from "@/lib/contact-type-labels";
import { useContactTypeLabels } from "@/components/contacts/use-contact-type-labels";

const FIELD_LABELS: Record<SegmentField, string> = {
  name: "Nombre", phone: "Teléfono", estado: "Tipo", customerStatus: "Estado cliente",
  source: "Fuente", medium: "Medio", priority: "Prioridad", stageName: "Etapa",
  amountCents: "Monto (MXN)", assignedUserId: "Responsable", archived: "Archivado", isDraft: "Borrador",
};
const OPERATOR_LABELS: Record<SegmentOperator, string> = {
  contains: "contiene", equals: "es igual a", not_equals: "es diferente de",
  gt: "mayor que", lt: "menor que", is_empty: "está vacío", is_not_empty: "no está vacío",
};
const FIELD_OPTIONS: Partial<Record<SegmentField, { value: string; label: string }[]>> = {
  customerStatus: [
    { value: "activo", label: "Activo" }, { value: "pausado", label: "Pausado" },
    { value: "cerrado", label: "Cerrado" }, { value: "perdido", label: "Perdido" },
  ],
  source: [
    { value: "referido", label: "Referido" }, { value: "organico", label: "Orgánico" },
    { value: "anuncio", label: "Anuncio" }, { value: "conocido", label: "Conocido" },
    { value: "compra", label: "Compra" }, { value: "otro", label: "Otro" },
  ],
  medium: [
    { value: "red_social", label: "Red social" }, { value: "llamada", label: "Llamada" },
    { value: "correo", label: "Correo" }, { value: "presencial", label: "Presencial" },
  ],
  priority: [{ value: "alta", label: "Alta" }, { value: "media", label: "Media" }, { value: "baja", label: "Baja" }],
  archived: [{ value: "false", label: "No" }, { value: "true", label: "Sí" }],
  isDraft: [{ value: "false", label: "No" }, { value: "true", label: "Sí" }],
};

const USE_CASES = [
  "Recupera conversaciones abandonadas",
  "Activa anuncios según la etapa del pipeline",
  "Crea públicos por interacción en Instagram y WhatsApp",
  "Encuentra clientes similares a tus mejores leads",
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

  async function remove(id?: string) {
    if (!id) return;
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
      <header className="border-b px-6 py-4">
        <h1 className="text-lg font-semibold">Segmentos</h1>
        <p className="text-sm text-text-2">Convierte conversaciones, etapas e interacciones en públicos accionables.</p>
      </header>
      <div className="mx-auto w-full max-w-6xl space-y-6 px-6 py-8">
        <div className="rounded-2xl bg-primary-tint p-6 text-center">
          <h2 className="text-2xl font-semibold">Transforma conversaciones en públicos de alta conversión</h2>
          <p className="mx-auto mt-2 max-w-2xl text-sm text-text-2">
            Crea segmentos dinámicos o listas estáticas a partir de conversaciones, señales de interacción, estados de calificación e intención de compra.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {USE_CASES.map((item) => (
            <div key={item} className="rounded-xl border border-border-strong bg-card p-3 text-xs text-text-2">
              <Users className="mb-2 h-4 w-4 text-brand" /> {item}
            </div>
          ))}
        </div>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Constructor de segmento</CardTitle>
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
              <div className="flex items-center gap-3 text-xs">
                <span className="text-text-2">Coincidir</span>
                {(["all", "any"] as const).map((item) => (
                  <button key={item} type="button" onClick={() => setMatch(item)} className={cn("rounded-full border px-3 py-1", match === item ? "border-brand bg-brand-tint text-foreground" : "border-border-strong text-text-2")}>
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
                    <select value={rule.field} onChange={(event) => updateRule(rule.id, { field: event.target.value as SegmentField })} className="h-9 rounded-md border border-input bg-background px-2 text-sm">
                      {SEGMENT_FIELDS.map((field) => <option key={field} value={field}>{FIELD_LABELS[field]}</option>)}
                    </select>
                    <select value={rule.operator} onChange={(event) => updateRule(rule.id, { operator: event.target.value as SegmentOperator })} className="h-9 rounded-md border border-input bg-background px-2 text-sm">
                      {SEGMENT_OPERATORS.map((operator) => <option key={operator} value={operator}>{OPERATOR_LABELS[operator]}</option>)}
                    </select>
                    {rule.operator === "is_empty" || rule.operator === "is_not_empty" ? (
                      <span className="flex h-9 items-center text-xs text-text-3">sin valor</span>
                    ) : optionsFor(rule.field).length > 0 ? (
                      <select value={String(rule.value ?? "")} onChange={(event) => updateRule(rule.id, { value: event.target.value })} className="h-9 rounded-md border border-input bg-background px-2 text-sm">
                        <option value="">Elige valor…</option>
                        {optionsFor(rule.field).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                      </select>
                    ) : rule.field === "amountCents" ? (
                      <NumberInput value={String(rule.value ?? "")} onValueChange={(value) => updateRule(rule.id, { value })} placeholder="MXN" />
                    ) : (
                      <Input
                        value={String(rule.value ?? "")}
                        onChange={(event) => updateRule(rule.id, { value: event.target.value })}
                        placeholder="Valor"
                      />
                    )}
                    <button type="button" aria-label="Quitar regla" onClick={() => setRules((current) => current.filter((item) => item.id !== rule.id))} className="p-2 text-text-3 hover:text-destructive">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
                <Button variant="outline" size="sm" onClick={() => setRules((current) => [...current, { id: `r_${Date.now()}`, field: "name", operator: "contains", value: "" }])}>
                  <Plus className="mr-1 h-4 w-4" /> Agregar regla
                </Button>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button disabled={loading || !name.trim() || rules.length === 0} onClick={() => void runPreview()}>
                  <Play className="mr-1 h-4 w-4" /> Calcular público
                </Button>
                <Button variant="outline" disabled={loading || !name.trim() || rules.length === 0} onClick={() => void save()}>
                  <Save className="mr-1 h-4 w-4" /> Guardar segmento
                </Button>
              </div>
              {message && <p role="status" className="text-sm text-success-text">{message}</p>}
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            </CardContent>
          </Card>

          <div className="space-y-4">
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
                ) : <p className="text-xs text-text-3">Calcula el público para ver el alcance.</p>}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">Segmentos guardados</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                {saved.length === 0 ? <p className="text-xs text-text-3">Aún no hay segmentos guardados.</p> : saved.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-2 rounded-md border p-2 text-xs">
                    <button type="button" className="min-w-0 truncate text-left" onClick={() => { setName(item.name); setEntity(item.entity); setMatch(item.match); setRules(item.rules); }}>
                      <Sparkles className="mr-1 inline h-3 w-3 text-brand" />{item.name}
                    </button>
                    <button type="button" aria-label="Eliminar" onClick={() => void remove(item.id)} className="text-text-3 hover:text-destructive"><Trash2 className="h-3 w-3" /></button>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
