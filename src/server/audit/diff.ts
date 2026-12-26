import type { AuditChange } from "@/lib/audit/catalog";

/** Lo que cambia solo y no dice nada de lo que hizo la persona. */
const NOISE = /^(id|organizationId|createdAt|updatedAt|lastActivityAt|lastReadAt|unreadCount|searchText|raw|metadata)$/;
/** Nunca se copian al registro, ni recortados. */
const SECRET = /token|secret|password|cipher|iv$|tag$|apikey|credential|hash|signature/i;
const PERSONAL = /phone|email|^waId$|clabe|account_?number|curp|rfc/i;
const MAX = 200;

export function auditValue(field: string, value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "boolean") return value ? "Sí" : "No";
  if (/Cents$/.test(field) && Number.isFinite(Number(value))) return (Number(value) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const text = typeof value === "object" ? JSON.stringify(value) : String(value);
  // Basta con reconocer el dato; el registro no debe ser otra libreta de clientes.
  if (PERSONAL.test(field)) return text.length > 4 ? `••••${text.slice(-4)}` : "••••";
  return text.length > MAX ? `${text.slice(0, MAX)}…` : text;
}

type Row = Record<string, unknown>;
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export function diffRows(before: Row | null, after: Row | null): AuditChange[] {
  if (!before || !after) return [];
  return Object.keys(after)
    .filter((field) => !NOISE.test(field) && !SECRET.test(field) && !same(before[field], after[field]))
    .slice(0, 30)
    .map((field) => ({ field, from: auditValue(field, before[field]), to: auditValue(field, after[field]) }));
}
