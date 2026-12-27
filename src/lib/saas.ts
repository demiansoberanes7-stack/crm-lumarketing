import { z } from "zod";

/** Reglas del panel SaaS que comparten servidor y pantalla. Las fechas son días («2026-12-27»), no horas. */
export const SAAS_CURRENCIES = ["MXN", "USD"] as const;
export const PERIODS = { mes: "al mes", anio: "al año" } as const;
export type Period = keyof typeof PERIODS;
export const PAYMENT_METHODS = { transferencia: "Transferencia", efectivo: "Efectivo", tarjeta: "Tarjeta", deposito: "Depósito", otro: "Otro" } as const;

export const LIMITS = {
  usuarios: { label: "Usuarios", one: "usuario", many: "usuarios" },
  contactos: { label: "Contactos", one: "contacto", many: "contactos" },
  propiedades: { label: "Propiedades y productos", one: "propiedad o producto", many: "propiedades y productos" },
} as const;
export type LimitKind = keyof typeof LIMITS;
export type Usage = Record<LimitKind, number>;
/** Sin valor = sin límite. */
export type PlanLimits = Record<LimitKind, number | null>;

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida")
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value), "Fecha inválida");
const cents = z.number().int().min(0).max(100_000_000_00);
const limit = z.number().int().min(1, "Escribe 1 o más, o déjalo vacío").max(10_000_000).nullable();

export const planSchema = z.object({
  name: z.string().trim().min(1, "Escribe el nombre del plan").max(80),
  description: z.string().trim().max(300).nullable().default(null),
  priceCents: cents,
  currency: z.enum(SAAS_CURRENCIES),
  period: z.enum(["mes", "anio"]),
  trialDays: z.number().int().min(0).max(365),
  limits: z.object({ usuarios: limit, contactos: limit, propiedades: limit }).strict(),
  active: z.boolean().default(true),
}).strict();
export type PlanInput = z.infer<typeof planSchema>;
export type Plan = PlanInput & { id: string; businesses: number };

export const subscriptionSchema = z.object({
  planId: z.string().min(1).max(255),
  /** Sin valor = el del plan. */
  priceCents: cents.nullable().default(null),
  trialEndsOn: day.nullable().optional(),
  paidUntil: day.nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
}).strict();
export type SubscriptionInput = z.infer<typeof subscriptionSchema>;

export const paymentSchema = z.object({
  requestId: z.string().min(8).max(64),
  amountCents: cents.min(1, "Escribe el monto"),
  method: z.enum(Object.keys(PAYMENT_METHODS) as [keyof typeof PAYMENT_METHODS, ...(keyof typeof PAYMENT_METHODS)[]]),
  paidOn: day,
  /** Cuántos meses o años cubre. */
  periods: z.number().int().min(1).max(36),
  notes: z.string().trim().max(300).nullable().default(null),
}).strict();
export type PaymentInput = z.infer<typeof paymentSchema>;
export type Payment = Omit<PaymentInput, "requestId" | "periods"> & { id: string; organizationId: string | null; organizationName: string; planName: string; currency: string; coversUntil: string; voided: boolean; canVoid: boolean };

export type Subscription = {
  planId: string; planName: string; status: "prueba" | "activo" | "suspendido";
  priceCents: number; currency: string; period: Period;
  trialEndsOn: string | null; paidUntil: string | null;
};
export type Business = {
  id: string; name: string; createdAt: string; isPrincipal: boolean;
  usage: Usage; limits: PlanLimits | null; subscription: (Subscription & { notes: string | null }) | null;
  state: SaasState; endsOn: string | null;
};

export const STATES = {
  sin_plan: { label: "Sin plan", tone: "neutral" },
  prueba: { label: "En prueba", tone: "info" },
  prueba_vencida: { label: "Prueba terminada", tone: "warning" },
  activo: { label: "Al corriente", tone: "success" },
  por_vencer: { label: "Por vencer", tone: "warning" },
  vencido: { label: "Vencido", tone: "danger" },
  suspendido: { label: "Suspendido", tone: "danger" },
} as const;
export type SaasState = keyof typeof STATES;
/** Con cuántos días de anticipación se marca «Por vencer». */
export const DUE_SOON_DAYS = 5;

export function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/** Suma meses o años; el 31 de enero más un mes es el último de febrero, no marzo. */
export function addPeriods(date: string, period: Period, count: number): string {
  const [year = 0, month = 1, dayOfMonth = 1] = date.split("-").map(Number);
  const index = year * 12 + (month - 1) + count * (period === "anio" ? 12 : 1);
  const last = new Date(Date.UTC(Math.floor(index / 12), (index % 12) + 1, 0)).getUTCDate();
  return new Date(Date.UTC(Math.floor(index / 12), index % 12, Math.min(dayOfMonth, last))).toISOString().slice(0, 10);
}

/** Hasta cuándo cubre un pago: se suma a lo ya pagado, o a hoy si iba atrasado. */
export const coverage = (paidUntil: string | null, today: string, period: Period, count: number): string =>
  addPeriods(paidUntil && paidUntil > today ? paidUntil : today, period, count);

/** El último día cuenta completo. Nada se suspende solo: eso lo decide una persona. */
export function subscriptionState(subscription: Pick<Subscription, "status" | "trialEndsOn" | "paidUntil"> | null, today: string): { state: SaasState; endsOn: string | null } {
  if (!subscription) return { state: "sin_plan", endsOn: null };
  if (subscription.status === "suspendido") return { state: "suspendido", endsOn: subscription.paidUntil };
  if (subscription.status === "prueba") {
    const endsOn = subscription.trialEndsOn;
    return { state: endsOn !== null && endsOn < today ? "prueba_vencida" : "prueba", endsOn };
  }
  const endsOn = subscription.paidUntil;
  if (endsOn === null) return { state: "activo", endsOn };
  return { state: endsOn < today ? "vencido" : endsOn <= addDays(today, DUE_SOON_DAYS) ? "por_vencer" : "activo", endsOn };
}

/** Lo que se cobra cada mes, por moneda: sumar pesos con dólares mentiría. */
export function monthlyIncome(businesses: Pick<Business, "state" | "subscription">[]): { currency: string; cents: number }[] {
  const totals = new Map<string, number>();
  for (const { state, subscription } of businesses) {
    if (!subscription || (state !== "activo" && state !== "por_vencer") || subscription.priceCents === 0) continue;
    const monthly = subscription.period === "anio" ? subscription.priceCents / 12 : subscription.priceCents;
    totals.set(subscription.currency, (totals.get(subscription.currency) ?? 0) + monthly);
  }
  return [...totals].map(([currency, value]) => ({ currency, cents: Math.round(value) }));
}

export function limitMessage(planName: string, kind: LimitKind, max: number): string {
  return `Tu plan ${planName} permite ${max.toLocaleString("es-MX")} ${max === 1 ? LIMITS[kind].one : LIMITS[kind].many} y ya se alcanzó. Pide un plan mayor a quien te da el servicio.`;
}
