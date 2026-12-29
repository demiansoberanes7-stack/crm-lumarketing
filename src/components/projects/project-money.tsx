"use client";

import Link from "next/link";
import { Banknote, Boxes, ChevronDown, Clock3, CreditCard, HandCoins, Hammer, Layers, Megaphone, Plane, Tag, Timer, Trash2, Wrench, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { confirmAction } from "@/components/ui/confirm";
import { DataFields } from "@/components/ui/data-fields";
import { InlineField } from "@/components/ui/inline-field";
import { RecordGrid } from "@/components/ui/record-sheet";
import { expensesByConcept, hoursLabel, type ControlAction } from "@/lib/project-control";
import { cn } from "@/lib/utils";

export type Finance = {
  agreedCents: number; collectedCents: number; expenseCents: number; laborCents: number; costCents: number; incomeCents: number; estimatedMinutes: number; estimatedLaborCents: number; estimatedCostCents: number; profitCents: number | null; marginPercent: number | null;
  budgetCents: number | null; availableCents: number | null; availableAtEndCents: number | null; hourlyCostCents: number | null; budgetMinutes: number | null; minutes: number; foreignQuotes: number; balanceCents: number;
  incomes: { id: string; description: string; method: string; amountCents: number; at: string; own: boolean }[];
  openCharges: { id: string; concept: string; pendingCents: number }[];
  expenses: { id: string; description: string; kind: string; amountCents: number; at: string }[];
};

const pesos = (cents: number) => `${cents < 0 ? "-" : ""}$${(Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const toCents = (text: string) => (text.trim() === "" ? null : Math.round(Number(text) * 100));
const day = (value: string) => new Date(value).toLocaleDateString("es-MX", { day: "numeric", month: "short" });
const SUMMARY = "flex min-h-12 cursor-pointer items-center gap-3 py-2 [&::-webkit-details-marker]:hidden";

const CONCEPT_ICONS: Record<string, LucideIcon> = {
  Insumos: Boxes, Viáticos: Plane, Membresías: CreditCard, Materiales: Hammer, "Mano de obra": HandCoins, Servicios: Wrench, Publicidad: Megaphone,
};
export const conceptIcon = (concept: string): LucideIcon => CONCEPT_ICONS[concept] ?? Tag;

/** Dinero del proyecto: cuánto queda, en qué se ha gastado y cómo va contra lo planeado. */
export function MoneyCard({ finance, busy, run, action }: {
  finance: Finance;
  busy: boolean;
  run: (action: ControlAction) => Promise<boolean>;
  /** El botón para agregar un ingreso o un egreso. */
  action: React.ReactNode;
}) {
  const setBudget = async (change: Partial<{ amountCents: number | null; minutes: number | null; hourlyCostCents: number | null }>) => {
    if (!(await run({ action: "budget.set", amountCents: finance.budgetCents, minutes: finance.budgetMinutes, hourlyCostCents: finance.hourlyCostCents, ...change }))) throw new Error("No se guardó. Revisa la cantidad.");
  };
  async function remove(kind: "income.remove" | "expense.remove", item: { id: string; description: string }) {
    if (await confirmAction({ title: `¿Eliminar «${item.description}»?`, description: "También se quita del balance general.", confirmLabel: "Eliminar", tone: "danger" })) await run({ action: kind, id: item.id });
  }
  const planned = finance.estimatedMinutes > finance.minutes;
  const profitRows = [
    { label: finance.agreedCents >= finance.collectedCents ? "Acordado con el cliente" : "Cobrado", detail: finance.agreedCents > finance.collectedCents ? `Ya cobraste ${pesos(finance.collectedCents)}, faltan ${pesos(finance.agreedCents - finance.collectedCents)}` : "", cents: finance.incomeCents, total: false },
    { label: "Egresos registrados", detail: "", cents: -finance.expenseCents, total: false },
    { label: "Mano de obra", detail: finance.hourlyCostCents === null ? "Falta el costo por hora" : `${hoursLabel(finance.estimatedMinutes)}${planned ? " planeadas" : ""} × ${pesos(finance.hourlyCostCents)}${planned ? ` · llevas ${hoursLabel(finance.minutes)}` : ""}`, cents: -finance.estimatedLaborCents, total: false },
    ...(finance.profitCents === null ? [] : [{ label: "Ganancia estimada", detail: "", cents: finance.profitCents, total: true }]),
  ];
  const concepts = expensesByConcept(finance.expenses);
  const paidLabor = concepts.some(({ concept }) => concept === "Mano de obra");
  const { budgetCents, availableCents } = finance;
  const used = budgetCents ? Math.min(100, Math.round((finance.costCents / budgetCents) * 100)) : 0;

  return (
    <Card data-project-money>
      <CardHeader>
        <CardTitle className="text-base">Dinero del proyecto</CardTitle>
        <p className="mt-1 text-xs text-text-2">Solo lo ve administración</p>
      </CardHeader>
      <CardContent className="space-y-5 text-sm">
        <section aria-label="Saldo" className="space-y-3">
          <div>
            <p className="text-text-2">Saldo</p>
            <p className={cn("text-3xl font-bold tabular-nums", finance.balanceCents < 0 && "text-danger-text")} data-money-balance>{pesos(finance.balanceCents)}</p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="min-w-0 rounded-xl bg-success-tint p-3"><p className="text-xs text-success-text">Ingresos</p><p className="break-words text-base font-bold tabular-nums text-success-text">{pesos(finance.collectedCents)}</p></div>
            <div className="min-w-0 rounded-xl bg-danger-tint p-3"><p className="text-xs text-danger-text">Egresos</p><p className="break-words text-base font-bold tabular-nums text-danger-text">{pesos(finance.expenseCents)}</p></div>
          </div>
          {action}
          <p className="text-xs text-text-2">Todo suma también en el <Link href="/balance" className="font-semibold underline">balance general</Link>.</p>
        </section>

        <section aria-label="En qué se ha gastado" data-money-concepts>
          <h3 className="text-base font-bold">En qué se ha gastado</h3>
          {concepts.length === 0 && <p className="mt-1 text-text-2">Aún no hay egresos. Registra insumos, viáticos, membresías o lo que necesites.</p>}
          <div className="mt-1 divide-y">
            {concepts.map(({ concept, amountCents, items }) => (
              <Group key={concept} icon={conceptIcon(concept)} title={concept} amount={pesos(amountCents)} percent={Math.round((amountCents / finance.expenseCents) * 100)}>
                {items.map((item) => <Movement key={item.id} title={item.description} amount={pesos(item.amountCents)} fields={[{ label: "Día", value: day(item.at) }]} busy={busy} onRemove={() => void remove("expense.remove", item)} />)}
              </Group>
            ))}
          </div>
        </section>

        {finance.incomes.length > 0 && (
          <section aria-label="Ingresos">
            <h3 className="text-base font-bold">Lo que te han pagado</h3>
            <div className="mt-1 divide-y">
              <Group icon={Banknote} title={finance.incomes.length === 1 ? "1 ingreso" : `${finance.incomes.length} ingresos`} amount={pesos(finance.collectedCents)}>
                {finance.incomes.map((item) => <Movement key={item.id} title={item.description} amount={pesos(item.amountCents)} fields={[{ label: "Método", value: item.method }, { label: "Día", value: day(item.at) }]} busy={busy} onRemove={item.own ? () => void remove("income.remove", item) : undefined} />)}
              </Group>
            </div>
          </section>
        )}

        <section aria-label="Presupuesto" className="space-y-3">
          <h3 className="text-base font-bold">Presupuesto</h3>
          {budgetCents !== null && availableCents !== null && (
            <div>
              <div role="progressbar" aria-label="Presupuesto usado" aria-valuenow={used} aria-valuemin={0} aria-valuemax={100} className="h-2.5 overflow-hidden rounded-full bg-secondary"><div className={cn("h-full", availableCents < 0 ? "bg-danger" : "bg-success")} style={{ width: `${used}%` }} /></div>
              <p className={cn("mt-2 font-semibold", availableCents < 0 ? "text-danger-text" : "text-success-text")}>{availableCents < 0 ? `Se pasó por ${pesos(-availableCents)}` : `Quedan ${pesos(availableCents)}`}</p>
              <p className="text-xs text-text-2">Llevas {pesos(finance.costCents)}: {pesos(finance.expenseCents)} de egresos y {pesos(finance.laborCents)} de mano de obra{finance.minutes > 0 && ` (${hoursLabel(finance.minutes)} de trabajo)`}.</p>
              {finance.availableAtEndCents !== null && finance.estimatedLaborCents > finance.laborCents && (
                <p className={cn("text-xs", finance.availableAtEndCents < 0 ? "text-danger-text" : "text-text-2")}>Al completar las {hoursLabel(finance.estimatedMinutes)} planeadas {finance.availableAtEndCents < 0 ? `te pasarías por ${pesos(-finance.availableAtEndCents)}` : `te quedarían ${pesos(finance.availableAtEndCents)}`}.</p>
              )}
            </div>
          )}
          <RecordGrid>
            <InlineField label="Presupuesto de gasto" icon={Banknote} className="col-span-full" kind="money" value={budgetCents === null ? "" : (budgetCents / 100).toFixed(2)} display={budgetCents === null ? null : pesos(budgetCents)} placeholder="Sin definir" onSave={(value) => setBudget({ amountCents: toCents(value) })} />
            <InlineField label="Horas planeadas" icon={Clock3} value={finance.budgetMinutes === null ? "" : String(finance.budgetMinutes / 60)} display={finance.budgetMinutes === null ? null : hoursLabel(finance.budgetMinutes)} placeholder="Sin definir" onSave={async (value) => { const hours = value.trim() ? Number(value) : null; if (hours !== null && !(hours >= 0)) throw new Error("Escribe las horas con número."); await setBudget({ minutes: hours === null ? null : Math.round(hours * 60) }); }} />
            <InlineField label="Costo por hora" icon={Timer} kind="money" value={finance.hourlyCostCents === null ? "" : (finance.hourlyCostCents / 100).toFixed(2)} display={finance.hourlyCostCents === null ? null : pesos(finance.hourlyCostCents)} placeholder="Sin definir" onSave={(value) => setBudget({ hourlyCostCents: toCents(value) })} />
          </RecordGrid>
        </section>

        <details className="group border-t" data-money-profit>
          <summary className={SUMMARY}>
            <Layers className="h-5 w-5 shrink-0 text-text-2" aria-hidden /><span className="min-w-0 flex-1 font-semibold">Ganancia estimada</span>
            <span className={cn("shrink-0 font-bold tabular-nums", finance.profitCents === null ? "text-text-2" : finance.profitCents < 0 ? "text-danger-text" : "text-success-text")}>{finance.profitCents === null ? "Falta lo acordado" : pesos(finance.profitCents)}</span>
            <ChevronDown className="h-4 w-4 shrink-0 text-text-3 transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <dl className="divide-y rounded-md bg-subtle px-3">
            {profitRows.map(({ label, detail, cents, total }) => (
              <div key={label} className={cn("flex justify-between gap-3 py-2", total && "font-bold")}>
                <dt className="min-w-0">{label}{detail && <span className="block text-xs font-normal text-text-2">{detail}</span>}</dt>
                <dd className="shrink-0 tabular-nums">{pesos(cents)}</dd>
              </div>
            ))}
          </dl>
          {finance.profitCents === null
            ? <p className="mt-2 text-xs text-text-2">El proyecto te cuesta {pesos(finance.estimatedCostCents)}. Para saber cuánto ganas, vincula una cotización aceptada o registra un ingreso.</p>
            : <p className="mt-2 text-xs text-text-2">{finance.marginPercent !== null && `Te queda ${finance.marginPercent}% de lo que se cobra. `}Se cuenta lo mayor entre lo acordado y lo cobrado, nunca los dos.</p>}
          {paidLabor && finance.estimatedLaborCents > 0 && <p className="mt-1 text-xs text-warning-text">Hay egresos de «Mano de obra» y también horas con costo. Si son el mismo trabajo, se está contando dos veces.</p>}
          {finance.foreignQuotes > 0 && <p className="mt-1 text-xs text-warning-text">No se suman {finance.foreignQuotes} cotizaciones en otra moneda.</p>}
        </details>
      </CardContent>
    </Card>
  );
}

function Group({ icon: Icon, title, amount, percent, children }: { icon: LucideIcon; title: string; amount: string; percent?: number; children: React.ReactNode }) {
  return (
    <details className="group">
      <summary className={SUMMARY}>
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-accent"><Icon className="h-5 w-5" aria-hidden /></span>
        <span className="min-w-0 flex-1">
          <span className="flex justify-between gap-3 font-semibold"><span className="min-w-0 break-words">{title}</span><span className="shrink-0 tabular-nums">{amount}</span></span>
          {percent !== undefined && <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-secondary" aria-hidden><span className="block h-full rounded-full bg-info" style={{ width: `${Math.max(2, percent)}%` }} /></span>}
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-text-3 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <ul className="mb-2 divide-y rounded-md bg-subtle px-3">{children}</ul>
    </details>
  );
}

function Movement({ title, amount, fields, busy, onRemove }: { title: string; amount: string; fields: { label: string; value: string }[]; busy: boolean; onRemove?: () => void }) {
  return (
    <li className="flex items-center gap-2 py-2">
      <span className="min-w-0 flex-1">
        <span className="flex justify-between gap-3 font-semibold"><span className="min-w-0 break-words">{title}</span><span className="shrink-0 tabular-nums">{amount}</span></span>
        <DataFields layout="lines" className="mt-0.5" items={fields} />
      </span>
      {onRemove && <Button size="icon" variant="ghost" className="h-11 w-11 shrink-0 md:h-8 md:w-8" disabled={busy} aria-label={`Eliminar ${title}`} onClick={onRemove}><Trash2 className="h-4 w-4" /></Button>}
    </li>
  );
}
