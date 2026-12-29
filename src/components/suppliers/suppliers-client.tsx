"use client";

import { useRemembered } from "@/lib/remembered";
import { Loading } from "@/components/ui/loading";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Banknote,
  MessageSquareText,
  Truck,
  UserRound,
  Archive,
  ArchiveRestore,
  Star,
  Trash2,
  X,
  SlidersHorizontal,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { SupplierDto } from "@/lib/types";
import { categoryLabel, categoryTone, DEFAULT_SUPPLIER_CATEGORIES, type SupplierCategory } from "@/lib/supplier-categories";
import { cn, dialHref, formatPhone } from "@/lib/utils";
import { whatsappLink } from "@/lib/whatsapp-link";
import { InspectorPanel } from "@/components/inspector-panel";
import { RecordGrid, RecordHero, RecordIcon, RecordSection } from "@/components/ui/record-sheet";
import { mailtoHref, webHref } from "@/lib/safe-url";
import { AddButton } from "@/components/ui/add-button";
import { Button } from "@/components/ui/button";
import { InlineField, patchRecord } from "@/components/ui/inline-field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { LoadError } from "@/components/load-error";
import { ModuleSearch } from "@/components/module-search";
import { PhoneList, PhoneRow, Pill } from "@/components/phone-list";
import { ContactAvatar } from "@/components/avatar";
import { useIsPhone } from "@/components/use-is-phone";
import { PageHeader } from "@/components/page-header";
import { matchesAllTerms } from "@/lib/search";
import { SupplierServicesPanel } from "@/components/suppliers/supplier-services-panel";
import { confirmAction, showProblem } from "@/components/ui/confirm";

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

const EMPTY_SUPPLIER = {
  name: "", tradeName: "", contactName: "", phone: "", email: "", rfc: "", address: "", website: "", category: "", paymentTerms: "", rating: 0, notes: "",
};

/** Solo da de alta: lo ya guardado se corrige tocándolo en la ficha. */
function SupplierDialog({
  open,
  categories,
  onClose,
  onSaved,
}: {
  open: boolean;
  categories: SupplierCategory[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState(EMPTY_SUPPLIER);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (open) setForm(EMPTY_SUPPLIER);
  }, [open]);

  if (!open) return null;

  async function save() {
    if (!form.name.trim()) return;
    setSaving(true);
    setSaveError(null);
    const res = await fetch("/api/suppliers", {
      method: "POST",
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
        aria-label="Agregar proveedor"
        className="form-dialog-shell my-auto max-w-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="form-dialog-header">
          <div>
            <h3 className="form-dialog-title">Agregar proveedor</h3>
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
              <Input value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} placeholder="Ej. instalación de cámaras" />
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
              <label className="mb-1 block text-xs font-medium text-muted-foreground">Categoría</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              >
                <option value="">Sin categoría</option>
                {categories.filter((c) => !c.hidden).map((c) => (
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
            {saving ? "Guardando…" : "Guardar proveedor"}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function SuppliersClient({ canManageSuppliers }: { canManageSuppliers: boolean }) {
  const [suppliers, setSuppliers, known] = useRemembered<SupplierDto[]>("proveedores", []);
  const [categories, setCategories] = useState<SupplierCategory[]>(DEFAULT_SUPPLIER_CATEGORIES);
  const [listFailed, setListFailed] = useState(false);
  const phone = useIsPhone();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [showArchived, setShowArchived] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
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
  }, [setSuppliers]);

  useEffect(() => {
    void refetch();
    void fetch("/api/suppliers/categories").then((r) => (r.ok ? r.json() : null)).then((d: { categories?: SupplierCategory[] } | null) => { if (d?.categories) setCategories(d.categories); }).catch(() => {});
  }, [refetch]);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("q");
    if (q) setQuery(q);
  }, []);

  const filtered = category !== "" || !showArchived;
  const visible = suppliers.filter((supplier) =>
    (!category || supplier.category === category) && (showArchived || !supplier.archivedAt) && matchesAllTerms(query, {
      text: [
        supplier.name,
        supplier.tradeName,
        supplier.contactName,
        supplier.rfc,
        supplier.email,
        supplier.category,
        categoryLabel(categories, supplier.category),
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

  const categorySelect = (className: string) => (
    <select aria-label="Filtrar por categoría" value={category} onChange={(event) => setCategory(event.target.value)} className={className}>
      <option value="">Todas las categorías</option>
      {categories.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
    </select>
  );
  const archivedToggle = (
    <label className="flex min-h-9 items-center gap-2 text-sm max-md:min-h-11"><input type="checkbox" checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} />Mostrar archivados</label>
  );

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        module="Trabajo · Proveedores"
        title="Proveedores"
        actions={canManageSuppliers ? (
          <AddButton onClick={() => setDialogOpen(true)}>Agregar proveedor</AddButton>
        ) : null}
      >
        {phone && (
          <div className="mt-1 flex items-center justify-between gap-3">
            {archivedToggle}
            <span className="text-xs tabular-nums text-text-2">{visible.length} {visible.length === 1 ? "resultado" : "resultados"}</span>
          </div>
        )}
        <ModuleSearch
          className={phone ? "mt-1" : "mt-3"}
          value={query}
          onChange={setQuery}
          placeholder="Buscar proveedor, teléfono o RFC…"
          resultCount={phone ? undefined : visible.length}
          action={phone ? (
            // El selector va invisible sobre el icono: un toque abre la lista de categorías del teléfono.
            <label data-category-filter title="Filtrar por categoría" className={cn("relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border-strong text-text-2 focus-within:ring-2 focus-within:ring-ring", category && "bg-accent text-foreground")}>
              <SlidersHorizontal className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden />
              {category && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-brand ring-2 ring-background" aria-hidden />}
              {categorySelect("absolute inset-0 h-full w-full cursor-pointer opacity-0")}
            </label>
          ) : undefined}
        />
        {!phone && (
          <div className="mt-3 flex flex-wrap items-center gap-3 max-md:hidden">
            {categorySelect("h-9 rounded-lg border bg-background px-3 text-sm")}
            {archivedToggle}
          </div>
        )}
      </PageHeader>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        {listFailed && suppliers.length === 0 ? (
          <LoadError
            message="No se pudo leer la lista de proveedores."
            detail="No es que no estén dados de alta: la lista no llegó. Reintenta."
            onRetry={() => void refetch()}
          />
        ) : !known ? <Loading label="Cargando proveedores…" /> : visible.length === 0 ? (
          filtered ? (
            <EmptyState icon={Truck} title="Ningún proveedor con ese filtro" action={<Button size="sm" variant="outline" onClick={() => { setCategory(""); setShowArchived(true); }}>Quitar filtro</Button>} />
          ) : query.trim() ? (
            <EmptyState icon={Truck} title={`Ningún proveedor coincide con «${query.trim()}»`} action={<Button size="sm" variant="outline" onClick={() => setQuery("")}>Quitar búsqueda</Button>} />
          ) : (
            <EmptyState
              icon={Truck}
              title="Sin proveedores"
              description="Guarda aquí a quién le compras o contratas: datos de contacto, RFC, condiciones de pago y servicios."
              action={canManageSuppliers ? <AddButton onClick={() => setDialogOpen(true)}>Agregar proveedor</AddButton> : null}
            />
          )
        ) : phone ? (
          <PhoneList data-supplier-list="">
            {visible.map((s) => (
              <PhoneRow
                key={s.id}
                lead={<ContactAvatar name={s.name} seed={s.id} />}
                label={`Abrir ficha de ${s.name}`}
                title={s.name}
                sub={[s.category ? categoryLabel(categories, s.category) : null, s.phone ?? s.email].filter(Boolean).join(" · ") || "Sin datos de contacto"}
                pills={s.archivedAt ? <Pill tone="warning">Archivado</Pill> : undefined}
                value={s.rating ? <span aria-label={`${s.rating} de 5 estrellas`} className="inline-flex items-center gap-1"><Star className="h-4 w-4 fill-current" aria-hidden />{s.rating}</span> : undefined}
                onOpen={() => setViewing(s)}
              />
            ))}
          </PhoneList>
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
                  <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold ${categoryTone(s.category)}`}>
                    {s.name.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-medium">{s.name}</span>
                    {s.category && (
                      <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${categoryTone(s.category)}`}>
                        {categoryLabel(categories, s.category)}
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
        categories={categories}
        onClose={() => { setDialogOpen(false); }}
        onSaved={refetch}
      />

      {viewing && (
        <SupplierDetailDialog
          supplier={viewing}
          categories={categories}
          canManageServices={canManageSuppliers}
          canManageSupplier={canManageSuppliers}
          onClose={() => setViewing(null)}
          onSaved={(supplier) => { setViewing(supplier); void refetch(); }}
          onArchive={() => { setViewing(null); void patch(viewing.id, { archived: !viewing.archivedAt }); }}
          onDelete={() => { setViewing(null); void deleteSupplier(viewing.id, viewing.name); }}
        />
      )}
    </div>
  );
}

function SupplierDetailDialog({
  supplier,
  categories,
  canManageServices,
  canManageSupplier,
  onClose,
  onSaved,
  onArchive,
  onDelete,
}: {
  supplier: SupplierDto;
  categories: SupplierCategory[];
  canManageServices: boolean;
  canManageSupplier: boolean;
  onClose: () => void;
  onSaved: (supplier: SupplierDto) => void;
  onArchive: () => void;
  onDelete: () => void;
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
  // La que ya tiene aparece aunque se haya quitado de la lista.
  const choices = [
    { value: "", label: "Sin capturar" },
    ...categories.filter((item) => !item.hidden || item.value === supplier.category),
    ...(supplier.category && !categories.some((item) => item.value === supplier.category) ? [{ value: supplier.category, label: supplier.category }] : []),
  ];

  const chat = supplier.phone ? whatsappLink(supplier.phone) : null;

  return (
    <InspectorPanel open onClose={onClose} title={`Ficha de proveedor ${supplier.name}`} swipeToClose>
      <section className="flex min-h-0 flex-1 flex-col" aria-label={`Ficha de proveedor ${supplier.name}`}>
        <header className="form-dialog-header">
          <div className="flex min-w-0 items-center gap-3">
            <ContactAvatar name={supplier.name} seed={supplier.id} size="lg" />
            <div className="min-w-0">
              <h2 className="form-dialog-title truncate">{supplier.name}</h2>
              <p className="text-sm text-muted-foreground">Ficha del proveedor</p>
            </div>
          </div>
          <button type="button" aria-label="Cerrar ficha" onClick={onClose} className="flex h-11 w-11 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"><X className="h-5 w-5" aria-hidden /></button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <RecordHero
            className="mb-3"
            data-supplier-summary
            lead={<RecordIcon icon={Truck} className="h-12 w-12 rounded-[14px]" />}
            aside={supplier.rating ? <p aria-label={`${supplier.rating} de 5 estrellas`} className="inline-flex items-center gap-1 text-base font-bold"><Star className="h-4 w-4 fill-current" aria-hidden />{supplier.rating}</p> : null}
            footer={supplier.category || supplier.archivedAt ? <>
              {supplier.category && <Pill>{categoryLabel(categories, supplier.category)}</Pill>}
              {supplier.archivedAt && <Pill tone="warning">Archivado</Pill>}
            </> : null}
          >
            <p className="text-xs text-text-2">Servicio o producto</p>
            <p className="break-words text-lg font-bold leading-snug">{supplier.contactName || "Sin capturar"}</p>
          </RecordHero>

          <SupplierServicesPanel supplierId={supplier.id} canManage={canManageServices} />

          <div data-supplier-record>
            <RecordSection icon={UserRound} title="Datos básicos" className="mt-3">
              <RecordGrid>
                <InlineField label="Nombre" className="col-span-full" value={supplier.name} required limit={255} onSave={canManageSupplier ? (name) => save({ name }) : undefined} />
                <InlineField label="Nombre comercial" className="col-span-full" value={supplier.tradeName ?? ""} limit={255} onSave={text("tradeName")} />
                <InlineField label="Servicio o producto" className="col-span-full" value={supplier.contactName ?? ""} limit={255} onSave={text("contactName")} />
                <InlineField label="Teléfono" className="col-span-full" kind="tel" value={supplier.phone ?? ""} display={supplier.phone ? formatPhone(supplier.phone) : null} limit={30} tone="text-success-text" action={link(supplier.phone ? dialHref(supplier.phone) : null, "Llamar")} onSave={text("phone")} />
                <InlineField label="Correo" className="col-span-full" kind="email" value={supplier.email ?? ""} limit={254} action={link(supplier.email ? mailtoHref(supplier.email) : null, "Escribir")} onSave={text("email")} />
                <InlineField label="Dirección" className="col-span-full" value={supplier.address ?? ""} limit={500} onSave={text("address")} />
                <InlineField label="Sitio web" className="col-span-full" value={supplier.website ?? ""} limit={254} action={link(supplier.website ? webHref(supplier.website) : null, "Abrir")} onSave={text("website")} />
              </RecordGrid>
            </RecordSection>

            <RecordSection
              icon={Banknote} title="Clasificación" className="mt-3"
              aside={canManageSupplier ? <Link className="inline-flex min-h-11 shrink-0 items-center text-xs font-semibold underline underline-offset-4" href="/settings/suppliers">Editar categorías</Link> : undefined}
            >
              <RecordGrid>
                <InlineField label="Categoría" kind="select" value={supplier.category ?? ""} display={categoryLabel(categories, supplier.category)} options={choices} onSave={text("category")} />
                <InlineField
                  label="Calificación" kind="select" value={supplier.rating ? String(supplier.rating) : ""}
                  display={supplier.rating ? `${supplier.rating} / 5` : null}
                  options={[{ value: "", label: "Sin capturar" }, ...[1, 2, 3, 4, 5].map((stars) => ({ value: String(stars), label: `${stars} / 5` }))]}
                  onSave={canManageSupplier ? (value) => save({ rating: value ? Number(value) : null }) : undefined}
                />
                <InlineField label="RFC" className="col-span-full" value={supplier.rfc ?? ""} limit={20} onSave={text("rfc")} />
                <InlineField label="Condiciones de pago" className="col-span-full" value={supplier.paymentTerms ?? ""} limit={100} onSave={text("paymentTerms")} />
                <InlineField label="Notas" kind="area" className="col-span-full" value={supplier.notes ?? ""} limit={4000} onSave={text("notes")} />
              </RecordGrid>
            </RecordSection>
          </div>
        </div>

        {(canManageSupplier || chat) && <footer className="panel-actions flex shrink-0 flex-wrap gap-2 border-t px-5 py-4">
          {canManageSupplier && <>
            <Button variant="outline" onClick={onArchive}>{supplier.archivedAt ? <ArchiveRestore className="mr-2 h-4 w-4 max-md:hidden" /> : <Archive className="mr-2 h-4 w-4 max-md:hidden" />}{supplier.archivedAt ? "Desarchivar" : "Archivar"}</Button>
            <Button variant="outline" className="border-danger-soft text-danger-text" onClick={onDelete}><Trash2 className="mr-2 h-4 w-4 max-md:hidden" />Eliminar</Button>
          </>}
          {chat && <a href={chat} target="_blank" rel="noreferrer"><Button tabIndex={-1}><MessageSquareText className="mr-2 h-4 w-4 max-md:hidden" />WhatsApp</Button></a>}
        </footer>}
      </section>
    </InspectorPanel>
  );
}
