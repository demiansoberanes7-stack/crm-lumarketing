"use client";

import { useCallback, useEffect, useState } from "react";
import { NumberInput } from "@/components/ui/number-input";
import { AddButton } from "@/components/ui/add-button";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm";

type Service = {
  id: string;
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
  title: string;
  description: string;
  cost: string;
  profitPercent: string;
};

const EMPTY_FORM: ServiceForm = { title: "", description: "", cost: "", profitPercent: "" };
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
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const response = await fetch(`/api/suppliers/${encodeURIComponent(supplierId)}/services`).catch(() => null);
    if (!response?.ok) {
      setError("No se pudieron cargar los servicios del proveedor.");
      setLoading(false);
      return;
    }
    const body = await response.json() as { services: Service[] };
    setServices(body.services);
    setError(null);
    setLoading(false);
  }, [supplierId]);

  useEffect(() => { void load(); }, [load]);

  function beginEdit(service: Service) {
    setEditingId(service.id);
    setFormOpen(true);
    setForm({
      title: service.title,
      description: service.description ?? "",
      cost: service.costCents == null ? "" : (service.costCents / 100).toFixed(2),
      profitPercent: service.profitPercentBps == null ? "" : (service.profitPercentBps / 100).toString(),
    });
    setError(null);
  }

  function resetForm() {
    setFormOpen(false);
    setEditingId(null);
    setForm(EMPTY_FORM);
    setError(null);
  }

  async function save() {
    const costCents = pesosToCents(form.cost);
    const percent = Number(form.profitPercent);
    if (!form.title.trim()) return setError("Escribe el título del servicio.");
    if (costCents == null) return setError("Escribe un costo válido.");
    if (!Number.isFinite(percent) || percent < 0 || percent > 1000) return setError("El porcentaje debe estar entre 0 y 1000.");

    setSaving(true);
    setError(null);
    const response = await fetch(
      editingId
        ? `/api/suppliers/${encodeURIComponent(supplierId)}/services/${encodeURIComponent(editingId)}`
        : `/api/suppliers/${encodeURIComponent(supplierId)}/services`,
      {
        method: editingId ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: form.title.trim(),
          description: form.description.trim() || null,
          costCents,
          profitPercentBps: Math.round(percent * 100),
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
    if (!(await confirmAction({ title: `¿Eliminar el servicio «${service.title}»?`, description: "Esta acción no se puede deshacer.", confirmLabel: "Eliminar servicio", tone: "danger" }))) return;
    const response = await fetch(
      `/api/suppliers/${encodeURIComponent(supplierId)}/services/${encodeURIComponent(service.id)}`,
      { method: "DELETE" }
    ).catch(() => null);
    if (!response?.ok) {
      setError("No se pudo eliminar el servicio.");
      return;
    }
    if (editingId === service.id) resetForm();
    await load();
  }

  return (
    <section aria-label="Servicios del proveedor" data-supplier-services>
      <header className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold">Servicios que nos ofrece</h3>
        {loading ? <span className="text-xs text-muted-foreground">Cargando…</span>
          : canManage && !formOpen && <AddButton variant="outline" className="min-h-11 md:min-h-8" onClick={() => { resetForm(); setFormOpen(true); }}>Agregar servicio</AddButton>}
      </header>

      {!loading && services.length === 0 ? (
        !formOpen && <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">Aún no hay servicios. Agrega el primero con su costo para saber cuánto ganas.</p>
      ) : (
        <ul className="space-y-2">
          {services.map((service) => (
            <li key={service.id} className={`rounded-xl border bg-card p-3 ${service.active ? "" : "opacity-60"}`}>
              <div className="flex flex-wrap items-center gap-2">
                <p className="min-w-0 break-words text-sm font-bold">{service.title}</p>
                {!service.active && <span className="rounded-full bg-subtle px-2 py-0.5 text-[11px] font-semibold text-text-2">Inactivo</span>}
              </div>
              {service.description && <p className="mt-0.5 whitespace-pre-wrap text-xs text-muted-foreground">{service.description}</p>}
              {canManage && service.costCents != null && service.profitCents != null && service.profitPercentBps != null ? (
                <dl className="mt-3 grid grid-cols-3 gap-2 text-center tabular-nums">
                  <Amount label="Nos cuesta" value={money(service.costCents, service.currency)} />
                  <Amount label={`Ganamos ${(service.profitPercentBps / 100).toLocaleString("es-MX")}%`} value={money(service.profitCents, service.currency)} strong />
                  <Amount label="Lo vendemos" value={money(service.suggestedPriceCents, service.currency)} />
                </dl>
              ) : (
                <p className="mt-2 text-sm">Precio sugerido <strong className="tabular-nums">{money(service.suggestedPriceCents, service.currency)}</strong></p>
              )}
              {canManage && (
                <div className="mt-2 flex flex-wrap justify-end gap-1">
                  <Button size="sm" variant="ghost" onClick={() => beginEdit(service)}>Cambiar</Button>
                  <Button size="sm" variant="ghost" onClick={() => void toggleActive(service)}>{service.active ? "Desactivar" : "Activar"}</Button>
                  <Button size="sm" variant="ghost" className="text-danger-text" onClick={() => void remove(service)}>Eliminar</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {canManage && formOpen && (
        <div className="mt-4 rounded-lg border border-info-soft bg-info-tint p-3">
          <h4 className="mb-2 text-xs font-semibold text-info">{editingId ? "Editar servicio" : "Agregar servicio"}</h4>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-medium text-brand-text">Título
              <input className={inputClass} value={form.title} maxLength={255} onChange={(event) => setForm({ ...form, title: event.target.value })} />
            </label>
            <label className="space-y-1 text-xs font-medium text-info">Descripción
              <input className={inputClass} value={form.description} maxLength={4000} onChange={(event) => setForm({ ...form, description: event.target.value })} />
            </label>
            <label className="space-y-1 text-xs font-medium text-success-text">Costo (MXN)
              <NumberInput className={inputClass} min={0} value={form.cost} onValueChange={(cost) => setForm({ ...form, cost })} />
            </label>
            <label className="space-y-1 text-xs font-medium text-warning-text">Ganancia sobre costo (%)
              <input className={inputClass} inputMode="decimal" value={form.profitPercent} onChange={(event) => setForm({ ...form, profitPercent: event.target.value })} />
            </label>
          </div>
          <p className="mt-2 text-xs text-text-2">La ganancia se calcula sobre el costo; el asesor solo verá el precio sugerido.</p>
          <div className="mt-3 flex justify-end gap-2">
            <Button size="sm" variant="outline" onClick={resetForm}>Cancelar</Button>
            <Button size="sm" disabled={saving} onClick={() => void save()}>{saving ? "Guardando…" : "Guardar servicio"}</Button>
          </div>
        </div>
      )}
      {error && <p className="mt-2 text-xs text-destructive" role="alert">{error}</p>}
    </section>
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
