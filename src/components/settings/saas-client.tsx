"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DataFields } from "@/components/ui/data-fields";
import { Building2, ChevronDown, LogIn, Plus, ReceiptText, Tag, X } from "lucide-react";
import { LoadError } from "@/components/load-error";
import { ModuleSearch } from "@/components/module-search";
import { request } from "@/components/notifications/api";
import { Check, Field, selectClass, Tabs } from "@/components/notifications/fields";
import { PhoneList, PhoneRow, Pill } from "@/components/phone-list";
import { switchBusiness } from "@/components/switch-business";
import { Button } from "@/components/ui/button";
import { BusinessAccounts, type ClientBusiness, type ClientsResponse } from "@/components/settings/client-businesses-card";
import { price, shortDate, UsageBars } from "@/components/settings/plan-parts";
import { confirmAction } from "@/components/ui/confirm";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { Textarea } from "@/components/ui/textarea";
import { formatMoneyCents } from "@/lib/money";
import { coverage, LIMITS, monthlyIncome, PAYMENT_METHODS, PERIODS, SAAS_CURRENCIES, STATES, type Business, type LimitKind, type Payment, type Plan, type PlanInput } from "@/lib/saas";
import { matchesAllTerms } from "@/lib/search";
import { Loading } from "@/components/ui/loading";

type Overview = { plans: Plan[]; businesses: Business[]; payments: Payment[]; today: string };
const API = "/api/settings/saas";
const KINDS = Object.keys(LIMITS) as LimitKind[];
const toCents = (value: string) => Math.round(Number(value || 0) * 100);
const toCount = (value: string) => (value.trim() === "" ? null : Number(value));

function endsText({ state, endsOn }: Pick<Business, "state" | "endsOn">): string {
  if (!endsOn || state === "suspendido") return "";
  return `${{ prueba: "prueba hasta el", prueba_vencida: "la prueba terminó el", vencido: "venció el" }[state as string] ?? "pagado hasta el"} ${shortDate(endsOn)}`;
}

export function SaasClient() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"negocios" | "planes" | "pagos">("negocios");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [plan, setPlan] = useState<Plan | "new" | null>(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    const result = await request<Overview>(API);
    if (result.ok) { setData(result.data); setError(""); } else setError(result.message);
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (!data) return error ? <LoadError message={error} onRetry={() => void load()} /> : <Loading kind="form" rows={4} label="Cargando…" />;
  const clients = data.businesses.filter((item) => !item.isPrincipal);
  const businesses = clients.filter((item) => matchesAllTerms(query, { text: [item.name, item.subscription?.planName, STATES[item.state].label] }));
  const income = monthlyIncome(clients);
  const attention = clients.filter((item) => ["por_vencer", "vencido", "prueba_vencida"].includes(item.state)).length;
  const viewing = data.businesses.find((item) => item.id === open);
  const openBusiness = (id: string, pay = false) => { setPaying(pay); setOpen(id); };
  return (
    <div className="max-w-3xl space-y-5" data-saas>
      <header>
        <h2 className="text-xl font-semibold">Panel SaaS</h2>
        <p className="text-sm text-text-2">Los negocios que usan tu CRM, su plan y sus pagos.</p>
      </header>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Tabs label="Sección" tabs={{ negocios: "Negocios", planes: "Planes", pagos: "Pagos" }} active={tab} onChange={setTab} />

      {tab === "negocios" && <>
        <dl className="grid grid-cols-2 gap-3">
          <Stat label="Negocios" value={String(clients.length)} />
          <Stat label="Por atender" value={String(attention)} />
        </dl>
        <Button className="h-11 w-full sm:w-auto" onClick={() => setAdding(true)}><Plus className="h-4 w-4" />Agregar negocio</Button>
        {clients.length > 0 && <ModuleSearch value={query} onChange={setQuery} placeholder="Buscar negocio o plan…" />}
        {data.plans.length === 0 && <p className="rounded-[16px] border bg-subtle p-4 text-sm">Empieza en la pestaña «Planes»: crea el primero con su precio y sus límites. Luego ponle plan a cada negocio.</p>}
        {businesses.length === 0 ? <p className="text-sm text-text-2">{query.trim() ? `Ningún negocio coincide con «${query.trim()}».` : "Todavía no hay negocios de clientes. El tuyo no lleva plan."}</p> : (
          <PhoneList data-saas-businesses="">{businesses.map((item) => (
            <PhoneRow key={item.id} icon={Building2} label={`Abrir ${item.name}`} title={item.name}
              fields={[
                item.subscription && { label: "Plan", value: item.subscription.planName },
                endsText(item) && { label: "Vigencia", value: endsText(item) },
                { label: "Usuarios", value: item.usage.usuarios },
              ]}
              pills={<Pill tone={STATES[item.state].tone}>{STATES[item.state].label}</Pill>}
              value={item.subscription ? item.subscription.priceCents === 0 ? "Gratis" : formatMoneyCents(item.subscription.priceCents, item.subscription.currency) : undefined}
              valueNote={item.subscription?.priceCents ? PERIODS[item.subscription.period] : undefined}
              onOpen={() => openBusiness(item.id)} />
          ))}</PhoneList>
        )}
      </>}

      {tab === "planes" && <>
        <p className="text-sm text-text-2">Cada plan con los negocios que lo tienen.</p>
        <Button className="h-11 w-full sm:w-auto" onClick={() => setPlan("new")}><Plus className="h-4 w-4" />Agregar plan</Button>
        {data.plans.length === 0 ? <p className="text-sm text-text-2">Todavía no hay planes.</p> : (
          <div className="space-y-3" data-saas-plans="">{data.plans.map((item) => (
            <PhoneList key={item.id}>
              <PhoneRow icon={Tag} label={`Editar plan ${item.name}`} title={item.name}
                fields={KINDS.map((kind) => ({ label: LIMITS[kind].many.replace(/^./, (letter) => letter.toUpperCase()), value: item.limits[kind] === null ? "Sin límite" : item.limits[kind]!.toLocaleString("es-MX") }))}
                pills={<>{!item.active && <Pill>Inactivo</Pill>}{item.trialDays > 0 && <Pill tone="info">{item.trialDays} {item.trialDays === 1 ? "día" : "días"} de prueba</Pill>}{item.businesses === 0 && <Pill>Sin negocios</Pill>}</>}
                value={item.priceCents === 0 ? "Gratis" : formatMoneyCents(item.priceCents, item.currency)} valueNote={item.priceCents ? PERIODS[item.period] : undefined}
                onOpen={() => setPlan(item)} />
              {clients.filter((client) => client.subscription?.planId === item.id).map((client) => (
                <Nested key={client.id} label={`Abrir ${client.name}`} onOpen={() => openBusiness(client.id)} title={client.name} sub={endsText(client)}
                  end={<Pill tone={STATES[client.state].tone}>{STATES[client.state].label}</Pill>} />
              ))}
            </PhoneList>
          ))}</div>
        )}
      </>}

      {tab === "pagos" && <>
        <dl><Stat label="Ingreso al mes" value={income.length ? income.map((item) => formatMoneyCents(item.cents, item.currency)).join(" + ") : "$0.00"} /></dl>
        <Payments clients={clients} payments={data.payments} reload={load} onOpen={openBusiness} onPay={(id) => openBusiness(id, true)} />
      </>}

      {viewing && <BusinessDialog key={viewing.id} business={viewing} startPaying={paying} data={data} reload={load} onClose={() => setOpen(null)} />}
      {plan && <PlanDialog plan={plan === "new" ? null : plan} onClose={() => setPlan(null)} onSaved={async () => { setPlan(null); await load(); }} />}
      {adding && <NewBusinessDialog plans={data.plans.filter((item) => item.active)} onClose={() => setAdding(false)} reload={load} />}
    </div>
  );
}

function Stat({ label, value, className }: { label: string; value: string; className?: string }) {
  return <div className={`rounded-[16px] border bg-card p-3.5 shadow-xs ${className ?? ""}`}><dt className="text-[13px] text-text-2">{label}</dt><dd className="break-words text-xl font-bold tabular-nums">{value}</dd></div>;
}

/** Un renglón que pertenece al de arriba: sangrado y más ligero. */
function Nested({ title, sub, end, label, onOpen }: { title: string; sub?: React.ReactNode; end?: React.ReactNode; label?: string; onOpen?: () => void }) {
  const body = <><span className="min-w-0 flex-1"><span className="block break-words text-sm font-medium">{title}</span>{sub && <span className="block break-words text-[13px] text-text-2">{sub}</span>}</span><span className="shrink-0 text-right text-sm">{end}</span></>;
  const style = "flex min-h-12 w-full items-center gap-3 py-2 pl-[68px] pr-3.5 text-left";
  return <li className="bg-subtle">{onOpen ? <button type="button" aria-label={label} onClick={onOpen} className={`${style} active:bg-accent`}>{body}</button> : <div className={style}>{body}</div>}</li>;
}

/** Cada negocio con sus pagos debajo. Los de un negocio borrado se conservan al final. */
function Payments({ clients, payments, reload, onOpen, onPay }: { clients: Business[]; payments: Payment[]; reload: () => Promise<void>; onOpen: (id: string) => void; onPay: (id: string) => void }) {
  const [error, setError] = useState("");
  async function cancel(item: Payment) {
    if (!(await confirmAction({ title: "¿Anular este pago?", description: `${item.organizationName} vuelve a la fecha que tenía antes. El pago se queda en la lista como anulado.`, confirmLabel: "Anular" }))) return;
    const result = await request(`${API}/payments/${item.id}`, "DELETE");
    setError(result.ok ? "" : result.message);
    await reload();
  }
  const row = (item: Payment, named = false) => (
    <Nested key={item.id} title={named ? item.organizationName : shortDate(item.paidOn)}
      sub={<DataFields layout="lines" className="mt-0.5" items={[
        named && { label: "Fecha", value: shortDate(item.paidOn) },
        { label: "Método", value: PAYMENT_METHODS[item.method] },
        { label: "Cubre hasta", value: shortDate(item.coversUntil) },
        item.notes && { label: "Nota", value: item.notes },
      ]} />}
      end={<>
        <strong className={`block tabular-nums ${item.voided ? "line-through opacity-60" : ""}`}>{formatMoneyCents(item.amountCents, item.currency)}</strong>
        {item.voided ? <Pill tone="danger">Anulado</Pill> : item.canVoid && <Button variant="ghost" className="-mr-2 h-11 px-2 text-danger-text" aria-label={`Anular pago de ${item.organizationName}`} onClick={() => void cancel(item)}>Anular</Button>}
      </>} />
  );
  const known = new Set(clients.map((client) => client.id));
  const orphans = payments.filter((item) => !item.organizationId || !known.has(item.organizationId));
  if (clients.length === 0 && payments.length === 0) return <p className="text-sm text-text-2">Aquí verás cada negocio con sus pagos. Todavía no hay negocios.</p>;
  return <div className="space-y-3" data-saas-payments="">
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {clients.map((client) => {
      const own = payments.filter((item) => item.organizationId === client.id);
      return (
        <PhoneList key={client.id}>
          <PhoneRow icon={Building2} label={`Abrir ${client.name}`} title={client.name} sub={[client.subscription?.planName ?? "Sin plan", endsText(client)].filter(Boolean).join(" · ")}
            pills={client.subscription ? <Pill tone={STATES[client.state].tone}>{STATES[client.state].label}</Pill> : undefined} onOpen={() => onOpen(client.id)} />
          {own.map((item) => row(item))}
          <li className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 text-sm text-text-2">
            <span>{own.length === 0 ? "Sin pagos registrados" : ""}</span>
            {client.subscription ? <Button variant="outline" className="h-11" aria-label={`Registrar pago de ${client.name}`} onClick={() => onPay(client.id)}><Plus className="h-4 w-4" />Registrar pago</Button>
              : <Button variant="outline" className="h-11" aria-label={`Elegir plan de ${client.name}`} onClick={() => onOpen(client.id)}>Elegir plan</Button>}
          </li>
        </PhoneList>
      );
    })}
    {orphans.length > 0 && <PhoneList><PhoneRow icon={ReceiptText} title="Negocios eliminados" sub="Sus pagos se conservan" />{orphans.map((item) => row(item, true))}</PhoneList>}
  </div>;
}

function Dialog({ title, subtitle, onClose, onSubmit, submitLabel, busy, footer, children }: { title: string; subtitle?: string; onClose: () => void; onSubmit?: () => void; submitLabel?: string; busy?: boolean; footer?: React.ReactNode; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="sheet-overlay fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-overlay p-4 sm:items-center" onClick={onClose}>
      <form role="dialog" aria-modal="true" aria-label={title} className="form-dialog-shell my-auto max-w-2xl" noValidate
        onClick={(event) => event.stopPropagation()} onSubmit={(event) => { event.preventDefault(); onSubmit?.(); }}>
        <header className="form-dialog-header">
          <div className="min-w-0"><h3 className="form-dialog-title break-words">{title}</h3>{subtitle && <p className="mt-1 text-sm text-text-2">{subtitle}</p>}</div>
          <button type="button" aria-label="Cerrar" onClick={onClose} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-text-2 hover:bg-accent"><X className="h-5 w-5" aria-hidden /></button>
        </header>
        <div className="form-dialog-scroll space-y-3">{children}</div>
        {(footer || submitLabel) && <footer className="form-dialog-footer">{footer}{submitLabel && <Button type="submit" className="h-11" disabled={busy}>{busy ? "Guardando…" : submitLabel}</Button>}</footer>}
      </form>
    </div>
  );
}

function PlanDialog({ plan, onClose, onSaved }: { plan: Plan | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const [form, setForm] = useState({
    name: plan?.name ?? "", description: plan?.description ?? "", price: plan ? String(plan.priceCents / 100) : "", currency: plan?.currency ?? "MXN" as const, period: plan?.period ?? "mes" as const,
    trialDays: plan ? String(plan.trialDays) : "14", active: plan?.active ?? true,
    usuarios: plan?.limits.usuarios?.toString() ?? "", contactos: plan?.limits.contactos?.toString() ?? "", propiedades: plan?.limits.propiedades?.toString() ?? "",
  });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (next: Partial<typeof form>) => setForm((current) => ({ ...current, ...next }));

  async function save() {
    if (!form.name.trim()) { setError("Escribe el nombre del plan."); return; }
    const body: PlanInput = {
      name: form.name, description: form.description, priceCents: toCents(form.price), currency: form.currency, period: form.period, trialDays: Number(form.trialDays || 0), active: form.active,
      limits: { usuarios: toCount(form.usuarios), contactos: toCount(form.contactos), propiedades: toCount(form.propiedades) },
    };
    if (KINDS.some((kind) => body.limits[kind] === 0)) { setError("Un límite debe ser 1 o más. Déjalo vacío si no hay límite."); return; }
    setSaving(true);
    const result = await request(plan ? `${API}/plans/${plan.id}` : `${API}/plans`, plan ? "PUT" : "POST", body);
    setSaving(false);
    if (result.ok) await onSaved(); else setError(result.message);
  }
  async function remove() {
    if (!plan || !(await confirmAction({ title: `¿Eliminar el plan ${plan.name}?`, confirmLabel: "Eliminar" }))) return;
    const result = await request(`${API}/plans/${plan.id}`, "DELETE");
    if (result.ok) await onSaved(); else setError(result.message);
  }
  return (
    <Dialog title={plan ? `Plan ${plan.name}` : "Agregar plan"} onClose={onClose} onSubmit={() => void save()} submitLabel="Guardar plan" busy={saving} footer={<>
      {plan && plan.businesses === 0 && <Button type="button" variant="outline" className="mr-auto h-11 border-danger-soft text-danger-text" onClick={() => void remove()}>Eliminar</Button>}
    </>}>
      <section className="form-dialog-section space-y-4">
        <Field id="plan-name" label="Nombre"><Input id="plan-name" value={form.name} maxLength={80} placeholder="Básico" onChange={(event) => set({ name: event.target.value })} /></Field>
        <Field id="plan-description" label="Descripción (la ve tu cliente)"><Input id="plan-description" value={form.description} maxLength={300} onChange={(event) => set({ description: event.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field id="plan-price" label="Precio"><NumberInput id="plan-price" min={0} value={form.price} placeholder="0.00" onValueChange={(value) => set({ price: value })} /></Field>
          <Field id="plan-currency" label="Moneda"><select id="plan-currency" className={selectClass} value={form.currency} onChange={(event) => set({ currency: event.target.value as "MXN" })}>{SAAS_CURRENCIES.map((item) => <option key={item}>{item}</option>)}</select></Field>
          <Field id="plan-period" label="Se cobra"><select id="plan-period" className={selectClass} value={form.period} onChange={(event) => set({ period: event.target.value as "mes" })}><option value="mes">Cada mes</option><option value="anio">Cada año</option></select></Field>
          <Field id="plan-trial" label="Días de prueba"><NumberInput id="plan-trial" min={0} max={365} decimals={0} value={form.trialDays} onValueChange={(value) => set({ trialDays: value })} /></Field>
        </div>
      </section>
      <section className="form-dialog-section space-y-4">
        <div><h4 className="form-dialog-section-title">Límites</h4><p className="text-sm text-text-2">Vacío es sin límite. Solo frenan lo que captura el equipo: un prospecto que escribe siempre entra.</p></div>
        <div className="grid gap-3 sm:grid-cols-3">
          {KINDS.map((kind) => <Field key={kind} id={`plan-${kind}`} label={LIMITS[kind].label}><NumberInput id={`plan-${kind}`} min={0} decimals={0} placeholder="Sin límite" value={form[kind]} onValueChange={(value) => set({ [kind]: value })} /></Field>)}
        </div>
        <Check checked={form.active} onChange={(active) => set({ active })}>Se puede elegir para negocios nuevos</Check>
      </section>
      {plan && plan.businesses > 0 && <p className="text-sm text-text-2">Los límites nuevos valen de inmediato para {plan.businesses === 1 ? "el negocio que lo tiene" : `los ${plan.businesses} negocios que lo tienen`}. El precio acordado con cada uno no cambia.</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </Dialog>
  );
}

function BusinessDialog({ business, startPaying, data, reload, onClose }: { business: Business; startPaying: boolean; data: Overview; reload: () => Promise<void>; onClose: () => void }) {
  const current = business.subscription;
  const [planId, setPlanId] = useState(current?.planId ?? "");
  const [amount, setAmount] = useState(current ? String(current.priceCents / 100) : "");
  const [trialEndsOn, setTrialEndsOn] = useState(current?.trialEndsOn ?? "");
  const [paidUntil, setPaidUntil] = useState(current?.paidUntil ?? "");
  const [notes, setNotes] = useState(current?.notes ?? "");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [paying, setPaying] = useState(startPaying);
  const plans = data.plans.filter((item) => item.active || item.id === current?.planId);
  const chosen = plans.find((item) => item.id === planId);
  const payments = data.payments.filter((item) => item.organizationId === business.id && !item.voided).slice(0, 6);

  async function run(work: () => Promise<{ ok: true; data: unknown } | { ok: false; message: string }>, done: string) {
    setBusy(true);
    const result = await work();
    if (result.ok) await reload();
    setBusy(false);
    setMessage(result.ok ? { ok: true, text: done } : { ok: false, text: result.message });
    return result.ok;
  }
  const save = () => {
    if (!planId) { setMessage({ ok: false, text: "Elige un plan." }); return; }
    void run(() => request(`${API}/businesses/${business.id}`, "PUT", {
      planId, priceCents: toCents(amount), notes,
      ...(current ? { trialEndsOn: trialEndsOn || null, paidUntil: paidUntil || null } : {}),
    }), "Guardado");
  };
  async function toggle() {
    const suspend = current?.status !== "suspendido";
    if (suspend && !(await confirmAction({ title: `¿Suspender ${business.name}?`, description: "Su equipo no podrá entrar, la IA dejará de responder y sus envíos masivos se detienen. No se borra nada: los mensajes que lleguen se guardan y al reactivar todo sigue igual.", confirmLabel: "Suspender" }))) return;
    await run(() => request(`${API}/businesses/${business.id}/status`, "POST", { suspended: suspend }), suspend ? "Negocio suspendido" : "Negocio reactivado");
  }

  return (
    <Dialog title={business.name} subtitle={[STATES[business.state].label, endsText(business)].filter(Boolean).join(" · ")} onClose={onClose} onSubmit={save}
      submitLabel={paying ? undefined : "Guardar"} busy={busy}>
      {message && <p key={message.text} ref={(node) => node?.scrollIntoView({ block: "center" })} role={message.ok ? "status" : "alert"} className={message.ok ? "text-sm text-success-text" : "text-sm text-destructive"}>{message.text}</p>}
      <section className="form-dialog-section space-y-3">
        <h4 className="form-dialog-section-title">Uso</h4>
        <UsageBars usage={business.usage} limits={business.limits} />
        <div className="flex flex-wrap gap-2.5 pt-1">
          <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={async () => { const problem = await switchBusiness(business.id); if (problem) setMessage({ ok: false, text: problem }); }}><LogIn className="h-4 w-4" />Entrar</Button>
          {current && <Button type="button" variant="outline" disabled={busy} className={`h-11 ${current.status === "suspendido" ? "" : "border-danger-soft text-danger-text"}`} onClick={() => void toggle()}>{current.status === "suspendido" ? "Reactivar" : "Suspender"}</Button>}
        </div>
      </section>
      <section className="form-dialog-section space-y-4">
        <h4 className="form-dialog-section-title">Plan</h4>
        {plans.length === 0 ? <p className="text-sm text-text-2">Primero crea un plan en la pestaña «Planes».</p> : <>
          <Field id="business-plan" label="Plan"><select id="business-plan" className={selectClass} value={planId} onChange={(event) => { setPlanId(event.target.value); const next = plans.find((item) => item.id === event.target.value); setAmount(next ? String(next.priceCents / 100) : ""); }}>
            <option value="">Elige un plan…</option>
            {plans.map((item) => <option key={item.id} value={item.id}>{item.name} · {price(item)}</option>)}
          </select></Field>
          {chosen && <Field id="business-price" label={`Precio acordado (${chosen.currency}, ${PERIODS[chosen.period]})`}><NumberInput id="business-price" min={0} value={amount} onValueChange={setAmount} /></Field>}
          {current ? <div className="grid grid-cols-2 gap-3">
            <Field id="business-trial" label="Prueba hasta"><Input id="business-trial" type="date" value={trialEndsOn} onChange={(event) => setTrialEndsOn(event.target.value)} /></Field>
            <Field id="business-paid" label="Pagado hasta"><Input id="business-paid" type="date" value={paidUntil} onChange={(event) => setPaidUntil(event.target.value)} /></Field>
          </div> : chosen && chosen.trialDays > 0 && <p className="text-sm text-text-2">Empieza hoy con {chosen.trialDays} {chosen.trialDays === 1 ? "día" : "días"} de prueba.</p>}
          <Field id="business-notes" label="Notas (solo las ves tú)"><Textarea id="business-notes" value={notes} maxLength={1000} onChange={(event) => setNotes(event.target.value)} /></Field>
        </>}
      </section>
      {current && <section className="form-dialog-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="form-dialog-section-title">Pagos</h4>{!paying && <Button type="button" className="h-11" onClick={() => { setMessage(null); setPaying(true); }}><Plus className="h-4 w-4" />Registrar pago</Button>}</div>
        {paying && <PaymentForm focus={startPaying} business={business} today={data.today} onCancel={() => setPaying(false)} onSave={async (body) => {
          if (await run(() => request(`${API}/businesses/${business.id}/payments`, "POST", body), "Pago registrado")) { setPaying(false); setPaidUntil(coverage(current.paidUntil, data.today, current.period, body.periods)); }
        }} busy={busy} />}
        {payments.length === 0 ? !paying && <p className="text-sm text-text-2">Sin pagos registrados.</p> : <ul className="divide-y text-sm">{payments.map((item) => <li key={item.id} className="flex justify-between gap-3 py-2"><span className="text-text-2">{shortDate(item.paidOn)} · {PAYMENT_METHODS[item.method]}</span><strong className="tabular-nums">{formatMoneyCents(item.amountCents, item.currency)}</strong></li>)}</ul>}
      </section>}
      <AccountsSection businessId={business.id} onDeleted={async () => { onClose(); await reload(); }} />
    </Dialog>
  );
}

/** Sus cuentas y el borrado, plegados: se usan poco. */
function AccountsSection({ businessId, onDeleted }: { businessId: string; onDeleted: () => Promise<void> }) {
  const [found, setFound] = useState<{ business: ClientBusiness; viewerUserId: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  async function toggle() {
    setOpen(!open);
    if (open || found) return;
    const result = await request<ClientsResponse>("/api/settings/clients");
    const business = result.ok ? result.data.organizations.find((item) => item.id === businessId) : undefined;
    if (result.ok && business) setFound({ business, viewerUserId: result.data.viewerUserId });
    else setError(result.ok ? "No se encontró el negocio." : result.message);
  }
  return (
    <section className="form-dialog-section space-y-3">
      <button type="button" aria-expanded={open} className="flex min-h-11 w-full items-center justify-between gap-3 text-left" onClick={() => void toggle()}>
        <span className="form-dialog-section-title">Contraseñas y eliminar</span><ChevronDown className={`h-5 w-5 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {/* Enter aquí no debe guardar el plan. */}
      {open && <div className="space-y-5" onKeyDown={(event) => { if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault(); }}>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : found ? <BusinessAccounts business={found.business} viewerUserId={found.viewerUserId} onDeleted={() => void onDeleted()} /> : <Loading kind="form" rows={4} label="Cargando…" />}
      </div>}
    </section>
  );
}

function PaymentForm({ focus, business, today, busy, onSave, onCancel }: { focus: boolean; business: Business; today: string; busy: boolean; onSave: (body: { requestId: string; amountCents: number; method: string; paidOn: string; periods: number; notes: string }) => Promise<void>; onCancel: () => void }) {
  const subscription = business.subscription!;
  const [periods, setPeriods] = useState("1");
  const [amount, setAmount] = useState(String(subscription.priceCents / 100));
  const [method, setMethod] = useState("transferencia");
  const [paidOn, setPaidOn] = useState(today);
  const [notes, setNotes] = useState("");
  const [requestId] = useState(() => crypto.randomUUID());
  const count = Math.max(1, Math.min(36, Number(periods) || 1));
  const [one, many] = subscription.period === "anio" ? ["año", "años"] : ["mes", "meses"];
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (focus) box.current?.scrollIntoView({ block: "center" }); }, [focus]);
  return (
    <div ref={box} className="space-y-3 rounded-[12px] border bg-subtle p-3">
      <div className="grid grid-cols-2 gap-3">
        <Field id="pay-periods" label={`${many === "años" ? "Años" : "Meses"} que paga`}><NumberInput id="pay-periods" min={1} max={36} decimals={0} value={periods} onValueChange={(value) => { setPeriods(value); const next = Number(value); if (next >= 1) setAmount(String((subscription.priceCents * next) / 100)); }} /></Field>
        <Field id="pay-amount" label={`Monto (${subscription.currency})`}><NumberInput id="pay-amount" min={0} value={amount} onValueChange={setAmount} /></Field>
        <Field id="pay-method" label="Cómo pagó"><select id="pay-method" className={selectClass} value={method} onChange={(event) => setMethod(event.target.value)}>{Object.entries(PAYMENT_METHODS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
        <Field id="pay-date" label="Fecha"><Input id="pay-date" type="date" max={today} value={paidOn} onChange={(event) => setPaidOn(event.target.value)} /></Field>
      </div>
      <Field id="pay-notes" label="Nota o referencia"><Input id="pay-notes" value={notes} maxLength={300} onChange={(event) => setNotes(event.target.value)} /></Field>
      <p className="text-sm">Queda al corriente hasta el <strong>{shortDate(coverage(subscription.paidUntil, today, subscription.period, count))}</strong> ({count} {count === 1 ? one : many}). Aquí no se cobra nada: solo se anota.</p>
      <div className="flex flex-wrap gap-2.5">
        <Button type="button" className="h-11" disabled={busy || toCents(amount) < 1 || !paidOn} onClick={() => void onSave({ requestId, amountCents: toCents(amount), method, paidOn, periods: count, notes })}>{busy ? "Guardando…" : "Guardar pago"}</Button>
        <Button type="button" variant="outline" className="h-11" onClick={onCancel}>Cancelar</Button>
      </div>
    </div>
  );
}

/** El alta usa la misma ruta de siempre; el plan se le pone enseguida. */
function NewBusinessDialog({ plans, reload, onClose }: { plans: Plan[]; reload: () => Promise<void>; onClose: () => void }) {
  const [form, setForm] = useState({ businessName: "", name: "", email: "", password: "", planId: plans[0]?.id ?? "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(false);
  const set = (next: Partial<typeof form>) => setForm((current) => ({ ...current, ...next }));
  const generate = () => { const abc = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"; set({ password: [...crypto.getRandomValues(new Uint32Array(14))].map((value) => abc[value % abc.length]).join("") }); };
  async function save() {
    if (form.businessName.trim().length < 2 || !form.name.trim() || !form.email.trim()) { setError("Escribe el negocio, la persona y su correo."); return; }
    if (form.password.length < 8) { setError("La contraseña debe tener 8 caracteres o más."); return; }
    setBusy(true);
    const { planId, ...account } = form;
    const result = await request<{ organizationId: string }>("/api/settings/clients", "POST", account);
    if (!result.ok) { setBusy(false); setError(result.message); return; }
    const assigned = planId ? await request(`${API}/businesses/${result.data.organizationId}`, "PUT", { planId }) : { ok: true as const };
    await reload();
    setBusy(false);
    setCreated(true);
    setError(assigned.ok ? "" : `El negocio se creó, pero sin plan: ${assigned.message}`);
  }
  if (created) return (
    <Dialog title="Negocio creado" onClose={onClose} footer={<Button type="button" className="h-11" onClick={onClose}>Listo</Button>}>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="form-dialog-section space-y-1 text-sm"><p className="font-semibold">Entrega estos datos ahora; la contraseña no se vuelve a mostrar.</p><p>Correo: <code>{form.email}</code></p><p>Contraseña: <code>{form.password}</code></p></div>
    </Dialog>
  );
  return (
    <Dialog title="Agregar negocio" subtitle="Sus datos quedan aparte de los tuyos y de los de los demás." onClose={onClose} onSubmit={() => void save()} submitLabel="Crear negocio" busy={busy}>
      <section className="form-dialog-section space-y-4">
        <Field id="new-business" label="Nombre del negocio"><Input id="new-business" value={form.businessName} maxLength={120} onChange={(event) => set({ businessName: event.target.value })} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="new-name" label="Persona responsable"><Input id="new-name" value={form.name} maxLength={120} onChange={(event) => set({ name: event.target.value })} /></Field>
          <Field id="new-email" label="Correo para entrar"><Input id="new-email" type="email" value={form.email} onChange={(event) => set({ email: event.target.value })} /></Field>
        </div>
        <Field id="new-password" label="Contraseña temporal"><div className="flex gap-2"><Input id="new-password" autoComplete="new-password" value={form.password} onChange={(event) => set({ password: event.target.value })} /><Button type="button" variant="outline" className="h-11" onClick={generate}>Generar</Button></div></Field>
        <Field id="new-plan" label="Plan"><select id="new-plan" className={selectClass} value={form.planId} onChange={(event) => set({ planId: event.target.value })}><option value="">Sin plan por ahora</option>{plans.map((item) => <option key={item.id} value={item.id}>{item.name} · {price(item)}</option>)}</select></Field>
      </section>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </Dialog>
  );
}
