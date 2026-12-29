"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DataFields } from "@/components/ui/data-fields";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { LoadError } from "@/components/load-error";
import { Field, selectClass } from "@/components/notifications/fields";
import { request, when } from "@/components/notifications/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AUDIT_ACTIONS, AUDIT_MODULES, type AuditAction } from "@/lib/audit/catalog";
import { teamRoleLabel } from "@/lib/auth/team-roles";
import { cn } from "@/lib/utils";
import { useTapAway } from "@/lib/use-tap-away";
import { Loading } from "@/components/ui/loading";

type Event = {
  id: string; at: string; actor: string; actorRole: string; module: string; action: AuditAction; recordLabel: string | null; detail: string | null;
  ip: string | null; device: string | null; changes: { field: string; from: string | null; to: string | null }[];
};
type Page = { events: Event[]; next: string | null };
const EMPTY = { q: "", user: "", module: "", action: "", from: "", to: "" };
const ROLES: Record<string, string> = { soporte: "Soporte de la instancia", asistente: "Asistente de IA" };

/** Quién hizo qué. Solo se lee: ni esta pantalla ni la API ofrecen corregirlo o borrarlo. */
export function ActivityClient() {
  const [filter, setFilter] = useState(EMPTY);
  useTapAway(filter.user !== "" || filter.module !== "" || filter.action !== "", () => setFilter({ ...filter, user: "", module: "", action: "" }));
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState("");
  const [people, setPeople] = useState<{ userId: string; name: string }[]>([]);
  const [showFilters, setShowFilters] = useState(false);
  const [busy, setBusy] = useState(false);
  const latest = useRef(0);

  const query = useMemo(() => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filter)) {
      if (!value) continue;
      // El día completo, en la hora de quien mira.
      params.set(key, key === "from" ? new Date(`${value}T00:00:00`).toISOString() : key === "to" ? new Date(`${value}T23:59:59.999`).toISOString() : value);
    }
    return params;
  }, [filter]);

  const load = useCallback(async (after?: string) => {
    const turn = ++latest.current;
    setBusy(true);
    const params = new URLSearchParams(query);
    if (after) params.set("after", after);
    const result = await request<Page>(`/api/settings/activity?${params}`);
    if (turn !== latest.current) return;
    setBusy(false);
    if (!result.ok) { setError(result.message); return; }
    setError("");
    setPage((current) => (after && current ? { events: [...current.events, ...result.data.events], next: result.data.next } : result.data));
  }, [query]);
  useEffect(() => { const timer = setTimeout(() => void load(), 250); return () => clearTimeout(timer); }, [load]);
  useEffect(() => { void request<{ members: { userId?: string; id: string; name: string }[] }>("/api/members").then((result) => {
    if (result.ok) setPeople((result.data.members ?? []).map((member) => ({ userId: member.userId ?? member.id, name: member.name })));
  }); }, []);

  const set = (key: keyof typeof EMPTY) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setFilter({ ...filter, [key]: event.target.value });
  const active = Object.entries(filter).filter(([key, value]) => key !== "q" && value).length;

  return (
    <div className="max-w-4xl space-y-4" data-activity>
      <div className="flex gap-2">
        <Input type="search" className="h-11" aria-label="Buscar en la actividad" placeholder="Buscar persona o registro" value={filter.q} onChange={set("q")} />
        <Button variant="outline" className="h-11 shrink-0" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>
          <SlidersHorizontal className="h-4 w-4" /> Filtros{active > 0 && ` (${active})`}
        </Button>
      </div>
      {showFilters && (
        <div className="grid grid-cols-2 gap-3 rounded-lg border bg-card p-3 sm:grid-cols-3">
          <Field id="activity-user" label="Persona"><select id="activity-user" className={selectClass} value={filter.user} onChange={set("user")}><option value="">Todas</option>{people.map((person) => <option key={person.userId} value={person.userId}>{person.name}</option>)}</select></Field>
          <Field id="activity-module" label="Módulo"><select id="activity-module" className={selectClass} value={filter.module} onChange={set("module")}><option value="">Todos</option>{AUDIT_MODULES.map((name) => <option key={name}>{name}</option>)}</select></Field>
          <Field id="activity-action" label="Qué hizo"><select id="activity-action" className={selectClass} value={filter.action} onChange={set("action")}><option value="">Todo</option>{Object.entries(AUDIT_ACTIONS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
          <Field id="activity-from" label="Desde"><Input id="activity-from" type="date" value={filter.from} max={filter.to || undefined} onChange={set("from")} /></Field>
          <Field id="activity-to" label="Hasta"><Input id="activity-to" type="date" value={filter.to} min={filter.from || undefined} onChange={set("to")} /></Field>
          <Button variant="ghost" className="self-end" disabled={active === 0} onClick={() => setFilter({ ...EMPTY, q: filter.q })}>Quitar filtros</Button>
        </div>
      )}
      {error && <LoadError message={error} onRetry={() => void load()} />}
      {!page && !error && <Loading kind="list" rows={4} label="Cargando…" />}
      {page?.events.length === 0 && <p className="rounded-lg border border-dashed p-6 text-center text-sm text-text-2">{active || filter.q ? "Nada coincide con lo que buscas." : "Aquí aparecerá lo que haga el equipo a partir de ahora."}</p>}
      {page && page.events.length > 0 && (
        <ul className={cn("divide-y rounded-lg border bg-card", busy && "opacity-70")}>
          {page.events.map((event) => <Row key={event.id} event={event} />)}
        </ul>
      )}
      {page?.next && <Button variant="outline" className="h-11 w-full" disabled={busy} onClick={() => void load(page.next!)}>{busy ? "Cargando…" : "Ver más"}</Button>}
    </div>
  );
}

const readable = (value: string | null) => {
  if (value === null) return "vacío";
  return /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(value) ? new Date(value).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" }) : value;
};

function Row({ event }: { event: Event }) {
  const warn = event.action === "entrar" && Boolean(event.detail);
  return (
    <li>
      <details className="group" data-activity-row={event.action}>
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-3 py-2 [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1 text-sm">
            <span className="block break-words"><strong>{event.actor}</strong> {(AUDIT_ACTIONS[event.action] ?? event.action).toLowerCase()}{event.recordLabel && <> <strong className="font-semibold">{event.action === "entrar" ? `desde ${event.recordLabel}` : event.recordLabel}</strong></>}</span>
            <span className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-text-2"><span>{event.module}</span><span>{when(event.at)}</span>{warn && <span className="font-semibold text-warning-text">{event.detail}</span>}</span>
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 text-text-3 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="space-y-3 px-3 pb-3 text-sm">
          {event.changes.length > 0 && (
            <dl className="divide-y rounded-md bg-subtle px-3">
              {event.changes.map((change) => (
                <div key={change.field} className="py-2">
                  <dt className="text-xs font-semibold text-text-2">{change.field}</dt>
                  <dd className="break-words"><span className="text-text-2 line-through decoration-text-3">{readable(change.from)}</span> <span aria-label="cambió a">→</span> <strong className="font-semibold">{readable(change.to)}</strong></dd>
                </div>
              ))}
            </dl>
          )}
          <DataFields layout="lines" items={[
            { label: "Cuándo", value: new Date(event.at).toLocaleString("es-MX", { dateStyle: "full", timeStyle: "medium" }) },
            { label: "Rol", value: ROLES[event.actorRole] ?? teamRoleLabel(event.actorRole) },
            event.device && { label: "Equipo", value: event.device },
            event.ip && { label: "IP", value: event.ip },
            event.detail && !warn && { label: "Detalle", value: event.detail },
          ]} />
        </div>
      </details>
    </li>
  );
}
