"use client";

import { UndoRing } from "@/components/effects/parts";
import { Loading } from "@/components/ui/loading";
import { useTapAway } from "@/lib/use-tap-away";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { LoadError } from "@/components/load-error";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NOTIFICATION_SIGNAL } from "@/components/use-unread-count";
import { EVENT_TYPES, EVENTS, MODULES, PRIORITIES, PRIORITY_LABELS, type EventType, type NotificationPreferences } from "@/lib/notifications/catalog";
import type { PushPreferences } from "@/lib/notifications/push";
import { cn } from "@/lib/utils";
import { request, type NotificationItem } from "./api";
import { Check, Field, ScheduleField, selectClass, Tabs } from "./fields";
import { MyDevices } from "./my-devices";
import { NotificationRow } from "./notification-row";

const PAGE_SIZE = 30;
type Page = { notifications: NotificationItem[]; hasMore: boolean; unread: number };

export function NotificationsPage({ admin, push = false }: { admin: boolean; push?: boolean }) {
  const [tab, setTab] = useState<"avisos" | "dispositivos" | "preferencias">("avisos");
  // Recordatorios manda aquí a quien no tiene su celular activado.
  useEffect(() => { if (push && new URLSearchParams(window.location.search).get("seccion") === "dispositivos") setTab("dispositivos"); }, [push]);
  return (
    <div className="flex h-full flex-col">
      <PageHeader module="Sistema" title="Notificaciones" description="Lo que necesita tu atención en el CRM."
        actions={admin ? <Link href="/settings/notifications" className="inline-flex min-h-10 items-center rounded-lg border border-border-strong px-3 text-sm font-semibold hover:border-foreground">Reglas y grupos</Link> : undefined} />
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="mx-auto max-w-3xl space-y-4">
          <Tabs label="Sección" tabs={{ avisos: "Mis avisos", ...(push ? { dispositivos: "Mis dispositivos" } : {}), preferencias: "Mis preferencias" } as Record<typeof tab, string>} active={tab} onChange={setTab} />
          {admin && !push && tab === "preferencias" && <p className="rounded-lg border bg-subtle p-3 text-sm text-text-2">Para recibir avisos en el celular, agrega en Hostinger la variable <code>FUNCIONES_NUEVAS</code> con el valor <code>todas</code> y vuelve a publicar. Aparecerá aquí «Mis dispositivos».</p>}
          {tab === "avisos" ? <NotificationList /> : tab === "dispositivos" ? <MyDevices /> : <Preferences />}
        </div>
      </div>
    </div>
  );
}

function NotificationList() {
  const [items, setItems] = useState<NotificationItem[] | null>(null);
  const [removed, setRemoved] = useState<NotificationItem | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [module, setModule] = useState("");
  const [priority, setPriority] = useState("");
  useTapAway(unreadOnly || module !== "" || priority !== "", () => { setUnreadOnly(false); setModule(""); setPriority(""); });
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  // Una respuesta lenta de un filtro anterior no debe pisar la del actual.
  const turn = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async (before?: string) => {
    const mine = ++turn.current;
    const query = new URLSearchParams({ limit: String(PAGE_SIZE) });
    if (unreadOnly) query.set("unread", "1");
    if (module) query.set("module", module);
    if (priority) query.set("priority", priority);
    if (q) query.set("q", q);
    if (before) query.set("before", before);
    const result = await request<Page>(`/api/notifications?${query}`);
    if (mine !== turn.current) return;
    if (!result.ok) { setError(result.message); return; }
    setError("");
    setHasMore(result.data.hasMore);
    setItems((current) => before && current ? [...current, ...result.data.notifications] : result.data.notifications);
  }, [unreadOnly, module, priority, q]);

  useEffect(() => {
    void load();
    const refresh = () => void load();
    window.addEventListener(NOTIFICATION_SIGNAL, refresh);
    return () => window.removeEventListener(NOTIFICATION_SIGNAL, refresh);
  }, [load]);

  async function mark(body: { ids?: string[]; all?: boolean; read: boolean }) {
    const result = await request("/api/notifications/read", "POST", body);
    if (!result.ok) { setError(result.message); return; }
    const readAt = body.read ? new Date().toISOString() : null;
    setItems((current) => current?.map((item) => body.all || body.ids?.includes(item.id) ? { ...item, readAt } : item) ?? null);
  }

  async function remove(item: NotificationItem, dismissed: boolean) {
    if (dismissed) setItems((current) => current?.filter((other) => other.id !== item.id) ?? null);
    const result = await request("/api/notifications/dismiss", "POST", { ids: [item.id], dismissed });
    setRemoved(result.ok && dismissed ? item : null);
    if (!result.ok || !dismissed) await load();
    if (!result.ok) setError(result.message);
  }

  if (items === null && error) return <LoadError message={error} onRetry={() => void load()} />;
  const filtered = unreadOnly || module || priority || q;
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-3">
        <Input type="search" aria-label="Buscar en mis avisos" placeholder="Buscar" value={search} onChange={(event) => setSearch(event.target.value)} />
        <select aria-label="Módulo" className={selectClass} value={module} onChange={(event) => setModule(event.target.value)}>
          <option value="">Todos los módulos</option>
          {Object.entries(MODULES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <select aria-label="Prioridad" className={selectClass} value={priority} onChange={(event) => setPriority(event.target.value)}>
          <option value="">Todas las prioridades</option>
          {[...PRIORITIES].reverse().map((key) => <option key={key} value={key}>{PRIORITY_LABELS[key]}</option>)}
        </select>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Check checked={unreadOnly} onChange={setUnreadOnly}>Solo sin leer</Check>
        <Button size="lg" variant="outline" onClick={() => void mark({ all: true, read: true })} disabled={!items?.length}>Marcar todo como leído</Button>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {removed && <p role="status" className="flex items-center justify-between gap-2 rounded-lg bg-subtle px-3 text-sm"><span className="flex items-center gap-2"><UndoRing key={removed.id} onEnd={() => setRemoved(null)} />Notificación borrada</span><button type="button" className="min-h-11 rounded-md px-2 font-semibold underline underline-offset-4" onClick={() => void remove(removed, false)}>Deshacer</button></p>}
      {items === null ? <Loading label="Cargando avisos…" />
        : items.length === 0 ? (
          <div className="rounded-lg border border-dashed p-8 text-center text-sm text-text-2">
            {filtered ? "Ningún aviso coincide con los filtros." : "Sin notificaciones. Aquí verás lo que necesite tu atención."}
          </div>
        ) : (
          <ul className="overflow-hidden rounded-lg border bg-card">
            {items.map((item) => <NotificationRow key={item.id} item={item} onRead={(target, read) => void mark({ ids: [target.id], read })} onDelete={(target) => void remove(target, true)} />)}
          </ul>
        )}
      {hasMore && items && <Button size="lg" variant="outline" className="w-full" onClick={() => void load(items.at(-1)?.deliveredAt)}>Ver más</Button>}
    </div>
  );
}

type Level = "todo" | "campana" | "nada";
/** Las de México y Estados Unidos, más la del aparato y la ya elegida. */
const zones = (chosen: string | null) => [...new Set([
  "America/Tijuana", "America/Hermosillo", "America/Mazatlan", "America/Mexico_City", "America/Cancun", "America/Los_Angeles", "America/Denver", "America/Chicago", "America/New_York",
  Intl.DateTimeFormat().resolvedOptions().timeZone, ...(chosen ? [chosen] : []),
])];

function Preferences() {
  const [value, setValue] = useState<NotificationPreferences | null>(null);
  const [push, setPush] = useState<PushPreferences | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const result = await request<{ preferences: NotificationPreferences; push: PushPreferences | null }>("/api/notifications/preferences");
    if (result.ok) { setValue(result.data.preferences); setPush(result.data.push); setError(""); } else setError(result.message);
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (!value) return error ? <LoadError message={error} onRetry={() => void load()} /> : <Loading kind="list" rows={4} label="Cargando…" />;
  const change = (next: Partial<NotificationPreferences>) => { setValue({ ...value, ...next }); setSaved(false); };
  const changePush = (next: Partial<PushPreferences>) => { setPush((current) => current && { ...current, ...next }); setSaved(false); };
  const level = (type: EventType): Level => value.mutedEvents.includes(type) ? "nada" : push?.mutedEvents.includes(type) ? "campana" : "todo";
  const setLevel = (type: EventType, next: Level) => {
    change({ mutedEvents: [...value.mutedEvents.filter((item) => item !== type), ...(next === "nada" ? [type] : [])] });
    if (push) changePush({ mutedEvents: [...push.mutedEvents.filter((item) => item !== type), ...(next === "campana" ? [type] : [])] });
  };

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    const result = await request("/api/notifications/preferences", "PUT", { ...value, ...(push ? { push } : {}) });
    setSaving(false);
    setError(result.ok ? "" : result.message);
    setSaved(result.ok);
  }

  return (
    <form onSubmit={save} className="space-y-5">
      <Field id="pref-priority" label="Avisarme a partir de esta prioridad">
        <select id="pref-priority" className={selectClass} value={value.minPriority} onChange={(event) => change({ minPriority: event.target.value as NotificationPreferences["minPriority"] })}>
          {PRIORITIES.map((key) => <option key={key} value={key}>{key === "informativa" ? "Todas" : `${PRIORITY_LABELS[key]}${key === "critica" ? "" : " o más"}`}</option>)}
        </select>
      </Field>
      <Field id="pref-schedule" label="Cuándo quiero recibirlas" hint="Fuera de ese horario los avisos se guardan y llegan al empezar el siguiente.">
        <ScheduleField id="pref-schedule" value={value.schedule} onChange={(schedule) => change({ schedule })} always="A cualquier hora" limited="Solo en un horario" />
      </Field>
      {push && (
        <fieldset className="space-y-1 rounded-lg border p-3">
          <legend className="px-1 text-sm font-medium">En mis dispositivos</legend>
          <Check checked={push.mobile} onChange={(mobile) => changePush({ mobile })}>Celular y tableta</Check>
          <Check checked={push.desktop} onChange={(desktop) => changePush({ desktop })}>Computadora</Check>
          <Check checked={push.details} onChange={(details) => changePush({ details })}>Mostrar los datos en la pantalla bloqueada (nombre, insumo, mensaje)</Check>
          <Check checked={push.urgentAnytime} onChange={(urgentAnytime) => changePush({ urgentAnytime })}>Lo crítico puede sonar fuera de mi horario</Check>
          <Field id="push-priority" label="Que suene a partir de esta prioridad">
            <select id="push-priority" className={selectClass} value={push.minPriority} onChange={(event) => changePush({ minPriority: event.target.value as PushPreferences["minPriority"] })}>
              {PRIORITIES.map((key) => <option key={key} value={key}>{key === "informativa" ? "Todas" : `${PRIORITY_LABELS[key]}${key === "critica" ? "" : " o más"}`}</option>)}
            </select>
          </Field>
        </fieldset>
      )}
      <Field id="pref-zone" label="Mi zona horaria" hint="Para respetar mi horario cuando estoy en otra ciudad.">
        <select id="pref-zone" className={selectClass} value={value.timezone ?? ""} onChange={(event) => change({ timezone: event.target.value || null })}>
          <option value="">La del negocio</option>
          {zones(value.timezone).map((zone) => <option key={zone} value={zone}>{zone.replace(/_/g, " ").replace("America/", "")}</option>)}
        </select>
      </Field>
      <section aria-labelledby="pref-events">
        <h3 id="pref-events" className="text-sm font-medium">Qué quiero saber</h3>
        <div className="mt-1 divide-y rounded-lg border">
          {(Object.keys(MODULES) as (keyof typeof MODULES)[]).map((key) => {
            const on = !value.mutedModules.includes(key);
            const events = EVENT_TYPES.filter((type) => EVENTS[type].module === key);
            const custom = events.filter((type) => level(type) !== "todo").length;
            return (
              <div key={key} className="px-3">
                <Check checked={on} onChange={(next) => change({ mutedModules: next ? value.mutedModules.filter((item) => item !== key) : [...value.mutedModules, key] })}>{MODULES[key]}</Check>
                {on && (
                  <details>
                    <summary className="flex min-h-11 cursor-pointer items-center text-sm text-text-2">Elegir uno por uno{custom > 0 && ` (${custom} ${custom === 1 ? "ajustado" : "ajustados"})`}</summary>
                    <ul className="space-y-2 pb-3">{events.map((type) => (
                      <li key={type} className="grid gap-1 sm:grid-cols-[1fr_13rem] sm:items-center">
                        <label htmlFor={`event-${type}`} className="text-sm">{EVENTS[type].label}</label>
                        <select id={`event-${type}`} className={cn(selectClass, "min-h-11")} value={level(type)} onChange={(event) => setLevel(type, event.target.value as Level)}>
                          <option value="todo">{push ? "Campana y dispositivos" : "Avisarme"}</option>
                          {push && <option value="campana">Solo la campana</option>}
                          <option value="nada">No avisarme</option>
                        </select>
                      </li>
                    ))}</ul>
                  </details>
                )}
              </div>
            );
          })}
        </div>
      </section>
      <p className="text-sm text-text-2">Los avisos críticos siempre llegan, aunque silencies el módulo o estés fuera de horario.</p>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex items-center gap-3">
        <Button type="submit" size="lg" disabled={saving}>{saving ? "Guardando…" : "Guardar preferencias"}</Button>
        <span role="status" className="text-sm text-success-text">{saved ? "Preferencias guardadas" : ""}</span>
      </div>
    </form>
  );
}
