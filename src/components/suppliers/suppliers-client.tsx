"use client";

import { EmptyState } from "@/components/ui/empty-state";
import {
  Truck,
  Archive,
  ArchiveRestore,
  Pencil,
  Plus,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { SupplierDto } from "@/lib/types";
import { SUPPLIER_CATEGORIES } from "@/lib/types";
import { dialHref } from "@/lib/utils";
import { mailtoHref, webHref } from "@/lib/safe-url";
import { Button } from "@/components/ui/button";
import { InlineField, patchRecord } from "@/components/ui/inline-field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { LoadError } from "@/components/load-error";
import { ModuleSearch } from "@/components/module-search";
import { PageHeader } from "@/components/page-header";
import { matchesAllTerms } from "@/lib/search";
import { SupplierServicesPanel } from "@/components/suppliers/supplier-services-panel";
import { confirmAction, showProblem } from "@/components/ui/confirm";

const CATEGORY_LABELS: Record<string, string> = Object.fromEntries(
  SUPPLIER_CATEGORIES.map((c) => [c.value, c.label])
);

function categoryColor(category: string | null): string {
  switch (category) {
    case "servicios": return "bg-info-tint text-info";
    case "materiales": return "bg-warning-tint text-warning-text";
    case "tecnologia": return "bg-brand-tint text-brand-text";
    case "logistica": return "bg-success-tint text-success-text";
    case "profesionales": return "bg-danger-tint text-danger-text";
    default: return "bg-subtle text-text-2";
  }
}

function Stars({ rating, onChange }: { rating: number; onChange?: (r: number) => void }) {
  const [hover, setHover] = useState(0);
  return (
    <span className="inline-flex gap-0.5">
      {[1, 2, 3, 4, 5].map((i) => (
        <button
          key={i}
          type="button"
          className={`${i <= (hover || rating) ? "text-amber-500" : "text-muted-foreground/30"} ${onChange ? "cursor-pointer hover:text-amber-400" : "cursor-default"}`}
          onClick={() => onChange?.(i === rating ? 0 : i)}
          onMouseEnter={() => onChange && setHover(i)}
          onMouseLeave={() => onChange && setHover(0)}
        >
          <Star className="h-4 w-4" fill={i <= (hover || rating) ? "currentColor" : "none"} strokeWidth={1.5} />
        </button>
      ))}
    </span>
  );
}

function SupplierDialog({
  open,
  initial,
  onClose,
  onSaved,
}: {
  open: boolean;
  initial?: SupplierDto | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    name: "",
    tradeName: "",
    contactName: "",
    phone: "",
    email: "",
    rfc: "",
    address: "",
    website: "",
    category: "",
    paymentTerms: "",
    rating: 0,
    notes: "",
  });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (initial) {
      setForm({
        name: initial.name ?? "",
        tradeName: initial.tradeName ?? "",
        contactName: initial.contactName ?? "",
        phone: initial.phone ?? "",
        email: initial.email ?? "",
        rfc: initial.rfc ?? "",
        address: initial.address ?? "",
        website: initial.website ?? "",
        category: initial.category ?? "",
        paymentTerms: initial.paymentTerms ?? "",
        rating: initial.rating ?? 0,
        notes: initial.notes ?? "",
      });
    } else {
      setForm({ name: "", tradeName: "", contactName: "", phone: "", email: "", rfc: "", address: "", website: "", category: "", paymentTerms: "", rating: 0, notes: "" });
    }
  }, [initial, open]);

  if (!open) return null;

  async function save() {
    if (!form.name.trim()) return;
    setSaving(true);
    setSaveError(null);
    const method = initial ? "PATCH" : "POST";
    const url = initial ? `/api/suppliers/${initial.id}` : "/api/suppliers";
    const res = await fetch(url, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...form,
        name: form.name.trim() || undefined,
        tradeName: form.tradeName || null,
        contactName: form.contactName || null,
        phone: form.phone || null,
        email: form.email || null,
        rfc: form.rfc || null,
        address: form.address || null,
        website: form.website || null,
        category: form.category || null,
        paymentTerms: form.paymentTerms || null,
        rating: form.rating || null,
        notes: form.notes || null,
      }),
    }).catch(() => null);
    setSaving(false);
    if (res?.ok) {
      onSaved();
      onClose();
    } else {
      const data = await res?.json().catch(() => null);
      setSaveError(data?.error?.message ?? "Error al guardar");
    }
  }

  return (
      <div className="sheet-overlay fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-black/40 p-4 sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={initial ? "Editar proveedor" : "Nuevo proveedor"}
        className="form-dialog-shell my-auto max-w-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="form-dialog-header">
          <div>
            <h3 className="form-dialog-title">{initial ? "Editar proveedor" : "Nuevo proveedor"}</h3>
            <p className="mt-1 text-sm text-muted-foreground">Datos de contacto, facturación y operación.</p>
          </div>
          <button type="button" aria-label="Cerrar" onClick={onClose} className="text-muted-foreground hover:text-foreground"><X className="h-5 w-5" /></button>
        </header>
        <div className="form-dialog-scroll">
        <section className="form-dialog-section space-y-4">
        <h4 className="form-dialog-section-title">Información del proveedor</h4>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">Nombre *</label>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Nombre de la empresa" />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">Nombre comercial</label>
              <Input value={form.tradeName} onChange={(e) => setForm({ ...form, tradeName: e.target.value })} placeholder="Alias" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">Servicio o producto</label>
              <Input value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} placeholder="Ej. instalación de cámaras, diseño gráfico" />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">Telefono</label>
              <Input type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="Telefono" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">Email</label>
              <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="correo@ejemplo.com" />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">RFC</label>
              <Input value={form.rfc} onChange={(e) => setForm({ ...form, rfc: e.target.value })} placeholder="RFC" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">Sitio web</label>
              <Input value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} placeholder="https://..." />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">Direccion</label>
            <Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Direccion completa" />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">Categoria</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              >
                <option value="">Sin categoria</option>
                {SUPPLIER_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>{c.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">Condiciones de pago</label>
              <Input value={form.paymentTerms} onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })} placeholder="Ej: Credito 30 dias" />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">Calificacion</label>
            <Stars rating={form.rating} onChange={(r) => setForm({ ...form, rating: r })} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">Notas</label>
            <Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Notas sobre el proveedor..." rows={3} />
          </div>
        </section>
        {saveError && (
          <div className="form-status--danger mx-5 mb-3 rounded-xl border px-4 py-3 text-sm">
            {saveError}
          </div>
        )}
        </div>
        <div className="form-dialog-footer">
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={save} disabled={saving || !form.name.trim()}>
            {saving ? "Guardando..." : initial ? "Guardar cambios" : "Crear proveedor"}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function SuppliersClient({ canManageSuppliers }: { canManageSuppliers: boolean }) {
  const [suppliers, setSuppliers] = useState<SupplierDto[]>([]);
  const [listFailed, setListFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<SupplierDto | null>(null);
  const [viewing, setViewing] = useState<SupplierDto | null>(null);

  const refetch = useCallback(async () => {
    const res = await fetch("/api/suppliers?archived=1").catch(() => null);
    if (!res?.ok) {
      setListFailed(true);
      return;
    }
    const data = (await res.json()) as { suppliers: SupplierDto[] };
    setSuppliers(data.suppliers);
    setListFailed(false);
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("q");
    if (q) setQuery(q);
  }, []);

  const visible = suppliers.filter((supplier) =>
    matchesAllTerms(query, {
      text: [
        supplier.name,
        supplier.tradeName,
        supplier.contactName,
        supplier.rfc,
        supplier.email,
        supplier.category,
        supplier.category ? CATEGORY_LABELS[supplier.category] ?? supplier.category : null,
        supplier.address,
        supplier.archivedAt ? "Archivado" : "Activo",
      ],
      phone: supplier.phone,
    })
  );

  async function patch(id: string, body: Record<string, unknown>) {
    const response = await fetch(`/api/suppliers/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    if (!response?.ok) await showProblem("No se pudo guardar el cambio", "El proveedor sigue como estaba. Revisa tu conexión e intenta de nuevo.");
    void refetch();
  }

  async function deleteSupplier(id: string, name: string) {
    if (!(await confirmAction({ title: `¿Eliminar al proveedor «${name}»?`, description: "Esta acción no se puede deshacer.", confirmLabel: "Eliminar proveedor", tone: "danger" }))) return;
    const response = await fetch(`/api/suppliers/${id}`, { method: "DELETE" }).catch(() => null);
    if (!response?.ok) await showProblem("No se pudo eliminar al proveedor", "Sigue en tu lista. Revisa tu conexión e intenta de nuevo.");
    void refetch();
  }

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        module="Trabajo · Proveedores"
        title="Proveedores"
        actions={canManageSuppliers ? (
          <Button size="sm" onClick={() => { setEditing(null); setDialogOpen(true); }}>
            <Plus className="mr-1.5 h-4 w-4" strokeWidth={1.8} />
            Nuevo proveedor
          </Button>
        ) : null}
      />

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <ModuleSearch
          className="mb-4"
          value={query}
          onChange={setQuery}
          placeholder="Buscar proveedor, RFC, teléfono, categoría o estado…"
          resultCount={visible.length}
        />
        {listFailed && suppliers.length === 0 ? (
          <LoadError
            message="No se pudo leer la lista de proveedores."
            detail="No es que no estén dados de alta: la lista no llegó. Reintenta."
            onRetry={() => void refetch()}
          />
        ) : visible.length === 0 ? (
          query.trim() ? (
            <EmptyState icon={Truck} title={`Ningún proveedor coincide con «${query.trim()}»`} action={<Button size="sm" variant="outline" onClick={() => setQuery("")}>Quitar búsqueda</Button>} />
          ) : (
            <EmptyState
              icon={Truck}
              title="Sin proveedores"
              description="Guarda aquí a quién le compras o contratas: datos de contacto, RFC, condiciones de pago y servicios."
              action={canManageSuppliers ? <Button size="sm" onClick={() => { setEditing(null); setDialogOpen(true); }}>Agregar el primero</Button> : null}
            />
          )
        ) : (
          <ul className="space-y-2">
            {visible.map((s) => (
              <li
                key={s.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-card px-3 py-3 sm:flex-nowrap sm:gap-x-4 sm:px-4"
              >
                <div
                  role="button"
                  tabIndex={0}
                  aria-label={`Abrir ficha de ${s.name}`}
                  onClick={() => setViewing(s)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setViewing(s);
                    }
                  }}
                  className="flex min-w-[60%] flex-1 cursor-pointer items-center gap-x-3 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-w-0"
                >
                  <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold ${categoryColor(s.category)}`}>
                    {s.name.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-medium">{s.name}</span>
                    {s.category && (
                      <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${categoryColor(s.category)}`}>
                        {CATEGORY_LABELS[s.category] ?? s.category}
                      </span>
                    )}
                    {s.archivedAt && (
                      <span className="inline-flex items-center rounded-full bg-warning-tint px-2 py-0.5 text-[10px] font-semibold text-warning-text">
                        Archivado
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                    {s.contactName && <span>{s.contactName}</span>}
                    {s.phone && <span>{s.phone}</span>}
                    {s.email && <span className="truncate">{s.email}</span>}
                    {s.rfc && <span className="font-mono">RFC: {s.rfc}</span>}
                    {s.rating != null && s.rating > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-warning-tint px-2 py-0.5 text-xs font-bold text-warning-text"><Star className="h-3 w-3 fill-current" />{s.rating} / 5</span>}
                  </div>
                  </div>
                </div>

                {canManageSuppliers && <div className="flex shrink-0 items-center gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Editar ${s.name}`}
                    title="Editar"
                    onClick={() => { setEditing(s); setDialogOpen(true); }}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`${s.archivedAt ? "Desarchivar" : "Archivar"} ${s.name}`}
                    title={s.archivedAt ? "Desarchivar" : "Archivar"}
                    onClick={() => void patch(s.id, { archived: !s.archivedAt })}
                  >
                    {s.archivedAt ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Eliminar ${s.name}`}
                    title="Eliminar"
                    className="text-destructive hover:text-destructive"
                    onClick={() => void deleteSupplier(s.id, s.name)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>}
              </li>
            ))}
          </ul>
        )}
      </div>

      <SupplierDialog
        open={dialogOpen}
        initial={editing}
        onClose={() => { setDialogOpen(false); setEditing(null); }}
        onSaved={refetch}
      />

      {viewing && (
        <SupplierDetailDialog
          supplier={viewing}
          canManageServices={canManageSuppliers}
          canManageSupplier={canManageSuppliers}
          onClose={() => setViewing(null)}
          onSaved={(supplier) => { setViewing(supplier); void refetch(); }}
        />
      )}
    </div>
  );
}

function SupplierDetailDialog({
  supplier,
  canManageServices,
  canManageSupplier,
  onClose,
  onSaved,
}: {
  supplier: SupplierDto;
  canManageServices: boolean;
  canManageSupplier: boolean;
  onClose: () => void;
  onSaved: (supplier: SupplierDto) => void;
}) {
  const url = `/api/suppliers/${supplier.id}`;
  /** Guarda un solo dato y relee al proveedor. */
  const save = async (patch: Record<string, unknown>) => {
    await patchRecord(url, patch);
    const response = await fetch(url, { cache: "no-store" }).catch(() => null);
    const data = response?.ok ? await response.json() as { supplier: SupplierDto } : null;
    onSaved(data?.supplier ?? supplier);
  };
  const text = (key: keyof SupplierDto) => canManageSupplier ? (value: string) => save({ [key]: value || null }) : undefined;
  const link = (href: string | null | undefined, label: string) =>
    href ? <a className="shrink-0 text-xs text-primary underline" href={href} target={href.startsWith("http") ? "_blank" : undefined} rel="noreferrer">{label}</a> : null;
  const categories = [{ value: "", label: "Sin capturar" }, ...SUPPLIER_CATEGORIES];

  return (
    <div className="sheet-overlay fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-overlay p-4 sm:items-center" onClick={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label={`Ficha de proveedor ${supplier.name}`}
          className="sheet my-auto max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-xl border bg-card p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="sheet-head mb-5 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">{supplier.name}</h2>
            <p className="text-sm text-muted-foreground">Ficha del proveedor</p>
          </div>
          <button type="button" aria-label="Cerrar ficha" onClick={onClose} className="rounded px-2 py-1 text-muted-foreground hover:bg-accent hover:text-foreground">×</button>
        </header>

        {supplier.archivedAt && <p className="mb-3 inline-flex rounded-full bg-warning-tint px-2.5 py-1 text-xs font-semibold text-warning-text">Proveedor archivado</p>}
        <SupplierServicesPanel supplierId={supplier.id} canManage={canManageServices} />
        <h3 className="mb-3 mt-6 border-t pt-4 text-sm font-bold">Datos del proveedor</h3>
        <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2" data-supplier-record>
          <InlineField label="Nombre" value={supplier.name} required limit={255} onSave={canManageSupplier ? (name) => save({ name }) : undefined} />
          <InlineField label="Nombre comercial" value={supplier.tradeName ?? ""} limit={255} onSave={text("tradeName")} />
          <InlineField label="Servicio o producto" value={supplier.contactName ?? ""} limit={255} onSave={text("contactName")} />
          <InlineField label="Teléfono" kind="tel" value={supplier.phone ?? ""} limit={30} tone="text-info" action={link(supplier.phone ? dialHref(supplier.phone) : null, "Llamar")} onSave={text("phone")} />
          <InlineField label="Correo" kind="email" value={supplier.email ?? ""} limit={254} tone="text-brand-text" action={link(supplier.email ? mailtoHref(supplier.email) : null, "Escribir")} onSave={text("email")} />
          <InlineField label="RFC" value={supplier.rfc ?? ""} limit={20} tone="text-warning-text" onSave={text("rfc")} />
          <InlineField
            label="Categoría" kind="select" value={supplier.category ?? ""} tone="text-brand-text"
            display={supplier.category ? CATEGORY_LABELS[supplier.category] ?? supplier.category : null}
            options={supplier.category && !CATEGORY_LABELS[supplier.category] ? [...categories, { value: supplier.category, label: supplier.category }] : categories}
            onSave={text("category")}
          />
          <InlineField label="Dirección" value={supplier.address ?? ""} limit={500} onSave={text("address")} />
          <InlineField label="Condiciones de pago" value={supplier.paymentTerms ?? ""} limit={100} tone="text-success-text" onSave={text("paymentTerms")} />
          <InlineField label="Sitio web" value={supplier.website ?? ""} limit={254} tone="text-info" action={link(supplier.website ? webHref(supplier.website) : null, "Abrir")} onSave={text("website")} />
          <InlineField
            label="Calificación" kind="select" value={supplier.rating ? String(supplier.rating) : ""} tone="text-warning-text"
            display={supplier.rating ? `${supplier.rating} / 5` : null}
            options={[{ value: "", label: "Sin capturar" }, ...[1, 2, 3, 4, 5].map((stars) => ({ value: String(stars), label: `${stars} / 5` }))]}
            onSave={canManageSupplier ? (value) => save({ rating: value ? Number(value) : null }) : undefined}
          />
          <InlineField label="Notas" kind="area" className="sm:col-span-2" value={supplier.notes ?? ""} limit={4000} onSave={text("notes")} />
        </div>
        <footer className="sheet-foot mt-5 flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Cerrar</Button>
        </footer>
      </section>
    </div>
  );
}
