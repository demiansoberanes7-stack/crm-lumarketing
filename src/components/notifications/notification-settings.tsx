"use client";

import { useTapAway } from "@/lib/use-tap-away";
import { DataFields } from "@/components/ui/data-fields";
import { useCallback, useEffect, useState } from "react";
import { Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { LoadError } from "@/components/load-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DELIVERY_STATUS_LABELS, MODULES, eventDefinition, type DeliveryStatus, type EventType, type ModuleKey, type Priority, type RuleInput, type Scope } from "@/lib/notifications/catalog";
import { request, when } from "./api";
import { DevicesAdmin } from "./devices-admin";
import { EmailSettings } from "./email-settings";
import { Check, Field, selectClass, Tabs } from "./fields";
import { PriorityBadge } from "./notification-row";
import { RuleForm } from "./rule-form";
import { Loading } from "@/components/ui/loading";

export type Rule = Omit<RuleInput, "eventType"> & { id: string; eventType: EventType; systemKey: string | null; scope: Scope; summary: string };
export type Group = { id: string; name: string; systemKey: string | null; userIds: string[] };
export type TeamPerson = { userId: string; name: string; role: string };
export type Overview = { rules: Rule[]; groups: Group[]; team: TeamPerson[]; scopes: Scope[] };

export function NotificationSettings({ push = false }: { push?: boolean }) {
  const [tab, setTab] = useState<"reglas" | "correos" | "dispositivos" | "grupos" | "historial">("reglas");
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const result = await request<Overview>("/api/settings/notifications/rules");
    if (result.ok) { setOverview(result.data); setError(""); } else setError(result.message);
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (!overview) return error ? <LoadError message={error} onRetry={() => void load()} /> : <Loading kind="list" rows={4} label="Cargando…" />;
  return (
    <div className="max-w-3xl space-y-5">
      <header>
        <h2 className="text-xl font-semibold">Centro de notificaciones</h2>
        <p className="text-sm text-text-2">Decide qué avisa el CRM, a quién y cuándo.</p>
      </header>
      <Tabs label="Sección" tabs={{ reglas: "Reglas", correos: "Correos", ...(push ? { dispositivos: "Dispositivos" } : {}), grupos: "Grupos", historial: "Historial de envíos" } as Record<typeof tab, string>} active={tab} onChange={setTab} />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {tab === "reglas" && <Rules overview={overview} reload={load} />}
      {tab === "correos" && <EmailSettings />}
      {tab === "dispositivos" && <DevicesAdmin />}
      {tab === "grupos" && <Groups overview={overview} reload={load} />}
      {tab === "historial" && <History />}
    </div>
  );
}

function Rules({ overview, reload }: { overview: Overview; reload: () => Promise<void> }) {
  const [editing, setEditing] = useState<Rule | "new" | null>(null);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);

  async function run(url: string, method: string, body?: unknown) {
    const result = await request(url, method, body);
    setError(result.ok ? "" : result.message);
    setRemoving(null);
    await reload();
  }

  if (editing) {
    return <RuleForm key={editing === "new" ? "new" : editing.id} rule={editing === "new" ? null : editing} overview={overview}
      onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await reload(); }} />;
  }
  const modules = (Object.keys(MODULES) as ModuleKey[])
    .map((key) => ({ key, rules: overview.rules.filter((rule) => eventDefinition(rule.eventType).module === key) }))
    .filter((group) => group.rules.length > 0);
  return (
    <div className="space-y-5">
      <Button size="lg" onClick={() => setEditing("new")}><Plus className="h-4 w-4" /> Agregar regla</Button>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {modules.map(({ key, rules }) => (
        <section key={key} aria-label={MODULES[key]}>
          <h3 className="mb-2 text-sm font-semibold text-text-2">{MODULES[key]}</h3>
          <ul className="divide-y rounded-lg border bg-card">
            {rules.map((rule) => (
              <li key={rule.id} data-rule={rule.eventType} className="flex flex-wrap items-start justify-between gap-2 p-3">
                <div className="min-w-0 flex-1 basis-64 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="break-words text-sm font-semibold">{rule.name}</span>
                    <PriorityBadge priority={rule.priority} />
                    {rule.scope === "plataforma" && <Badge variant="outline">Solo dueño de la instancia</Badge>}
                  </div>
                  <p className="break-words text-[13px] text-text-2">{rule.summary}</p>
                </div>
                <div className="flex items-center gap-1">
                  <Check checked={rule.active} onChange={(active) => void run(`/api/settings/notifications/rules/${rule.id}`, "PATCH", { active })}>
                    <span className="sr-only">{rule.name}: </span>{rule.active ? "Activa" : "Apagada"}
                  </Check>
                  <Button size="icon" variant="ghost" className="h-10 w-10" aria-label={`Editar ${rule.name}`} onClick={() => setEditing(rule)}><Pencil className="h-4 w-4" /></Button>
                  {!rule.systemKey && (removing === rule.id ? (
                    <Button size="lg" variant="destructive" onBlur={() => setRemoving(null)} autoFocus onClick={() => void run(`/api/settings/notifications/rules/${rule.id}`, "DELETE")}>Sí, borrar</Button>
                  ) : (
                    <Button size="icon" variant="ghost" className="h-10 w-10" aria-label={`Borrar ${rule.name}`} onClick={() => setRemoving(rule.id)}><Trash2 className="h-4 w-4" /></Button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Groups({ overview, reload }: { overview: Overview; reload: () => Promise<void> }) {
  const [editing, setEditing] = useState<{ id: string | null; name: string; userIds: string[] } | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!editing) return;
    setSaving(true);
    const result = await request(`/api/settings/notifications/groups${editing.id ? `/${editing.id}` : ""}`, editing.id ? "PUT" : "POST", { name: editing.name, userIds: editing.userIds });
    setSaving(false);
    if (!result.ok) { setError(result.message); return; }
    setError("");
    setEditing(null);
    await reload();
  }
  async function remove(id: string) {
    const result = await request(`/api/settings/notifications/groups/${id}`, "DELETE");
    setError(result.ok ? "" : result.message);
    setRemoving(null);
    await reload();
  }

  if (editing) {
    return (
      <form onSubmit={save} className="space-y-4">
        <Field id="group-name" label="Nombre del grupo"><Input id="group-name" required minLength={2} maxLength={80} value={editing.name} onChange={(event) => setEditing({ ...editing, name: event.target.value })} /></Field>
        <fieldset>
          <legend className="text-sm font-medium">Personas</legend>
          {overview.team.map((person) => (
            <Check key={person.userId} checked={editing.userIds.includes(person.userId)}
              onChange={(on) => setEditing({ ...editing, userIds: on ? [...editing.userIds, person.userId] : editing.userIds.filter((id) => id !== person.userId) })}>
              {person.name}
            </Check>
          ))}
        </fieldset>
        <p className="text-sm text-text-2">Un asesor solo recibe avisos de sus propios clientes y tareas, aunque esté en el grupo.</p>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex gap-2">
          <Button type="submit" size="lg" disabled={saving}>{saving ? "Guardando…" : "Guardar grupo"}</Button>
          <Button type="button" size="lg" variant="outline" onClick={() => { setEditing(null); setError(""); }}>Cancelar</Button>
        </div>
      </form>
    );
  }
  return (
    <div className="space-y-4">
      <Button size="lg" onClick={() => setEditing({ id: null, name: "", userIds: [] })}><Plus className="h-4 w-4" /> Agregar grupo</Button>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <ul className="divide-y rounded-lg border bg-card">
        <li className="p-3">
          <p className="text-sm font-semibold">Administradores</p>
          <p className="text-[13px] text-text-2">Se llena solo: propietario y administradores del equipo.</p>
        </li>
        {overview.groups.map((group) => (
          <li key={group.id} className="flex items-center justify-between gap-2 p-3">
            <div className="min-w-0">
              <p className="break-words text-sm font-semibold">{group.name}</p>
              <p className="break-words text-[13px] text-text-2">
                {group.userIds.map((id) => overview.team.find((person) => person.userId === id)?.name).filter(Boolean).join(", ") || "Sin personas"}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <Button size="icon" variant="ghost" className="h-10 w-10" aria-label={`Editar ${group.name}`} onClick={() => setEditing({ id: group.id, name: group.name, userIds: group.userIds })}><Pencil className="h-4 w-4" /></Button>
              {!group.systemKey && (removing === group.id ? (
                <Button size="lg" variant="destructive" autoFocus onBlur={() => setRemoving(null)} onClick={() => void remove(group.id)}>Sí, borrar</Button>
              ) : (
                <Button size="icon" variant="ghost" className="h-10 w-10" aria-label={`Borrar ${group.name}`} onClick={() => setRemoving(group.id)}><Trash2 className="h-4 w-4" /></Button>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

type Delivery = {
  id: string; status: DeliveryStatus; attempts: number; lastError: string | null; nextAttemptAt: string; createdAt: string; sentAt: string | null;
  title: string; priority: Priority; module: ModuleKey; occurrences: number; readAt: string | null; userName: string; ruleName: string | null;
};
type FailedEvent = { id: string; label: string; attempts: number; lastError: string | null; createdAt: string };
const STATUS_TONE: Record<DeliveryStatus, "success" | "warning" | "destructive" | "secondary"> = {
  SENT: "success", PENDING: "secondary", PROCESSING: "secondary", RETRYING: "warning", FAILED: "destructive", CANCELLED: "secondary",
};

function History() {
  const [data, setData] = useState<{ deliveries: Delivery[]; failedEvents: FailedEvent[] } | null>(null);
  const [status, setStatus] = useState("");
  useTapAway(status !== "", () => setStatus(""));
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const result = await request<{ deliveries: Delivery[]; failedEvents: FailedEvent[] }>(`/api/settings/notifications/history?limit=100&status=${status}`);
    if (result.ok) { setData(result.data); setError(""); } else setError(result.message);
  }, [status]);
  useEffect(() => { void load(); }, [load]);

  async function retry(id: string) {
    const result = await request(`/api/settings/notifications/history/${id}/retry`, "POST");
    if (!result.ok) { setError(result.message); return; }
    await load();
  }

  if (!data) return error ? <LoadError message={error} onRetry={() => void load()} /> : <Loading kind="list" rows={4} label="Cargando…" />;
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <select aria-label="Estado" className={selectClass} value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="">Todos los estados</option>
          {Object.entries(DELIVERY_STATUS_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <Button size="lg" variant="outline" onClick={() => void load()}><RefreshCw className="h-4 w-4" /> Actualizar</Button>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {data.failedEvents.length > 0 && (
        <section aria-label="Eventos sin procesar" className="rounded-lg border border-danger-soft bg-danger-tint p-3">
          <h3 className="text-sm font-semibold text-danger-text">Eventos que no se pudieron procesar</h3>
          <ul className="mt-2 space-y-2">
            {data.failedEvents.map((event) => (
              <li key={event.id} className="flex items-center justify-between gap-2 text-sm">
                <span className="min-w-0"><span className="block break-words font-medium">{event.label}</span><DataFields layout="lines" className="mt-0.5" items={[{ label: "Fecha", value: when(event.createdAt) }, event.lastError && { label: "Error", value: event.lastError }]} /></span>
                <Button size="lg" variant="outline" onClick={() => void retry(event.id)}>Reintentar</Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {data.deliveries.length === 0 ? <div className="rounded-lg border border-dashed p-8 text-center text-sm text-text-2">No hay envíos {status ? "en este estado" : "todavía"}.</div> : (
        <ul className="divide-y rounded-lg border bg-card">
          {data.deliveries.map((item) => (
            <li key={item.id} data-delivery={item.status} className="flex flex-wrap items-start justify-between gap-2 p-3">
              <div className="min-w-0 flex-1 basis-60 space-y-0.5">
                <p className="break-words text-sm font-medium">{item.title}{item.occurrences > 1 ? ` (${item.occurrences} veces)` : ""}</p>
                <DataFields layout="lines" items={[
                  { label: "Para", value: item.userName },
                  { label: "Regla", value: item.ruleName ?? "Regla borrada" },
                  { label: item.sentAt ? "Enviado" : "Creado", value: when(item.sentAt ?? item.createdAt) },
                  item.status === "SENT" && { label: "Lectura", value: item.readAt ? "Leído" : "Sin leer" },
                  item.status === "PENDING" && { label: "Saldrá el", value: new Date(item.nextAttemptAt).toLocaleString("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) },
                ]} />
                {item.lastError && <p className="break-words text-[13px] text-danger-text">{item.lastError}</p>}
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={STATUS_TONE[item.status]}>{DELIVERY_STATUS_LABELS[item.status]}</Badge>
                {item.status === "FAILED" && <Button size="lg" variant="outline" onClick={() => void retry(item.id)}>Reintentar</Button>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
