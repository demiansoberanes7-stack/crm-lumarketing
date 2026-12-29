/**
 * Lectura de «quién debe qué y para cuándo» para Crédito y Deudas. Puro y sin
 * BD: lo usan las dos pestañas y las pruebas. Todo en centavos enteros y con
 * fechas `YYYY-MM-DD` del día del negocio.
 */
const DAY_MS = 86_400_000;
export const UPCOMING_DAYS = 30;

export type DueState = "vencido" | "proximo" | "despues" | "sin_fecha" | "liquidado";

export function daysUntil(iso: string, today: string): number {
  return Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY_MS);
}

function dueState(iso: string | null, today: string): DueState {
  if (!iso) return "sin_fecha";
  const days = daysUntil(iso, today);
  if (days < 0) return "vencido";
  return days <= UPCOMING_DAYS ? "proximo" : "despues";
}

/** «hoy», «en 5 días», «hace 3 días»: la distancia se entiende antes que la fecha. */
export function relativeDay(iso: string, today: string): string {
  const days = daysUntil(iso, today);
  if (days === 0) return "hoy";
  if (days === 1) return "mañana";
  if (days === -1) return "ayer";
  return days > 0 ? `en ${days} días` : `hace ${-days} días`;
}

export function shortDate(iso: string): string {
  return new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${iso}T00:00:00Z`));
}

/* ---------- Deudas: lo que debe el negocio ---------- */

export type DebtLike = {
  status: string;
  originalAmount: number;
  remainingAmount: number;
  paymentAmount: number;
  currency: string;
  nextPaymentDate: string | null;
  dueDate: string | null;
};

export type DebtDue = { state: DueState; date: string | null; amount: number };

/**
 * Lo siguiente que hay que pagar de una deuda. Cada deuda cae en UN solo estado:
 * antes una misma deuda se contaba como vencida y como próximo vencimiento.
 * Pasada la fecha límite final se debe el saldo completo, no solo un abono.
 */
export function debtDue(debt: DebtLike, today: string): DebtDue {
  if (debt.status === "pagada" || debt.status === "cancelada" || debt.remainingAmount <= 0) {
    return { state: "liquidado", date: null, amount: 0 };
  }
  const installment = Math.min(debt.paymentAmount, debt.remainingAmount);
  const finalPassed = debt.dueDate !== null && debt.dueDate < today;
  const nextPassed = debt.nextPaymentDate !== null && debt.nextPaymentDate < today;
  if (finalPassed) {
    const date = nextPassed && debt.nextPaymentDate! < debt.dueDate! ? debt.nextPaymentDate : debt.dueDate;
    return { state: "vencido", date, amount: debt.remainingAmount };
  }
  const date = debt.nextPaymentDate ?? debt.dueDate;
  const amount = debt.nextPaymentDate ? installment : debt.remainingAmount;
  return { state: dueState(date, today), date, amount };
}

export type MoneyByCurrency = Record<string, number>;
export type Bucket = { count: number; amount: MoneyByCurrency };
export type CarteraSummary = { pending: MoneyByCurrency; overdue: Bucket; upcoming: Bucket };

const emptySummary = (): CarteraSummary => ({
  pending: {},
  overdue: { count: 0, amount: {} },
  upcoming: { count: 0, amount: {} },
});

function add(target: MoneyByCurrency, currency: string, cents: number) {
  target[currency] = (target[currency] ?? 0) + cents;
}

export function summarizeDebts(debts: DebtLike[], today: string): CarteraSummary {
  const summary = emptySummary();
  for (const debt of debts) {
    const due = debtDue(debt, today);
    if (due.state === "liquidado") continue;
    add(summary.pending, debt.currency, debt.remainingAmount);
    const bucket = due.state === "vencido" ? summary.overdue : due.state === "proximo" ? summary.upcoming : null;
    if (!bucket) continue;
    bucket.count += 1;
    add(bucket.amount, debt.currency, due.amount);
  }
  return summary;
}

/* ---------- Crédito: lo que le deben al negocio ---------- */

export type ContractLike = {
  id: string;
  contactId: string | null;
  contactName?: string | null;
  tenantName: string;
  propertyName?: string | null;
  assignedUserName?: string | null;
  monthlyRent: number;
  currency: string;
  status?: string;
};

export type ChargeLike = {
  id: string;
  rentalContractId: string | null;
  contactName?: string | null;
  concept: string;
  totalAmount: number;
  paidAmount: number;
  currency?: string;
  dueDate: string | null;
  status: string;
};

export type CreditCharge = {
  id: string;
  concept: string;
  date: string | null;
  total: number;
  pending: number;
  state: DueState;
};

export type CreditItem = {
  id: string;
  kind: "credito" | "cobro";
  client: string;
  detail: string;
  responsible: string | null;
  currency: string;
  total: number;
  paid: number;
  pending: number;
  overdue: { count: number; amount: number };
  state: DueState;
  /** El cobro pendiente más antiguo: es el que toca cobrar. */
  next: CreditCharge | null;
  charges: CreditCharge[];
  cancelled?: boolean;
};

function readCharge(charge: ChargeLike, today: string): CreditCharge {
  const date = charge.dueDate?.slice(0, 10) ?? null;
  const pending = charge.status === "cancelado" ? 0 : Math.max(0, charge.totalAmount - charge.paidAmount);
  return {
    id: charge.id,
    concept: charge.concept,
    date,
    total: charge.totalAmount,
    pending,
    state: pending === 0 ? "liquidado" : dueState(date, today),
  };
}

function creditItem(
  base: Pick<CreditItem, "id" | "kind" | "client" | "detail" | "responsible" | "currency" | "cancelled">,
  rows: ChargeLike[],
  today: string
): CreditItem {
  // De un cobro cancelado solo cuenta lo que se alcanzó a cobrar: ya no se debe nada más.
  const active = rows.flatMap((row) => row.status !== "cancelado" ? [row] : row.paidAmount > 0 ? [{ ...row, status: "pagado", totalAmount: row.paidAmount }] : []);
  const charges = active
    .map((row) => readCharge(row, today))
    .sort((a, b) => (a.date ?? "9999").localeCompare(b.date ?? "9999"));
  const next = charges.find((charge) => charge.pending > 0) ?? null;
  const overdue = charges.filter((charge) => charge.state === "vencido");
  return {
    ...base,
    total: active.reduce((sum, row) => sum + row.totalAmount, 0),
    paid: active.reduce((sum, row) => sum + row.paidAmount, 0),
    pending: charges.reduce((sum, charge) => sum + charge.pending, 0),
    overdue: { count: overdue.length, amount: overdue.reduce((sum, charge) => sum + charge.pending, 0) },
    state: next?.state ?? "liquidado",
    next,
    charges,
  };
}

/** Un renglón por crédito mensual y uno por cada cobro que no pertenece a un crédito. */
export function buildCredits(contracts: ContractLike[], charges: ChargeLike[], today: string): CreditItem[] {
  const byContract = new Map<string, ChargeLike[]>();
  const loose: ChargeLike[] = [];
  const known = new Set(contracts.map((contract) => contract.id));
  for (const charge of charges) {
    if (charge.rentalContractId && known.has(charge.rentalContractId)) {
      byContract.set(charge.rentalContractId, [...(byContract.get(charge.rentalContractId) ?? []), charge]);
    } else if (charge.status !== "cancelado") loose.push(charge);
  }
  return sortByUrgency([
    ...contracts.map((contract) => creditItem({
      id: contract.id,
      kind: "credito",
      client: contract.contactName ?? contract.tenantName,
      detail: `${contract.propertyName ?? "Pagos mensuales"}${contract.status === "cancelado" ? " · Cancelado" : ""}`,
      cancelled: contract.status === "cancelado",
      responsible: contract.assignedUserName ?? null,
      currency: contract.currency,
    }, byContract.get(contract.id) ?? [], today)),
    ...loose.map((charge) => creditItem({
      id: charge.id,
      kind: "cobro",
      client: charge.contactName ?? "Sin cliente",
      detail: charge.concept,
      responsible: null,
      currency: charge.currency ?? "MXN",
    }, [charge], today)),
  ], (item) => ({ state: item.state, date: item.next?.date ?? null }));
}

export function summarizeCredits(items: CreditItem[]): CarteraSummary {
  const summary = emptySummary();
  for (const item of items) {
    if (item.pending === 0) continue;
    add(summary.pending, item.currency, item.pending);
    for (const charge of item.charges) {
      const bucket = charge.state === "vencido" ? summary.overdue : charge.state === "proximo" ? summary.upcoming : null;
      if (!bucket) continue;
      bucket.count += 1;
      add(bucket.amount, item.currency, charge.pending);
    }
  }
  return summary;
}

const ORDER: Record<DueState, number> = { vencido: 0, proximo: 1, despues: 2, sin_fecha: 3, liquidado: 4 };

/** Primero lo vencido, luego lo que vence antes; lo liquidado al final. */
export function sortByUrgency<T>(rows: T[], read: (row: T) => { state: DueState; date: string | null }): T[] {
  return [...rows].sort((a, b) => {
    const x = read(a);
    const y = read(b);
    return ORDER[x.state] - ORDER[y.state] || (x.date ?? "").localeCompare(y.date ?? "");
  });
}
