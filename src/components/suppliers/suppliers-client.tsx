"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Archive,
  ArchiveRestore,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from "lucide-react";
import type { SupplierDto } from "@/lib/types";
import { SUPPLIER_CATEGORIES } from "@/lib/types";
import { dialHref } from "@/lib/utils";
import { mailtoHref, webHref } from "@/lib/safe-url";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { LoadError } from "@/components/load-error";
import { PageHeader } from "@/components/page-header";

const CATEGORY_LABELS: Record<string, string> = Object.fromEntries(
  SUPPLIER_CATEGORIES.map((c) => [c.value, c.label])
);

function Stars({ rating, onChange }: { rating: number; onChange?: (r: number) => void }) {
  const [hover, setHover] = useState(0);
  return (
    <span className="inline-flex gap-0.5">
      {[1, 2, 3, 4, 5].map((i) => (
        <button
          key={i}
          type="button"
          className={`${i <= (hover || rating) ? "text-warning" : "text-border-strong"} ${onChange ? "cursor-pointer hover:text-warning-text" : "cursor-default"}`}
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
    <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-overlay p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        className="my-auto max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-border bg-card p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-pop sm:rounded-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg font-bold">{initial ? "Editar proveedor" : "Nuevo proveedor"}</h3>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Cerrar" className="h-8 w-8"><X className="h-5 w-5" /></Button>
        </div>
        <div className="space-y-3">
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
              <label className="mb-1 block text-xs font-medium text-muted-foreground">Contacto</label>
              <Input value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} placeholder="Persona de contacto" />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">Telefono</label>
              <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="Telefono" />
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
                className="ui-control"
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
        </div>
        {saveError && (
          <div role="alert" className="mt-3 rounded-md border border-danger-soft bg-danger-tint px-3 py-2 text-sm text-danger-text">
            {saveError}
          </div>
        )}
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={onClose} className="w-full sm:w-auto">Cancelar</Button>
          <Button onClick={save} disabled={saving || !form.name.trim()} className="w-full sm:w-auto">
            {saving ? "Guardando..." : initial ? "Guardar cambios" : "Crear proveedor"}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function SuppliersClient() {
  const [suppliers, setSuppliers] = useState<SupplierDto[]>([]);
  const [listFailed, setListFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<SupplierDto | null>(null);
  const [viewing, setViewing] = useState<SupplierDto | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const refetch = useCallback(async () => {
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (category) params.set("category", category);
    if (showArchived) params.set("archived", "1");
    const res = await fetch(`/api/suppliers?${params}`).catch(() => null);
    if (!res?.ok) {
      setListFailed(true);
      return;
    }
    const data = (await res.json()) as { suppliers: SupplierDto[] };
    setSuppliers(data.suppliers);
    setListFailed(false);
  }, [query, category, showArchived]);

  useEffect(() => {
    const t = setTimeout(() => void refetch(), 250);
    return () => clearTimeout(t);
  }, [refetch]);

  async function patch(id: string, body: Record<string, unknown>) {
    await fetch(`/api/suppliers/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    void refetch();
  }

  async function deleteSupplier(id: string, name: string) {
    if (!confirm(`Eliminar proveedor "${name}"?`)) return;
    await fetch(`/api/suppliers/${id}`, { method: "DELETE" }).catch(() => null);
    void refetch();
  }

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        module="Operación · Proveedores"
        title="Proveedores"
        actions={
          <>
            <Button size="sm" onClick={() => { setEditing(null); setDialogOpen(true); }}>
              <Plus className="mr-1.5 h-4 w-4" strokeWidth={1.8} />
              Nuevo proveedor
            </Button>
            <label className="flex items-center gap-2 text-xs text-text-2">
              <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} className="accent-primary" />
              Archivados
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="ui-control h-9 w-auto rounded-lg px-2 py-1.5 text-xs"
            >
              <option value="">Todas las categorias</option>
              {SUPPLIER_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>{c.label}</option>
              ))}
            </select>
            <div className="relative w-full sm:w-auto">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                ref={inputRef}
                placeholder="Buscar proveedor..."
                defaultValue=""
                onChange={(e) => setQuery(e.target.value)}
                className="w-full pl-8 sm:w-72"
              />
            </div>
          </>
        }
      />

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        {listFailed && suppliers.length === 0 ? (
          <LoadError
            message="No se pudo leer la lista de proveedores."
            detail="No es que no estén dados de alta: la lista no llegó. Reintenta."
            onRetry={() => void refetch()}
          />
        ) : suppliers.length === 0 ? (
          <div className="ui-empty h-full min-h-64">
            <p className="text-sm font-medium">Sin proveedores</p>
            <p className="max-w-sm text-xs text-muted-foreground">
              Agrega tus proveedores para tener su informacion centralizada.
            </p>
          </div>
        ) : (
          <ul className="space-y-2">
            {suppliers.map((s) => (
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
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-panel text-sm font-bold text-text-2">
                    {s.name.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-medium">{s.name}</span>
                      {s.category && (
                        <span className="inline-flex items-center rounded-full border border-border bg-panel px-2 py-0.5 text-[10px] font-medium text-text-2">
                          {CATEGORY_LABELS[s.category] ?? s.category}
                        </span>
                      )}
                      {s.archivedAt && (
                        <span className="inline-flex items-center rounded-full border border-warning-soft bg-warning-tint px-2 py-0.5 text-[10px] font-medium text-warning-text">
                          Archivado
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                      {s.contactName && <span>{s.contactName}</span>}
                      {s.phone && <span>{s.phone}</span>}
                      {s.email && <span className="truncate">{s.email}</span>}
                      {s.rfc && <span className="font-mono">RFC: {s.rfc}</span>}
                      {s.rating != null && s.rating > 0 && <span className="text-xs text-warning-text">{s.rating} ★</span>}
                    </div>
                  </div>
                </div>

                <div className="ml-auto flex shrink-0 items-center gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Editar"
                    onClick={() => { setEditing(s); setDialogOpen(true); }}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={s.archivedAt ? "Desarchivar" : "Archivar"}
                    onClick={() => void patch(s.id, { archived: !s.archivedAt })}
                  >
                    {s.archivedAt ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Eliminar"
                    className="text-danger-text hover:bg-danger-tint hover:text-danger-text"
                    onClick={() => void deleteSupplier(s.id, s.name)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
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
          onClose={() => setViewing(null)}
          onEdit={(supplier) => { setViewing(null); setEditing(supplier); setDialogOpen(true); }}
        />
      )}
    </div>
  );
}

function SupplierDetailDialog({
  supplier,
  onClose,
  onEdit,
}: {
  supplier: SupplierDto;
  onClose: () => void;
  onEdit: (supplier: SupplierDto) => void;
}) {
  const fields: { label: string; value: string | null }[] = [
    { label: "Nombre comercial", value: supplier.tradeName },
    { label: "Persona de contacto", value: supplier.contactName },
    { label: "Teléfono", value: supplier.phone },
    { label: "Correo", value: supplier.email },
    { label: "RFC", value: supplier.rfc },
    { label: "Categoría", value: supplier.category ? CATEGORY_LABELS[supplier.category] ?? supplier.category : null },
    { label: "Dirección", value: supplier.address },
    { label: "Condiciones de pago", value: supplier.paymentTerms },
    { label: "Sitio web", value: supplier.website },
    { label: "Calificación", value: supplier.rating ? `${supplier.rating} / 5` : null },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-overlay p-0 sm:items-center sm:p-4" onClick={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label={`Ficha de proveedor ${supplier.name}`}
        className="my-auto max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-t-2xl border border-border bg-card p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-pop sm:rounded-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="mb-5 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">{supplier.name}</h2>
            <p className="text-sm text-muted-foreground">Ficha del proveedor</p>
          </div>
          <Button variant="ghost" size="icon" aria-label="Cerrar ficha" onClick={onClose} className="h-8 w-8 shrink-0">×</Button>
        </header>

        {supplier.archivedAt && <p className="mb-3 rounded-lg border border-warning-soft bg-warning-tint px-3 py-2 text-sm text-warning-text">Proveedor archivado</p>}
        <dl className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
          {fields.map(({ label, value }) => (
            <div key={label} className="min-w-0">
              <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
              <dd className="break-words text-sm">
                {value
                  ? label === "Correo"
                    ? <a className="break-words text-primary-text underline hover:text-primary-hover" href={mailtoHref(value) ?? undefined}>{value}</a>
                    : label === "Teléfono"
                      ? <a className="text-primary-text underline hover:text-primary-hover" href={dialHref(value)}>{value}</a>
                      : label === "Sitio web"
                        ? <a className="break-words text-primary-text underline hover:text-primary-hover" href={webHref(value) ?? undefined} target="_blank" rel="noreferrer">{value}</a>
                        : value
                  : "Sin capturar"}
              </dd>
            </div>
          ))}
        </dl>
        {supplier.notes && (
          <div className="mt-4 rounded-lg border border-border bg-subtle p-3">
            <h3 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">Notas</h3>
            <p className="whitespace-pre-wrap text-sm">{supplier.notes}</p>
          </div>
        )}
        <footer className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={onClose} className="w-full sm:w-auto">Cerrar</Button>
          <Button onClick={() => onEdit(supplier)} className="w-full sm:w-auto">Editar proveedor</Button>
        </footer>
      </section>
    </div>
  );
}
