"use client";

import Link from "next/link";
import { Package } from "lucide-react";
import { RecordSection } from "@/components/ui/record-sheet";
import { useCallback, useEffect, useState } from "react";
import { NumberInput } from "@/components/ui/number-input";
import { SUPPLY_UNITS, unitName, type SupplierOfferKind } from "@/lib/supplier-offer";
import { cn } from "@/lib/utils";
import { AddButton } from "@/components/ui/add-button";
import { InlineField, patchRecord } from "@/components/ui/inline-field";
import { Button } from "@/components/ui/button";
import { FormDialog } from "@/components/finance/form-dialog";
import { confirmAction } from "@/components/ui/confirm";

type Service = {
  id: string;
  kind: SupplierOfferKind;
  unit: string | null;
  title: string;
  description: string | null;
  costCents: number | null;
  profitPercentBps: number | null;
  profitCents: number | null;
  suggestedPriceCents: number;
  currency: string;
  active: boolean;
};

type ServiceForm = {
  kind: SupplierOfferKind;
  unit: string;
  title: string;
  description: string;
  cost: string;
  profitPercent: string;
};

const EMPTY_FORM: ServiceForm = { kind: "servicio", unit: "pz", title: "", description: "", cost: "", profitPercent: "" };
const inputClass = "w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

function pesosToCents(value: string): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed * 100) : null;
}

function money(cents: number, currency: string): string {
  return new Intl.NumberFormat("es-MX", { style: "currency", currency }).format(cents / 100);
}

export function SupplierServicesPanel({ supplierId, canManage }: { supplierId: string; canManage: boolean }) {
  const [services, setServices] = useState<Service[]>([]);
  const [form, setForm] = useState<ServiceForm>(EMPTY_FORM);
  const [formOpen, setFormOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const response = await fetch(`/api/suppliers/${encodeURIComponent(supplierId)}/services`).catch(() => null);
    if (!response?.ok) {
      setError("No se pudo cargar lo que vende el proveedor.");
      setLoading(false);
      return;
    }
    const body = await response.json() as { services: Service[] };
    setServices(body.services);
    setError(null);
    setLoading(false);
  }, [supplierId]);

  useEffect(() => { void load(); }, [load]);

  /** Guarda un solo dato; si no se puede, `InlineField` conserva lo escrito y lo dice. */
  async function saveField(service: Service, change: Record<string, unknown>) {
    await patchRecord(`/api/suppliers/${encodeURIComponent(supplierId)}/services/${encodeURIComponent(service.id)}`, change);
    await load();
  }

  function resetForm() {
    setFormOpen(false);
    setForm(EMPTY_FORM);
    setError(null);
  }

  async function save() {
    const costCents = pesosToCents(form.cost);
    const percent = Number(form.profitPercent);
    const supply = form.kind === "insumo";
    if (!form.title.trim()) return setError(supply ? "Escribe el nombre del insumo." : "Escribe el título del servicio.");
    if (costCents == null) return setError("Escribe un costo válido.");
    if (!supply && (!Number.isFinite(percent) || percent < 0 || percent > 1000)) return setError("El porcentaje debe estar entre 0 y 1000.");

    setSaving(true);
    setError(null);
    const response = await fetch(
      `/api/suppliers/${encodeURIComponent(supplierId)}/services`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: form.title.trim(),
          description: form.description.trim() || null,
          costCents,
          ...(supply ? { kind: "insumo", unit: form.unit } : { profitPercentBps: Math.round(percent * 100) }),
        }),
      }
    ).catch(() => null);
    setSaving(false);
    if (!response?.ok) {
      const body = await response?.json().catch(() => null);
      setError(body?.error?.message ?? "No se pudo guardar el servicio.");
      return;
    }
    resetForm();
    await load();
  }

  async function toggleActive(service: Service) {
    const response = await fetch(
      `/api/suppliers/${encodeURIComponent(supplierId)}/services/${encodeURIComponent(service.id)}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ active: !service.active }),
      }
    ).catch(() => null);
    if (!response?.ok) {
      setError("No se pudo cambiar el estado del servicio.");
      return;
    }
    await load();
  }

  async function remove(service: Service) {
    if (!(await confirmAction({ title: `¿Eliminar «${service.title}»?`, description: service.kind === "insumo" ? "Se quita de este proveedor. El insumo sigue en el módulo Insumos." : "Esta acción no se puede deshacer.", confirmLabel: "Eliminar", tone: "danger" }))) return;
    const response = await fetch(
      `/api/suppliers/${encodeURIComponent(supplierId)}/services/${encodeURIComponent(service.id)}`,
      { method: "DELETE" }
    ).catch(() => null);
    if (!response?.ok) {
      setError("No se pudo eliminar el servicio.");
      return;
    }
    await load();
  }

  return (
    <RecordSection
      icon={Package} title="Qué nos vende" aria-label="Qué nos vende" data-supplier-services
      aside={loading ? <span className="text-xs text-muted-foreground">Cargando…</span>
        : canManage && <AddButton variant="outline" className="min-h-11 md:min-h-8" onClick={() => { resetForm(); setFormOpen(true); }}>Servicio o insumo</AddButton>}
    >

      {!loading && services.length === 0 ? (
        <p className="rounded-[14px] border border-dashed bg-card p-4 text-sm text-muted-foreground">Aún no hay nada. Agrega un servicio que revendes o un insumo que le compras.</p>
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {services.map((service) => {
            const open = openId === service.id;
            return (
              <li key={service.id} data-supplier-offer={service.title}>
                <button type="button" aria-expanded={open} onClick={() => setOpenId(open ? null : service.id)}
                  className={cn("flex min-h-12 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", !service.active && "opacity-60")}>
                  <span className="min-w-0 break-words font-semibold">{service.title}{!service.active && <span className="sr-only"> (inactivo)</span>}</span>
                  <span className="shrink-0 text-right tabular-nums">
                    {service.kind === "insumo"
                      ? <>{service.costCents != null && <span className="block">{money(service.costCents, service.currency)}</span>}<span className="block text-xs text-text-2">por {unitName(service.unit)}</span></>
                      : <span className="block"><span className="sr-only">Costo de venta </span>{money(service.suggestedPriceCents, service.currency)}</span>}
                    {canManage && service.kind !== "insumo" && service.profitCents != null && <span className="block text-xs text-text-2">Ganamos <strong className="text-success-text">{money(service.profitCents, service.currency)}</strong></span>}
                  </span>
                </button>
                {open && (
                  <div className="border-t px-3 pb-3 pt-2">
                    <div className="mb-2 flex gap-1.5">
                      <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", service.kind === "insumo" ? "bg-warning-tint text-warning-text" : "bg-info-tint text-info-text")}>{service.kind === "insumo" ? "Insumo" : "Servicio"}</span>
                      {!service.active && <span className="rounded-full bg-subtle px-2 py-0.5 text-[11px] font-semibold text-text-2">Inactivo</span>}
                    </div>
                    <InlineField label="Nombre" value={service.title} required limit={255} valueClassName="font-bold" onSave={canManage ? (title) => saveField(service, { title }) : undefined} />
                    {(canManage || service.description) && (
                      <InlineField label="Descripción" kind="area" value={service.description ?? ""} display={service.description || "Agregar descripción"} limit={4000} valueClassName="text-text-2" onSave={canManage ? (description) => saveField(service, { description: description || null }) : undefined} />
                    )}
                    {service.kind === "insumo" ? (
                      <>
                        <div className="mt-2 grid grid-cols-2 gap-3 border-t pt-2">
                          {service.costCents != null && <CostField label="Costo" service={service} canManage={canManage} onSave={saveField} />}
                          <InlineField label="Se vende por" value={unitName(service.unit)} valueClassName="first-letter:uppercase" />
                        </div>
                        <Link href="/modulo-insumos" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4 md:min-h-8">Ver en Insumos</Link>
                      </>
                    ) : (
                      <dl className="mt-2 grid grid-cols-2 gap-2 border-t pt-3 text-center tabular-nums">
                        <Amount label="Costo de venta" value={money(service.suggestedPriceCents, service.currency)} />
                        {canManage && service.profitCents != null && <Amount label="Ganamos" value={money(service.profitCents, service.currency)} strong />}
                      </dl>
                    )}
                    {/* Lo que cobra el proveedor por un servicio no se muestra; se corrige aquí porque de él sale el costo de venta. */}
                    {canManage && service.kind !== "insumo" && service.costCents != null && (
                      <details className="mt-2 rounded-lg border" data-supplier-price>
                        <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-semibold">Cambiar precio</summary>
                        <div className="grid grid-cols-2 gap-3 border-t px-3 py-2">
                          <CostField label="Nos cuesta" service={service} canManage onSave={saveField} />
                          {service.profitPercentBps != null && (
                            <InlineField label="Ganancia (%)" value={String(service.profitPercentBps / 100)} display={`${(service.profitPercentBps / 100).toLocaleString("es-MX")}%`} required onSave={async (value) => {
                              const percent = Number(value.replace("%", "").replace(",", "."));
                              if (!Number.isFinite(percent) || percent < 0 || percent > 1000) throw new Error("Escribe un porcentaje entre 0 y 1000.");
                              await saveField(service, { profitPercentBps: Math.round(percent * 100) });
                            }} />
                          )}
                        </div>
                      </details>
                    )}
                    {canManage && (
                      <div className="mt-2 flex flex-wrap justify-end gap-1">
                        <Button size="sm" variant="ghost" onClick={() => void toggleActive(service)}>{service.active ? "Desactivar" : "Activar"}</Button>
                        <Button size="sm" variant="ghost" className="text-danger-text" onClick={() => void remove(service)}>Eliminar</Button>
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {canManage && formOpen && (
        <FormDialog
          title="Agregar servicio o insumo"
          submitLabel={form.kind === "insumo" ? "Guardar insumo" : "Guardar servicio"}
          busy={saving}
          error={error ?? ""}
          onSubmit={() => void save()}
          onClose={resetForm}
        >
          <div role="group" aria-label="Qué vende" data-choice-field className="grid grid-cols-2 gap-2">
            {([["servicio", "Servicio", "Lo revendemos"], ["insumo", "Insumo", "Se lo compramos"]] as const).map(([kind, label, hint]) => (
              <button key={kind} type="button" aria-pressed={form.kind === kind} onClick={() => setForm({ ...form, kind })}
                className={cn("min-h-12 rounded-lg border px-3 py-1.5 text-left text-sm font-semibold", form.kind === kind ? "border-foreground bg-foreground text-background" : "border-border-strong bg-card")}>
                {label}<span className="block text-xs font-normal opacity-80">{hint}</span>
              </button>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-sm font-semibold">{form.kind === "insumo" ? "Nombre del insumo" : "Nombre del servicio"}
              <input className={inputClass} value={form.title} maxLength={255} placeholder={form.kind === "insumo" ? "Ej. Cera de soya" : "Ej. Edición de video"} onChange={(event) => setForm({ ...form, title: event.target.value })} />
            </label>
            <label className="space-y-1 text-sm font-semibold">Descripción (opcional)
              <input className={inputClass} value={form.description} maxLength={4000} onChange={(event) => setForm({ ...form, description: event.target.value })} />
            </label>
            {form.kind === "insumo" && (
              <label className="space-y-1 text-sm font-semibold">Se vende por
                <select className={inputClass} value={form.unit} onChange={(event) => setForm({ ...form, unit: event.target.value })}>
                  {SUPPLY_UNITS.map((unit) => <option key={unit.value} value={unit.value}>{unit.label}</option>)}
                </select>
              </label>
            )}
            <label className="space-y-1 text-sm font-semibold">{form.kind === "insumo" ? `Costo por ${unitName(form.unit)} (MXN)` : "Costo (MXN)"}
              <NumberInput className={inputClass} min={0} value={form.cost} onValueChange={(cost) => setForm({ ...form, cost })} />
            </label>
            {form.kind === "servicio" && (
              <label className="space-y-1 text-sm font-semibold">Ganancia sobre costo (%)
                <input className={inputClass} inputMode="decimal" value={form.profitPercent} onChange={(event) => setForm({ ...form, profitPercent: event.target.value })} />
              </label>
            )}
          </div>
          <p className="text-sm text-text-2">{form.kind === "insumo" ? "También aparecerá en el módulo Insumos, con este costo. Los asesores no lo ven." : "La ganancia se calcula sobre el costo; el asesor solo verá el precio sugerido."}</p>
        </FormDialog>
      )}
      {error && !formOpen && <p className="mt-2 text-xs text-destructive" role="alert">{error}</p>}
    </RecordSection>
  );
}

function CostField({ label, service, canManage, onSave }: { label: string; service: Service; canManage: boolean; onSave: (service: Service, change: Record<string, unknown>) => Promise<void> }) {
  const cents = service.costCents ?? 0;
  return (
    <InlineField label={label} kind="money" value={(cents / 100).toFixed(2)} display={money(cents, service.currency)} required onSave={canManage ? async (value) => {
      const costCents = pesosToCents(value);
      if (costCents == null) throw new Error("Escribe un costo válido.");
      await onSave(service, { costCents });
    } : undefined} />
  );
}

function Amount({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`min-w-0 rounded-lg px-1 py-2 ${strong ? "bg-success-tint text-success-text" : "bg-subtle"}`}>
      <dt className="text-[11px] leading-tight">{label}</dt>
      <dd className="mt-0.5 break-words text-[13px] font-bold sm:text-sm">{value}</dd>
    </div>
  );
}
