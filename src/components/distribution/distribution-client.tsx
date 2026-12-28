"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Users } from "lucide-react";
import { CheckRow, SpecialtyPicker, ZonePicker } from "@/components/distribution/advisor-fields";
import { LoadError } from "@/components/load-error";
import { Button } from "@/components/ui/button";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { DataFields } from "@/components/ui/data-fields";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { ASSIGNMENT_REASONS, DEFAULT_ADVISOR, MEASURE_LABELS, MEASURES, PUBLIC_FIELD_LABELS, PUBLIC_FIELDS, type AdvisorMetrics, type AdvisorRules, type Distribution } from "@/lib/lead-distribution";
import { QUESTION_IDS, QUESTIONS, TIMELINES } from "@/lib/lead-questions";
import type { AssignmentRow } from "@/server/distribution/assign";

type Overview = { config: Distribution; waiting: number; history: AssignmentRow[]; timezone: string; members: { userId: string; name: string; role: string; metrics: AdvisorMetrics; score: number | null }[] };
const URL = "/api/settings/reparto";
const DAYS = [["mon", "Lun"], ["tue", "Mar"], ["wed", "Mié"], ["thu", "Jue"], ["fri", "Vie"], ["sat", "Sáb"], ["sun", "Dom"]] as const;
const SELECT = "h-11 w-full rounded-lg border border-input bg-card px-3 text-base sm:h-9 sm:text-sm";
const pct = (value: number | null) => (value === null ? "Sin datos" : `${value}%`);
const duration = (minutes: number | null) => (minutes === null ? "Sin datos" : minutes < 60 ? `${minutes} min` : minutes < 1440 ? `${Math.round(minutes / 6) / 10} h` : `${Math.round(minutes / 144) / 10} días`);
const errorOf = async (response: Response | null, fallback: string) => ((await response?.json().catch(() => null)) as { error?: { message?: string } } | null)?.error?.message ?? fallback;

export function DistributionClient() {
  const [data, setData] = useState<Overview | null>(null);
  const [config, setConfig] = useState<Distribution | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const show = useCallback((overview: Overview) => { setData(overview); setConfig(overview.config); }, []);
  const load = useCallback(async () => {
    setFailed(false);
    const response = await fetch(URL).catch(() => null);
    if (response?.ok) show(await response.json());
    else setFailed(true);
  }, [show]);
  useEffect(() => { void load(); }, [load]);

  if (failed) return <LoadError message="No se pudo cargar el reparto." onRetry={() => void load()} />;
  if (!data || !config) return <p className="text-sm text-muted-foreground">Cargando el reparto…</p>;

  const dirty = JSON.stringify(config) !== JSON.stringify(data.config);
  const set = (change: Partial<Distribution>) => { setNotice(""); setConfig({ ...config, ...change }); };
  const setPage = (change: Partial<Distribution["page"]>) => set({ page: { ...config.page, ...change } });
  const rulesOf = (userId: string) => config.advisors[userId] ?? DEFAULT_ADVISOR;
  const setRules = (userId: string, change: Partial<AdvisorRules>) => set({ advisors: { ...config.advisors, [userId]: { ...rulesOf(userId), ...change } } });
  const taking = data.members.filter((member) => rulesOf(member.userId).participates);

  async function save() {
    setBusy(true); setError(""); setNotice("");
    const response = await fetch(URL, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ config, before: data!.config.advisors }) }).catch(() => null);
    setBusy(false);
    if (!response?.ok) return setError(await errorOf(response, "No se pudo guardar. Inténtalo de nuevo."));
    show(await response.json());
    setNotice("Reparto guardado.");
  }

  async function distributeNow() {
    setBusy(true); setError(""); setNotice("");
    const response = await fetch(`${URL}/repartir`, { method: "POST" }).catch(() => null);
    setBusy(false);
    if (!response?.ok) return setError(await errorOf(response, "No se pudo repartir. Inténtalo de nuevo."));
    const { assigned, waiting } = await response.json() as { assigned: number; waiting: number };
    await load();
    setNotice(assigned === 0 ? "Nadie puede recibir en este momento. Revisa quién participa, su disponibilidad y su tope." : `${assigned === 1 ? "Se asignó 1 prospecto" : `Se asignaron ${assigned} prospectos`}${waiting ? ` y ${waiting === 1 ? "queda 1" : `quedan ${waiting}`} sin asesor` : ""}.`);
  }

  return (
    <div className="max-w-3xl space-y-4 pb-24" data-distribution>
      <div className="rounded-[var(--radius-card)] border bg-card p-4 sm:p-5">
        <CheckRow label="Repartir los prospectos nuevos entre los asesores" help="Apagado, los prospectos llegan sin responsable y los asignas a mano, como hasta ahora." checked={config.enabled} onChange={(enabled) => set({ enabled })} />
        {config.enabled && taking.length === 0 && <p className="mt-1 rounded-lg bg-warning-tint p-3 text-sm text-warning-text">Todavía nadie participa. Elige a los asesores aquí abajo.</p>}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t pt-3">
          <p className="text-sm" data-waiting={data.waiting}>{data.waiting === 0 ? "No hay prospectos abiertos sin asesor." : data.waiting === 1 ? "Hay 1 prospecto abierto sin asesor." : `Hay ${data.waiting} prospectos abiertos sin asesor.`}</p>
          {data.waiting > 0 && <Button variant="outline" size="sm" disabled={busy || dirty || !data.config.enabled} onClick={() => void distributeNow()}>Repartir ahora</Button>}
        </div>
      </div>

      <CollapsibleSection title="Asesores que participan" summary={`${taking.length} de ${data.members.length}`} defaultOpen contentClassName="divide-y">
        {data.members.map((member) => {
          const rules = rulesOf(member.userId);
          const metrics = member.metrics;
          return (
            <section key={member.userId} data-advisor={member.name} className="py-4 first:pt-1 last:pb-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CheckRow label={member.name} checked={rules.participates} onChange={(participates) => setRules(member.userId, { participates })} />
                {!rules.available && <span className="rounded-full bg-warning px-2.5 py-1 text-xs font-medium text-white">No disponible</span>}
              </div>
              <DataFields className="mt-1" columns={4} items={[
                { label: "Prospectos abiertos", value: metrics.active },
                { label: "Recibidos en 90 días", value: metrics.received },
                { label: "Atendidos", value: pct(metrics.attendedPct) },
                { label: "Responde en", value: duration(metrics.responseMinutes) },
                { label: "Con seguimiento", value: pct(metrics.followUpPct) },
                { label: "Conversión", value: pct(metrics.conversionPct) },
                { label: "Uso útil del CRM", value: pct(metrics.usePct) },
                { label: "Puntos", value: member.score ?? "No recibe" },
              ]} />
              {rules.participates && (
                <div className="mt-3 space-y-4 rounded-xl bg-subtle p-3">
                  <CheckRow label="Disponible" help="El asesor también lo cambia en «Mi cuenta»." checked={rules.available} onChange={(available) => setRules(member.userId, { available })} />
                  <label className="block space-y-1 text-sm font-medium">Máximo de prospectos abiertos
                    <NumberInput value={rules.capacity ?? ""} decimals={0} min={1} max={5000} placeholder="Sin tope" onValueChange={(value) => setRules(member.userId, { capacity: value ? Math.max(1, Math.min(5000, Number(value))) : null })} />
                  </label>
                  <div className="space-y-2"><p className="text-sm font-medium">Especialidades</p><SpecialtyPicker label={`Especialidades de ${member.name}`} value={rules.specialties} onChange={(specialties) => setRules(member.userId, { specialties })} /></div>
                  <ZonePicker label="Zonas" value={rules.zones} onChange={(zones) => setRules(member.userId, { zones })} />
                </div>
              )}
            </section>
          );
        })}
      </CollapsibleSection>

      <CollapsibleSection title="Cómo se elige al asesor" summary={config.mode === "equitativo" ? "Por turnos" : "Por desempeño"} contentClassName="space-y-4">
        <label className="block space-y-1 text-sm font-medium">Forma de repartir
          <select className={SELECT} value={config.mode} onChange={(event) => set({ mode: event.target.value as Distribution["mode"] })}>
            <option value="equitativo">Por turnos: le toca a quien lleva más tiempo sin recibir</option>
            <option value="rendimiento">Por desempeño: le toca a quien tiene más puntos</option>
          </select>
        </label>
        <CheckRow label="Preferir a quien atiende esa zona o tipo de propiedad" help="Si nadie coincide, participan todos." checked={config.matchProfile} onChange={(matchProfile) => set({ matchProfile })} />
        {config.mode === "rendimiento" && (
          <div className="space-y-3">
            <p className="text-sm text-text-2">Escribe cuánto pesa cada cosa, de 0 a 100. Con 0 no cuenta. Quien todavía no tiene datos recibe la mitad de los puntos, para no castigar a los nuevos.</p>
            {MEASURES.map((measure) => (
              <label key={measure} className="grid grid-cols-[minmax(0,1fr)_5.5rem] items-center gap-3 text-sm">
                <span><span className="font-medium">{MEASURE_LABELS[measure].label}</span><span className="block text-xs text-text-2">{MEASURE_LABELS[measure].help}</span></span>
                <NumberInput aria-label={`Peso de ${MEASURE_LABELS[measure].label}`} value={config.weights[measure]} decimals={0} min={0} max={100} onValueChange={(value) => set({ weights: { ...config.weights, [measure]: Math.min(100, Number(value || 0)) } })} />
              </label>
            ))}
          </div>
        )}
        <div className="border-t pt-3">
          <p className="text-sm font-medium">Qué prospectos se reparten</p>
          <CheckRow label="Formularios de anuncios de Meta" checked={config.origins.formularios} onChange={(formularios) => set({ origins: { ...config.origins, formularios } })} />
          <CheckRow label="Página del inventario y sitio web" checked={config.origins.web} onChange={(web) => set({ origins: { ...config.origins, web } })} />
          <CheckRow label="Personas que escriben por primera vez a un chat" checked={config.origins.chats} onChange={(chats) => set({ origins: { ...config.origins, chats } })} />
        </div>
      </CollapsibleSection>

      <CollapsibleSection title="Si nadie lo atiende" summary={config.reassign.enabled ? `Pasa a otro asesor en ${duration(config.reassign.minutes)}` : "Se queda con su asesor"} contentClassName="space-y-4">
        <CheckRow label="Pasarlo a otro asesor" help="Cuenta como atención un mensaje escrito por una persona, una nota, una cita o un cambio de etapa. Lo que asignas a mano nunca se mueve solo, y nadie cambia de asesor más de dos veces." checked={config.reassign.enabled} onChange={(enabled) => set({ reassign: { ...config.reassign, enabled } })} />
        {config.reassign.enabled && (
          <label className="block space-y-1 text-sm font-medium">Después de
            <select className={SELECT} value={config.reassign.minutes} onChange={(event) => set({ reassign: { ...config.reassign, minutes: Number(event.target.value) } })}>
              {[...new Set([15, 30, 60, 120, 240, 480, 1440, config.reassign.minutes])].sort((a, b) => a - b).map((minutes) => <option key={minutes} value={minutes}>{duration(minutes)} de horario abierto</option>)}
            </select>
          </label>
        )}
        <div className="space-y-2">
          <p className="text-sm font-medium">Horario de atención</p>
          <div role="group" aria-label="Días de atención" className="flex flex-wrap gap-2">
            {DAYS.map(([key, label]) => {
              const on = config.schedule.days.includes(key);
              return <button key={key} type="button" aria-pressed={on} disabled={on && config.schedule.days.length === 1} onClick={() => set({ schedule: { ...config.schedule, days: DAYS.map(([day]) => day).filter((day) => (day === key ? !on : config.schedule.days.includes(day))) } })} className={`min-h-11 rounded-full border px-3 text-sm sm:min-h-9 ${on ? "border-brand bg-brand font-medium text-brand-fg" : "border-border-strong text-text-2"}`}>{label}</button>;
            })}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 text-sm">Abre<Input type="time" value={config.schedule.start} onChange={(event) => event.target.value && set({ schedule: { ...config.schedule, start: event.target.value } })} /></label>
            <label className="space-y-1 text-sm">Cierra<Input type="time" value={config.schedule.end} onChange={(event) => event.target.value && set({ schedule: { ...config.schedule, end: event.target.value } })} /></label>
          </div>
          <p className="text-xs text-text-2">Con esos días también se mide el uso útil del CRM.</p>
        </div>
      </CollapsibleSection>

      <CollapsibleSection title="Botón «Quiero que me atiendan»" summary={config.page.enabled ? "Encendido" : "Apagado"} contentClassName="space-y-4">
        <CheckRow label="Mostrarlo en la página de cada propiedad" help={<>Necesita la página pública encendida en <Link href="/catalog" className="underline">Inventario</Link>, con «Compartir inventario».</>} checked={config.page.enabled} onChange={(enabled) => setPage({ enabled })} />
        {config.page.enabled && (
          <>
            <CheckRow label="Dejar que la persona elija a su asesor" help="Si no elige, le toca a quien diga el reparto." checked={config.page.chooseAdvisor} onChange={(chooseAdvisor) => setPage({ chooseAdvisor })} />
            {config.page.chooseAdvisor && (
              <>
                <div><p className="text-sm font-medium">Quién sale al público</p>
                  {data.members.map((member) => <CheckRow key={member.userId} label={member.name} checked={rulesOf(member.userId).visible} onChange={(visible) => setRules(member.userId, { visible })} />)}
                </div>
                <div><p className="text-sm font-medium">Qué datos se ven</p>
                  <div className="grid sm:grid-cols-2">{PUBLIC_FIELDS.map((field) => <CheckRow key={field} label={PUBLIC_FIELD_LABELS[field]} checked={config.page.fields[field]} onChange={(checked) => setPage({ fields: { ...config.page.fields, [field]: checked } })} />)}</div>
                  <p className="text-xs text-text-2">Cada asesor escribe los suyos en «Mi cuenta». Solo salen si los llenó.</p>
                </div>
              </>
            )}
            <CheckRow label="Preguntar si acepta ver tus anuncios" help="Casilla opcional y sin marcar. Solo quien la marca puede entrar a un público de Meta." checked={config.page.adsConsent} onChange={(adsConsent) => setPage({ adsConsent })} />
            <div><p className="text-sm font-medium">Preguntas</p>
              <p className="text-xs text-text-2">Nombre, teléfono y permiso para contactar siempre se piden. El correo es opcional.</p>
              <div className="mt-2 divide-y">
                {QUESTION_IDS.map((id) => {
                  const question = config.page.questions[id];
                  const change = (patch: Partial<typeof question>) => setPage({ questions: { ...config.page.questions, [id]: { ...question, ...patch } } });
                  return (
                    <div key={id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                      <CheckRow label={QUESTIONS[id].label} help={QUESTIONS[id].note} checked={question.on} onChange={(on) => change({ on })} />
                      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" aria-label={`${QUESTIONS[id].label} obligatoria`} disabled={!question.on} checked={question.on && question.required} onChange={(event) => change({ required: event.target.checked })} />Obligatoria</label>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </CollapsibleSection>

      <CollapsibleSection title="Prioridad automática" summary={config.priority.enabled ? "Según cuándo la necesita" : "Apagada"} contentClassName="space-y-3">
        <CheckRow label="Poner la prioridad según el plazo que contestó" help="Solo al llegar y con esta regla tuya. La prioridad que ponga una persona nunca se cambia." checked={config.priority.enabled} onChange={(enabled) => set({ priority: { ...config.priority, enabled } })} />
        {config.priority.enabled && (
          <>
            {TIMELINES.map((timeline) => (
              <label key={timeline} className="grid grid-cols-[minmax(0,1fr)_9rem] items-center gap-3 text-sm">{timeline}
                <select className={SELECT} value={config.priority.byTimeline[timeline]} onChange={(event) => set({ priority: { ...config.priority, byTimeline: { ...config.priority.byTimeline, [timeline]: event.target.value as "alta" } } })}>
                  <option value="alta">Alta</option><option value="media">Media</option><option value="baja">Baja</option><option value="">Sin prioridad</option>
                </select>
              </label>
            ))}
            <CheckRow label="Para «Alta», pedir que ya sepa cómo va a pagar" help="Sin forma de pago definida queda en Media." checked={config.priority.needsPayment} onChange={(needsPayment) => set({ priority: { ...config.priority, needsPayment } })} />
          </>
        )}
      </CollapsibleSection>

      <CollapsibleSection title="Últimas asignaciones" summary={data.history.length ? `${data.history.length} más recientes` : "Ninguna"}>
        {data.history.length === 0 ? <EmptyState icon={Users} title="Aún no hay asignaciones" description="Aquí verás quién recibió cada prospecto, cuándo y por qué." /> : (
          <ul className="divide-y" data-history>
            {data.history.map((row) => (
              <li key={row.id} className="py-3">
                <Link href={`/contacts?contact=${row.contactId}`} className="text-sm font-medium hover:underline">{row.contact}</Link>
                <DataFields className="mt-1" layout="lines" items={[
                  { label: "Asesor", value: row.to ?? "Sin asesor" },
                  row.from && { label: "Antes", value: row.from },
                  { label: "Motivo", value: `${ASSIGNMENT_REASONS[row.reason] ?? "Asignación"}${row.by ? `, por ${row.by}` : ""}` },
                  { label: "Fecha", value: new Date(row.at).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short", timeZone: data.timezone }) },
                ]} />
              </li>
            ))}
          </ul>
        )}
      </CollapsibleSection>

      {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
      {notice && <p role="status" className="text-sm text-success-text">{notice}</p>}
      <Button disabled={busy || !dirty} onClick={() => void save()}>{busy ? "Guardando…" : dirty ? "Guardar reparto" : "Sin cambios por guardar"}</Button>
    </div>
  );
}
