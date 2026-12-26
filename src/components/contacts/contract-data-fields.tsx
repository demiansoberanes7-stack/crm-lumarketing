"use client";

import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { LimitedInput, LimitedTextarea } from "@/components/ui/limited-field";
import { CONTRACT_DATA_LIMITS, updateContractData, type ContractData, type ContractDataKey } from "@/lib/contract-client-data";
import { CURRENCIES } from "@/lib/money";

export type ContractField = { key: ContractDataKey; label: string; kind?: "fecha" | "monto" | "area"; placeholder?: string };

export const CONTRACT_FIELD_GROUPS: { title: string; fields: ContractField[] }[] = [
  {
    title: "Operación",
    fields: [
      { key: "EMPRESA", label: "Empresa titular del crédito" },
      { key: "INMUEBLE", label: "Inmueble en garantía", placeholder: "Domicilio o descripción del inmueble" },
      { key: "MONEDA", label: "Moneda" },
      { key: "MONTO", label: "Monto total", kind: "monto", placeholder: "1,500,000.00" },
      { key: "ENGANCHE", label: "Enganche", kind: "monto", placeholder: "150,000.00" },
      { key: "SALDO", label: "Saldo", kind: "monto", placeholder: "Se calcula solo" },
      { key: "FECHA_LIMITE", label: "Fecha límite de pago", kind: "fecha" },
      { key: "VIGENCIA", label: "Vigencia hasta", kind: "fecha" },
    ],
  },
  {
    title: "Firma",
    fields: [
      { key: "CIUDAD", label: "Ciudad de firma y jurisdicción", placeholder: "Tijuana" },
      { key: "ESTADO_JURISDICCION", label: "Estado de jurisdicción", placeholder: "Baja California" },
      { key: "FECHA_FIRMA", label: "Fecha de firma", kind: "fecha" },
      { key: "TESTIGO_UNO", label: "Testigo 1" },
      { key: "TESTIGO_DOS", label: "Testigo 2" },
      { key: "CLAUSULAS_ADICIONALES", label: "Cláusulas adicionales (opcional)", kind: "area" },
      { key: "ANEXOS", label: "Anexos (opcional)", kind: "area", placeholder: "Título en la primera línea y contenido debajo. Separa anexos con una línea en blanco." },
    ],
  },
];

/** Datos de la operación y la firma: lo que el contrato pide además de los datos personales. */
export function ContractDataFields({
  value,
  onChange,
  missing,
}: {
  value: ContractData;
  onChange: (next: ContractData) => void;
  /** Etiquetas de lo que el contrato todavía marcaría como pendiente. */
  missing: string[];
}) {
  const set = (key: ContractDataKey, next: string) => onChange(updateContractData(value, key, next));

  function control({ key, kind, placeholder }: ContractField) {
    const id = `edit-contract-${key.toLowerCase()}`;
    const current = value[key] ?? "";
    if (key === "MONEDA") {
      return (
        <select id={id} value={current} onChange={(event) => set(key, event.target.value)} className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm">
          <option value="">Sin capturar</option>
          {CURRENCIES.map((currency) => <option key={currency} value={currency}>{currency}</option>)}
        </select>
      );
    }
    if (kind === "fecha") return <Input id={id} type="date" value={current} onChange={(event) => set(key, event.target.value)} />;
    if (kind === "monto") return <NumberInput id={id} allowText min={0} maxLength={CONTRACT_DATA_LIMITS[key]} value={current} onValueChange={(next) => set(key, next)} placeholder={placeholder} />;
    if (kind === "area") return <LimitedTextarea id={id} rows={3} limit={CONTRACT_DATA_LIMITS[key]} value={current} onChange={(event) => set(key, event.target.value)} placeholder={placeholder} />;
    return <LimitedInput id={id} limit={CONTRACT_DATA_LIMITS[key]} value={current} onChange={(event) => set(key, event.target.value)} placeholder={placeholder} />;
  }

  return (
    <>
      <div className="space-y-1.5">
        <label className="text-sm font-medium" htmlFor="edit-contract-representante_comprador">Representante legal (opcional)</label>
        {control({ key: "REPRESENTANTE_COMPRADOR", label: "Representante legal" })}
      </div>
      {CONTRACT_FIELD_GROUPS.map((group) => (
        <section key={group.title} className="space-y-3 border-t pt-3">
          <h4 className="text-sm font-semibold">{group.title}</h4>
          <div className="grid gap-3 sm:grid-cols-2">
            {group.fields.map((field) => (
              <div key={field.key} className={`space-y-1.5 ${field.kind === "area" ? "sm:col-span-2" : ""}`}>
                <label className="text-sm font-medium" htmlFor={`edit-contract-${field.key.toLowerCase()}`}>{field.label}</label>
                {control(field)}
              </div>
            ))}
          </div>
        </section>
      ))}
      <p data-contract-missing className={`rounded-md border p-2 text-xs ${missing.length ? "border-warning-soft bg-warning-tint text-warning-text" : "border-success-soft bg-success-tint text-success-text"}`}>
        {missing.length ? `Para el contrato falta: ${missing.join(", ")}.` : "El contrato de este cliente se llenará completo."}
      </p>
    </>
  );
}
