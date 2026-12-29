"use client";

import { Loading } from "@/components/ui/loading";
import { useCallback, useEffect, useState } from "react";
import { AlarmClock, Check, Pause, Play, Repeat, Trash2 } from "lucide-react";
import { LoadError } from "@/components/load-error";
import type { CrmMember } from "@/components/member-picker";
import { PageHeader } from "@/components/page-header";
import { taskRequest } from "@/components/tasks/api";
import { AddButton } from "@/components/ui/add-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { confirmAction, showProblem } from "@/components/ui/confirm";
import { EmptyState } from "@/components/ui/empty-state";
import { useEvents } from "@/components/use-events";
import { dayProgress, describePlan, REMINDER_GROUPS, reminderMoment, type ReminderDto, type ReminderGroup } from "@/lib/reminders";
import { cn } from "@/lib/utils";
import { AlarmStatus } from "./alarm-status";
import { ReminderDialog } from "./reminder-dialog";

const FILTERS = [
  { id: "todos", label: "Todos" },
  { id: "hoy", label: "Hoy" },
  { id: "vencidas", label: "Vencidas" },
  { id: "proximas", label: "Próximas" },
] as const;
type Filter = (typeof FILTERS)[number]["id"];
const REFRESH_MS = 60_000;

export function RemindersClient({ userId, admin }: { userId: string; admin: boolean }) {
  const [data, setData] = useState<{ reminders: ReminderDto[]; timezone: string } | null>(null);
  const [members, setMembers] = useState<CrmMember[]>([]);
  const [team, setTeam] = useState(false);
  const [filter, setFilter] = useState<Filter>("todos");
  const [editing, setEditing] = useState<ReminderDto | "new" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await taskRequest<{ reminders: ReminderDto[]; timezone: string }>(`/api/recordatorios${team ? "?equipo=1" : ""}`));
      setFailed(false);
    } catch { setFailed(true); }
  }, [team]);

  useEffect(() => {
    void load();
    const refresh = () => { if (document.visibilityState === "visible") void load(); };
    // Lo que hoy es «próximo» pasa a «hoy» aunque nadie toque la pantalla.
    const timer = window.setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [load]);
  useEvents({ onNotification: () => void load(), onReconnect: () => void load() });
  useEffect(() => {
    if (admin) taskRequest<{ members: CrmMember[] }>("/api/members").then((team) => setMembers(team.members)).catch(() => undefined);
  }, [admin]);

  async function act(reminder: ReminderDto, run: () => Promise<unknown>) {
    setBusy(reminder.id);
    try { await run(); } catch (error) { void showProblem("No se guardó el cambio", error instanceof Error ? error.message : undefined); }
    await load();
    setBusy(null);
  }
  const setState = (reminder: ReminderDto, body: Record<string, unknown>) => act(reminder, () => taskRequest(`/api/recordatorios/${reminder.id}/estado`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  async function remove(reminder: ReminderDto) {
    if (!(await confirmAction({ title: `¿Eliminar «${reminder.title}»?`, description: "Ya no volverá a avisar.", confirmLabel: "Eliminar", tone: "danger" }))) return;
    await act(reminder, () => taskRequest(`/api/recordatorios/${reminder.id}`, { method: "DELETE" }));
  }

  const reminders = data?.reminders ?? [];
  const count = (id: Filter) => id === "todos" ? reminders.length : reminders.filter((item) => item.group === id).length;
  const groups = (Object.keys(REMINDER_GROUPS) as ReminderGroup[])
    .filter((group) => filter === "todos" || group === filter)
    .map((group) => ({ group, items: reminders.filter((item) => item.group === group) }))
    .filter(({ items }) => items.length > 0);
  const { done, total } = dayProgress(reminders);
  const percent = total ? Math.round((done / total) * 100) : 0;

  return <>
    {editing && data ? (
      <ReminderDialog
        reminder={editing === "new" ? null : editing}
        members={admin ? members : null}
        userId={userId}
        timezone={data.timezone}
        onClose={() => setEditing(null)}
        onSaved={() => { setEditing(null); void load(); }}
      />
    ) : null}
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        module="Trabajo · Recordatorios"
        title="Recordatorios"
        description="Avisos de una sola vez o que se repiten por horas, días, semanas o meses"
        actions={<AddButton full disabled={!data} onClick={() => setEditing("new")}>Agregar recordatorio</AddButton>}
      />
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="mx-auto max-w-3xl space-y-5">
          {total > 0 ? (
            <div data-reminder-progress>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="font-medium">{done === total ? "Terminaste lo de hoy" : `${done} de ${total} atendidos hoy`}</span>
                <span className="tabular-nums text-text-2">{percent}%</span>
              </div>
              <div role="progressbar" aria-label="Avance de hoy" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} className="mt-2 h-2 overflow-hidden rounded-full bg-accent">
                <div className="h-full rounded-full bg-brand transition-[width]" style={{ width: `${percent}%` }} />
              </div>
            </div>
          ) : null}
          <div role="group" aria-label="Filtrar recordatorios" className="grid grid-cols-4 gap-2 sm:flex">
            {FILTERS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                data-reminder-filter={id}
                aria-pressed={filter === id}
                onClick={() => setFilter(id)}
                className={cn("min-h-11 rounded-xl border px-1 text-[13px] font-medium sm:min-h-9 sm:px-3.5",
                  filter === id ? "border-brand bg-brand text-brand-fg" : "border-input bg-card text-text-2 hover:text-foreground")}
              >
                {label} <span className="tabular-nums">{count(id)}</span>
              </button>
            ))}
          </div>
          {admin ? (
            <label className="flex min-h-9 items-center gap-2 text-sm max-md:min-h-11">
              <input type="checkbox" checked={team} onChange={(event) => setTeam(event.target.checked)} />Ver los de todo el equipo
            </label>
          ) : null}

          <AlarmStatus />

          {failed && !data ? <LoadError message="No se pudieron cargar los recordatorios." onRetry={() => void load()} /> : !data ? <Loading rows={4} label="Cargando recordatorios…" /> : groups.length > 0 ? groups.map(({ group, items }) => (
            <section key={group} data-reminder-group={group}>
              <h2 className="mb-2 text-sm font-semibold">{REMINDER_GROUPS[group]} <span className="font-medium text-text-2">{items.length}</span></h2>
              <ul className="space-y-2">
                {items.map((reminder) => (
                  <li key={reminder.id} data-reminder={reminder.id} className="rounded-xl border bg-card p-3 sm:p-4">
                    <button type="button" aria-label={`Editar ${reminder.title}`} onClick={() => setEditing(reminder)} className="flex w-full items-start gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", group === "pausados" || group === "hechos" ? "bg-secondary text-text-2" : "bg-brand text-brand-fg")}>
                        {reminder.repeat === "once" ? <AlarmClock className="h-5 w-5" aria-hidden /> : <Repeat className="h-5 w-5" aria-hidden />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium leading-snug [overflow-wrap:anywhere]">{reminder.title}</span>
                        {reminder.at ? <span className={cn("mt-0.5 block text-sm", group === "vencidas" ? "text-danger-text" : reminder.waiting ? "text-warning-text" : "text-text-2")}>{reminder.waiting ? "Era para el " : ""}{reminderMoment(reminder.at, data.timezone)}</span> : null}
                        {reminder.notes ? <span className="mt-1 line-clamp-2 block text-[13px] text-text-2 [overflow-wrap:anywhere]">{reminder.notes}</span> : null}
                        <span className="mt-2 flex flex-wrap gap-1.5">
                          <Badge variant="secondary">{describePlan(reminder)}</Badge>
                          {reminder.assignedUserId !== userId ? <Badge variant="outline">{reminder.assignedName ? `Para ${reminder.assignedName}` : "Sin persona"}</Badge> : null}
                        </span>
                      </span>
                    </button>
                    <div className="mt-3 flex items-center justify-end gap-2">
                      <Button type="button" variant="ghost" size="icon" className="max-md:h-11 max-md:w-11" aria-label={`Eliminar ${reminder.title}`} disabled={busy === reminder.id} onClick={() => void remove(reminder)}><Trash2 className="h-4 w-4" aria-hidden /></Button>
                      {reminder.repeat !== "once" ? (
                        <Button type="button" variant="outline" className="max-md:h-11" disabled={busy === reminder.id} onClick={() => void setState(reminder, { action: reminder.active ? "pausar" : "reanudar" })}>
                          {reminder.active ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}{reminder.active ? "Pausar" : "Reanudar"}
                        </Button>
                      ) : null}
                      {reminder.at ? (
                        <Button type="button" className="max-md:h-11" disabled={busy === reminder.id} onClick={() => void setState(reminder, { action: "hecho", at: reminder.at })}><Check className="h-4 w-4" aria-hidden />Hecho</Button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )) : filter === "todos" ? (
            <EmptyState icon={AlarmClock} title="No hay recordatorios" description="Crea el primero y te avisamos en la campana y en tu celular cuando llegue la hora." action={<AddButton onClick={() => setEditing("new")}>Crear el primero</AddButton>} />
          ) : (
            <EmptyState icon={AlarmClock} title="No hay nada en este filtro" action={<Button size="sm" variant="outline" onClick={() => setFilter("todos")}>Ver todos</Button>} />
          )}
        </div>
      </div>
    </div>
  </>;
}
