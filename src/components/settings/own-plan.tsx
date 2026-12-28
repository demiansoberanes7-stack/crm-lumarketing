import { UsageBars, price, shortDate } from "@/components/settings/plan-parts";
import { DataFields } from "@/components/ui/data-fields";
import { Pill } from "@/components/phone-list";
import { formatMoneyCents } from "@/lib/money";
import { PAYMENT_METHODS, STATES } from "@/lib/saas";
import type { OwnPlan as OwnPlanData } from "@/server/saas/service";

/** Lo que un cliente ve de su plan. */
export function OwnPlan({ plan }: { plan: OwnPlanData }) {
  const state = STATES[plan.state];
  return (
    <div className="max-w-xl space-y-4" data-own-plan>
      <section className="space-y-2 rounded-[16px] border bg-card p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-semibold">Plan {plan.planName}</h2><Pill tone={state.tone}>{state.label}</Pill></div>
        {plan.description && <p className="text-sm text-text-2">{plan.description}</p>}
        <p className="font-semibold">{price(plan)}</p>
        {plan.endsOn && <p className="text-sm text-text-2">{plan.state === "prueba" || plan.state === "prueba_vencida" ? "Prueba hasta el" : "Pagado hasta el"} {shortDate(plan.endsOn)}</p>}
      </section>
      <section className="space-y-3 rounded-[16px] border bg-card p-4 shadow-xs"><h3 className="font-semibold">Lo que llevas usado</h3><UsageBars usage={plan.usage} limits={plan.limits} /></section>
      <section className="space-y-2 rounded-[16px] border bg-card p-4 shadow-xs">
        <h3 className="font-semibold">Pagos</h3>
        {plan.payments.length === 0 ? <p className="text-sm text-text-2">Sin pagos registrados.</p> : <ul className="divide-y text-sm">{plan.payments.map((item) => <li key={item.id} className="flex justify-between gap-3 py-2"><DataFields layout="lines" className="min-w-0" items={[
          { label: "Fecha", value: shortDate(item.paidOn) },
          { label: "Método", value: PAYMENT_METHODS[item.method] },
          { label: "Cubre hasta", value: shortDate(item.coversUntil) },
        ]} /><strong className="shrink-0 tabular-nums">{formatMoneyCents(item.amountCents, item.currency)}</strong></li>)}</ul>}
      </section>
      <p className="text-sm text-text-2">Para cambiar de plan o aclarar un pago, comunícate con quien te da el servicio.</p>
    </div>
  );
}
