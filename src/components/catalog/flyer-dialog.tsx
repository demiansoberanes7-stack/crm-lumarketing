"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, Printer, RotateCcw, Save, Star, Trash2 } from "lucide-react";
import { FlyerPreview } from "@/components/catalog/flyer-preview";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { layoutFlyer } from "@/lib/flyer/layout";
import {
  FLYER_LIMITS, FLYER_MAX_FEATURES, FLYER_MAX_PHOTOS, FLYER_STYLE_KEYS, FLYER_TEMPLATE_NAME_MAX, FLYERS_PER_SHEET,
  productPhotos, resolveFlyer, templateFor,
  type FlyerEdits, type FlyerProduct, type FlyerSetup, type FlyerStyle, type FlyerTemplate, type FlyerValues, type SavedFlyer,
} from "@/lib/flyer/model";

type TextKey = keyof typeof FLYER_LIMITS;
type FieldSpec = { key: TextKey; label: string; placeholder?: string; inputMode?: "decimal" | "tel" | "email" | "url" };

const PROPERTY_FIELDS: FieldSpec[] = [
  { key: "status", label: "Estatus (cinta sobre la foto)", placeholder: "En venta, Oportunidad, Nueva" },
  { key: "title", label: "Título" },
  { key: "loc", label: "Ubicación" },
  { key: "price", label: "Precio", inputMode: "decimal" },
  { key: "cur", label: "Moneda", placeholder: "MXN" },
  { key: "fin", label: "Financiamiento", placeholder: "Acepta Infonavit y crédito bancario" },
];
const SPEC_FIELDS: FieldSpec[] = [
  { key: "ter", label: "Terreno", placeholder: "90 m²" },
  { key: "con", label: "Construcción", placeholder: "75 m²" },
  { key: "rec", label: "Recámaras" },
  { key: "ban", label: "Baños" },
  { key: "aut", label: "Autos" },
  { key: "niv", label: "Niveles" },
];
const CONTACT_FIELDS: FieldSpec[] = [
  { key: "adv", label: "Nombre a imprimir" },
  { key: "tel", label: "Teléfono / WhatsApp", inputMode: "tel" },
  { key: "email", label: "Correo", inputMode: "email" },
];
const SELECT_CLASS = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm";
const isStyleKey = (key: string) => (FLYER_STYLE_KEYS as string[]).includes(key);
/** Con «Replicar», el estilo y el contacto van a los cuatro; los datos, solo a los de la misma propiedad. */
const isSharedKey = (key: string) => isStyleKey(key) || ["adv", "tel", "email", "advisorUserId"].includes(key);

function without(edits: FlyerEdits, keys: readonly string[]): FlyerEdits {
  return Object.fromEntries(Object.entries(edits).filter(([key]) => !keys.includes(key))) as FlyerEdits;
}

async function request<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  }).catch(() => null);
  const data = await response?.json().catch(() => null) as (T & { error?: { message?: string } }) | null;
  if (!response?.ok || !data) throw new Error(data?.error?.message ?? "No se pudo conectar. Revisa tu conexión e inténtalo de nuevo.");
  return data;
}

export function FlyerDialog({ product, availableProducts, onClose }: {
  product: FlyerProduct | null;
  availableProducts: FlyerProduct[];
  onClose: () => void;
}) {
  return product ? <FlyerEditor product={product} availableProducts={availableProducts} onClose={onClose} /> : null;
}

function FlyerEditor({ product, availableProducts, onClose }: { product: FlyerProduct; availableProducts: FlyerProduct[]; onClose: () => void }) {
  const [setup, setSetup] = useState<FlyerSetup | null>(null);
  const [slots, setSlots] = useState<SavedFlyer[]>([]);
  const [selected, setSelected] = useState(0);
  const [sync, setSync] = useState(true);
  const [pane, setPane] = useState<"edit" | "preview">("edit");
  const [single, setSingle] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [closing, setClosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [templateName, setTemplateName] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const products = useMemo(
    () => new Map([product, ...availableProducts].map((candidate) => [candidate.id, candidate])),
    [product, availableProducts]
  );

  const load = useCallback(async () => {
    setError("");
    try {
      const data = await request<FlyerSetup>("/api/catalog/flyer");
      const saved = data.saved.find((flyer) => flyer.productId === product.id) ?? { productId: product.id, templateId: null, edits: {} };
      setSetup(data);
      setSlots(Array.from({ length: FLYERS_PER_SHEET }, () => saved));
    } catch (cause) {
      setError((cause as Error).message);
    }
  }, [product.id]);
  // La propiedad abierta no cambia mientras el editor está montado (`key` en el inventario).
  useEffect(() => { void load(); }, [load]);

  const flyers = useMemo(
    () => setup ? slots.map((slot) => resolveFlyer(products.get(slot.productId) ?? product, slot, setup)) : [],
    [setup, slots, products, product]
  );
  const docs = useMemo(() => flyers.map((flyer) => flyer.doc), [flyers]);
  const slot = slots[selected];
  const current = flyers[selected];
  const clipped = useMemo(() => current ? layoutFlyer(current.doc).clipped : [], [current]);
  const photoUrls = useMemo(
    () => new Map([...products.values()].flatMap((candidate) => productPhotos(candidate).map((photo) => [photo.id, photo.url] as const))),
    [products]
  );
  const photoUrl = useCallback((id: string) => photoUrls.get(id), [photoUrls]);

  function changeSlots(applies: (slot: SavedFlyer, index: number) => boolean, change: (slot: SavedFlyer) => SavedFlyer) {
    setSlots((previous) => previous.map((item, index) => index === selected || (sync && applies(item, index)) ? change(item) : item));
    setDirty(true); setNotice(""); setClosing(false);
  }

  function setEdit<K extends keyof FlyerEdits>(key: K, value: FlyerEdits[K]) {
    const productId = slot?.productId;
    // Escribir lo mismo que ya venía de la propiedad la vuelve a dejar en automático.
    const automatic = current?.automatic[key as keyof FlyerValues];
    changeSlots((item) => isSharedKey(key) || item.productId === productId, (item) => ({
      ...item,
      edits: value === undefined || value === automatic ? without(item.edits, [key]) : { ...item.edits, [key]: value },
    }));
  }

  function setAdvisor(userId: string) {
    changeSlots(() => true, (item) => ({ ...item, edits: { ...without(item.edits, ["adv", "tel", "email"]), advisorUserId: userId } }));
  }

  function setProduct(productId: string) {
    if (!setup || !slot) return;
    const known = slots.find((item) => item.productId === productId) ?? setup.saved.find((item) => item.productId === productId);
    const style = Object.fromEntries(Object.entries(slot.edits).filter(([key]) => isStyleKey(key))) as FlyerEdits;
    setSlots((previous) => previous.map((item, index) => index === selected ? known ?? { productId, templateId: slot.templateId, edits: style } : item));
    setDirty(true); setNotice("");
  }

  function applyTemplate(templateId: string | null) {
    changeSlots(() => true, (item) => ({ ...item, templateId, edits: without(item.edits, FLYER_STYLE_KEYS) }));
  }

  function togglePhoto(id: string) {
    if (!current) return;
    const { photoIds } = current.doc;
    if (photoIds.includes(id)) setEdit("photoIds", photoIds.filter((photo) => photo !== id));
    else if (photoIds.length < FLYER_MAX_PHOTOS) setEdit("photoIds", [...photoIds, id]);
  }

  async function run(action: () => Promise<string>) {
    setBusy(true); setError(""); setNotice("");
    try { setNotice(await action()); return true; }
    catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo completar la acción."); return false; }
    finally { setBusy(false); }
  }

  /** Un volante por propiedad: manda el que se está editando y luego el primero de la hoja. */
  async function save() {
    const byProduct = new Map<string, SavedFlyer>();
    for (const item of slot ? [slot, ...slots] : slots) if (!byProduct.has(item.productId)) byProduct.set(item.productId, item);
    const saved = [...byProduct.values()];
    await request("/api/catalog/flyer", "PUT", { flyers: saved });
    setSetup((previous) => previous && { ...previous, saved: [...previous.saved.filter((item) => !byProduct.has(item.productId)), ...saved] });
    setDirty(false);
    return saved.length > 1 ? "Volantes guardados en sus propiedades." : "Volante guardado en la propiedad.";
  }

  async function pdf(): Promise<string> {
    const response = await fetch("/api/catalog/flyer", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ flyers: docs }),
    }).catch(() => null);
    if (!response?.ok || !response.headers.get("content-type")?.includes("application/pdf")) {
      const data = await response?.json().catch(() => null) as { error?: { message?: string } } | null;
      throw new Error(data?.error?.message ?? "No se pudo generar el PDF. Revisa tu conexión e inténtalo de nuevo.");
    }
    const href = URL.createObjectURL(await response.blob());
    window.setTimeout(() => URL.revokeObjectURL(href), 300_000);
    return href;
  }

  function download() {
    return run(async () => {
      const link = document.createElement("a");
      link.href = await pdf(); link.download = "volantes.pdf"; link.click();
      return dirty ? `PDF descargado. ${await save()}` : "PDF descargado.";
    });
  }

  function print() {
    // La pestaña se abre antes de esperar al servidor; después, el navegador la bloquearía.
    const tab = window.open("", "_blank");
    if (!tab) return download();
    return run(async () => {
      try { tab.location.href = await pdf(); } catch (cause) { tab.close(); throw cause; }
      return "El PDF se abrió en otra pestaña. Imprímelo en tamaño Carta, al 100 %.";
    });
  }

  const template = setup ? templateFor(setup, slot?.templateId ?? null) : undefined;
  const styleEdited = Boolean(slot && FLYER_STYLE_KEYS.some((key) => slot.edits[key] !== undefined));
  const currentStyle = () => Object.fromEntries(FLYER_STYLE_KEYS.map((key) => [key, current!.doc.values[key]])) as FlyerStyle;

  function putTemplate(saved: FlyerTemplate) {
    setSetup((previous) => previous && {
      ...previous,
      templates: [
        ...previous.templates.filter((item) => item.id !== saved.id).map((item) => saved.isDefault ? { ...item, isDefault: false } : item),
        saved,
      ].sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name, "es")),
    });
  }

  function createTemplate() {
    const name = templateName?.trim();
    if (!name) return;
    void run(async () => {
      const { template: created } = await request<{ template: FlyerTemplate }>("/api/catalog/flyer/templates", "POST", { name, style: currentStyle() });
      putTemplate(created); applyTemplate(created.id); setTemplateName(null);
      return `Plantilla «${created.name}» guardada.`;
    });
  }

  function patchTemplate(change: { style?: FlyerStyle; isDefault?: boolean }, message: string) {
    if (!template) return;
    void run(async () => {
      const { template: updated } = await request<{ template: FlyerTemplate }>(`/api/catalog/flyer/templates/${template.id}`, "PATCH", change);
      putTemplate(updated);
      if (change.style) applyTemplate(updated.id);
      return message;
    });
  }

  function removeTemplate() {
    if (!template) return;
    void run(async () => {
      await request(`/api/catalog/flyer/templates/${template.id}`, "DELETE");
      setSetup((previous) => previous && { ...previous, templates: previous.templates.filter((item) => item.id !== template.id) });
      setSlots((previous) => previous.map((item) => item.templateId === template.id ? { ...item, templateId: null } : item));
      setDeleting(false);
      return "Plantilla eliminada.";
    });
  }

  function close() {
    if (dirty && !closing) setClosing(true);
    else onClose();
  }

  function field({ key, label, placeholder, inputMode }: FieldSpec, rows?: number, hint?: string) {
    if (!current || !slot) return null;
    const id = `flyer-${key}`;
    const value = current.doc.values[key];
    const max = FLYER_LIMITS[key];
    const edited = slot.edits[key] !== undefined;
    const props = { id, value, maxLength: max, placeholder, disabled: busy };
    return <div key={key} className={`min-w-0 space-y-1 ${rows ? "col-span-full" : ""}`}>
      <div className="flex min-h-5 items-center justify-between gap-2">
        <Label htmlFor={id} className="text-xs">{label}</Label>
        <span className="flex shrink-0 items-center gap-1 text-[11px] tabular-nums text-muted-foreground">
          {edited && <button type="button" title="Volver al valor automático" aria-label={`Volver al valor automático de ${label}`} onClick={() => setEdit(key, undefined)} disabled={busy} className="rounded p-0.5 hover:bg-accent"><RotateCcw className="h-3 w-3" /></button>}
          {value.length}/{max}
        </span>
      </div>
      {rows
        ? <Textarea {...props} rows={rows} onChange={(event) => setEdit(key, event.target.value)} />
        : <Input {...props} inputMode={inputMode} onChange={(event) => setEdit(key, event.target.value)} />}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>;
  }

  function color(key: "c1" | "c2", label: string) {
    return <div className="space-y-1"><Label htmlFor={`flyer-${key}`} className="text-xs">{label}</Label>
      <input id={`flyer-${key}`} type="color" value={current!.doc.values[key]} onChange={(event) => setEdit(key, event.target.value)} disabled={busy} className="h-9 w-full cursor-pointer rounded-md border border-input bg-background p-1" /></div>;
  }

  const photos = slot ? productPhotos(products.get(slot.productId) ?? product) : [];
  const heading = "form-dialog-section-title border-b pb-1 !text-sm";
  const fields = "grid grid-cols-2 gap-3";

  return <div className="fixed inset-0 z-[90] flex items-center justify-center bg-overlay p-2 sm:p-4">
    <div role="dialog" aria-modal="true" aria-labelledby="flyer-title" className="form-dialog-shell !h-[96dvh] !max-h-none !w-full !max-w-[1240px]">
      <div className="form-dialog-header !px-4 !py-3 sm:!px-6">
        <div className="min-w-0"><h2 id="flyer-title" className="form-dialog-title !text-lg">Editor de volantes</h2><p className="truncate text-xs text-muted-foreground">{product.name} · 4 volantes por hoja carta</p></div>
        <Button variant="ghost" onClick={close} disabled={busy}>Cerrar</Button>
      </div>

      {!setup || !current || !slot ? <div className="flex min-h-0 flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
        {error ? <div className="space-y-3 text-center"><p role="alert" className="text-danger-text">{error}</p><Button variant="outline" onClick={() => void load()}>Reintentar</Button></div> : "Cargando la propiedad…"}
      </div> : <>
        <div className="flex shrink-0 gap-1 border-b p-2 lg:hidden">
          {(["edit", "preview"] as const).map((value) => <Button key={value} size="sm" className="flex-1" variant={pane === value ? "default" : "ghost"} aria-pressed={pane === value} onClick={() => setPane(value)}>{value === "edit" ? "Editar" : "Vista previa"}</Button>)}
        </div>
        <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,460px)_minmax(0,1fr)]">
          <div className={`min-h-0 space-y-6 overflow-y-auto p-4 lg:border-r ${pane === "edit" ? "" : "hidden lg:block"}`}>
            <section className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold">Editando volante</span>
                {slots.map((_, index) => <Button key={index} size="sm" className="w-8 px-0" variant={index === selected ? "default" : "outline"} aria-label={`Volante ${index + 1}`} aria-pressed={index === selected} onClick={() => { setSelected(index); setDeleting(false); }}>{index + 1}</Button>)}
              </div>
              <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5" checked={sync} onChange={(event) => setSync(event.target.checked)} /><span>Replicar cambios en los 4<span className="block text-xs text-muted-foreground">Los datos y las fotos solo se replican en volantes de la misma propiedad.</span></span></label>
              <div className="space-y-1"><Label htmlFor="flyer-product" className="text-xs">Propiedad de este volante</Label>
                <select id="flyer-product" className={SELECT_CLASS} value={slot.productId} onChange={(event) => setProduct(event.target.value)} disabled={busy}>
                  {[...products.values()].map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
                </select></div>
            </section>

            <section className="space-y-3">
              <h3 className={heading}>Plantilla</h3>
              <div className="space-y-1"><Label htmlFor="flyer-template" className="text-xs">Plantilla aplicada{styleEdited ? " (con cambios)" : ""}</Label>
                <select id="flyer-template" className={SELECT_CLASS} value={template?.id ?? ""} onChange={(event) => { setDeleting(false); applyTemplate(event.target.value || null); }} disabled={busy}>
                  {!setup.templates.some((item) => item.isDefault) && <option value="">Estilo del negocio</option>}
                  {setup.templates.map((item) => <option key={item.id} value={item.id}>{item.name}{item.isDefault ? " · predeterminada" : ""}</option>)}
                </select></div>
              {templateName === null ? <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => setTemplateName("")} disabled={busy}>Guardar como nueva</Button>
                {template?.canEdit && styleEdited && <Button size="sm" variant="outline" onClick={() => patchTemplate({ style: currentStyle() }, `Plantilla «${template.name}» actualizada.`)} disabled={busy}>Actualizar plantilla</Button>}
                {template && !template.isDefault && setup.canSetDefault && <Button size="sm" variant="outline" onClick={() => patchTemplate({ isDefault: true }, `«${template.name}» es la plantilla predeterminada.`)} disabled={busy}><Star className="h-3.5 w-3.5" /> Predeterminada</Button>}
                {template?.canEdit && (deleting
                  ? <><Button size="sm" variant="destructive" onClick={removeTemplate} disabled={busy}>Sí, eliminar</Button><Button size="sm" variant="ghost" onClick={() => setDeleting(false)} disabled={busy}>No</Button></>
                  : <Button size="sm" variant="ghost" onClick={() => setDeleting(true)} disabled={busy}><Trash2 className="h-3.5 w-3.5" /> Eliminar</Button>)}
              </div> : <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); createTemplate(); }}>
                <div className="min-w-40 flex-1 space-y-1"><Label htmlFor="flyer-template-name" className="text-xs">Nombre de la plantilla</Label><Input id="flyer-template-name" autoFocus maxLength={FLYER_TEMPLATE_NAME_MAX} value={templateName} onChange={(event) => setTemplateName(event.target.value)} placeholder="Ej. Azul ARVEO" /></div>
                <Button type="submit" disabled={busy || !templateName.trim()}>Guardar</Button><Button type="button" variant="ghost" onClick={() => setTemplateName(null)} disabled={busy}>Cancelar</Button>
              </form>}
              <div className={fields}>
                {field({ key: "brand", label: "Marca" })}
                {field({ key: "tag", label: "Leyenda (pastilla)" })}
                {color("c1", "Color principal")}
                {color("c2", "Color de acento")}
                {field({ key: "pl", label: "Etiqueta de precio", placeholder: "Precio" })}
                {field({ key: "qrt", label: "Texto bajo el QR", placeholder: "Escríbenos" })}
                <div className="col-span-full space-y-1"><Label htmlFor="flyer-qrMode" className="text-xs">El QR abre</Label>
                  <select id="flyer-qrMode" className={SELECT_CLASS} value={current.doc.values.qrMode} onChange={(event) => setEdit("qrMode", event.target.value as FlyerStyle["qrMode"])} disabled={busy}>
                    <option value="whatsapp">WhatsApp del asesor</option><option value="portal">Página de propiedades del asesor</option><option value="link">Otro enlace</option>
                  </select>
                  {current.doc.values.qrMode === "portal" && !current.doc.portalUrl && <p className="text-xs text-muted-foreground">Este asesor no tiene su página activa; el QR abrirá su WhatsApp.</p>}</div>
                {current.doc.values.qrMode === "link" && <div className="col-span-full">{field({ key: "qrl", label: "Enlace del QR", placeholder: "https://…", inputMode: "url" })}</div>}
              </div>
              <p className="text-xs text-muted-foreground">La plantilla guarda esta sección: marca, leyenda, colores, etiqueta de precio y QR.</p>
            </section>

            <section className="space-y-3">
              <div className="flex items-end justify-between gap-2"><h3 className={`${heading} flex-1`}>Fotos</h3>
                {slot.edits.photoIds && <Button size="sm" variant="ghost" onClick={() => setEdit("photoIds", undefined)} disabled={busy}><RotateCcw className="h-3 w-3" /> Automáticas</Button>}</div>
              {photos.length ? <>
                <p className="text-xs text-muted-foreground">Se toman de la propiedad. Toca para quitar o agregar (máximo {FLYER_MAX_PHOTOS}); la 1 es la grande.</p>
                <div className="grid grid-cols-4 gap-2">{photos.map((photo, index) => {
                  const order = current.doc.photoIds.indexOf(photo.id) + 1;
                  return <button key={photo.id} type="button" aria-pressed={order > 0} aria-label={`${order ? "Quitar" : "Agregar"} foto ${index + 1}`} onClick={() => togglePhoto(photo.id)} disabled={busy || (!order && current.doc.photoIds.length >= FLYER_MAX_PHOTOS)} className={`relative aspect-[4/3] overflow-hidden rounded-md border-2 ${order ? "border-primary" : "border-border opacity-60"}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- misma foto de MEDIA_DIR que usa la galería del inventario. */}
                    <img src={photo.url} alt="" loading="lazy" className="h-full w-full object-cover" />
                    {order > 0 && <span className="absolute left-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">{order}</span>}
                  </button>;
                })}</div>
              </> : <p className="rounded-md border border-dashed p-3 text-xs text-muted-foreground">Esta propiedad no tiene fotos en el inventario. Agrégalas en su ficha y aparecerán aquí.</p>}
            </section>

            <section className="space-y-3">
              <h3 className={heading}>Asesor y contacto</h3>
              <div className="space-y-1"><Label htmlFor="flyer-advisor" className="text-xs">Asesor</Label>
                <select id="flyer-advisor" className={SELECT_CLASS} value={current.advisorUserId} onChange={(event) => setAdvisor(event.target.value)} disabled={busy}>
                  <option value="">Sin asesor (contacto del negocio)</option>
                  {setup.advisors.map((advisor) => <option key={advisor.userId} value={advisor.userId}>{advisor.name}</option>)}
                </select>
                {current.advisorUserId && !setup.advisors.find((advisor) => advisor.userId === current.advisorUserId)?.phone && <p className="text-xs text-muted-foreground">Este asesor no tiene teléfono en su perfil público{setup.businessPhone ? "; se usa el del negocio." : ". Escríbelo aquí."}</p>}
              </div>
              <div className={fields}>{CONTACT_FIELDS.map((spec) => field(spec))}</div>
            </section>

            <section className="space-y-3"><h3 className={heading}>Propiedad</h3><div className={fields}>{PROPERTY_FIELDS.map((spec) => field(spec))}</div></section>
            <section className="space-y-3"><h3 className={heading}>Datos técnicos</h3><div className="grid grid-cols-3 gap-3">{SPEC_FIELDS.map((spec) => field(spec))}</div></section>
            <section className="space-y-3"><h3 className={heading}>Texto</h3>
              {field({ key: "feat", label: "Características" }, 4, `Una por línea, máximo ${FLYER_MAX_FEATURES}.`)}
              {field({ key: "info", label: "Descripción" }, 4)}
            </section>
          </div>

          <div className={`min-h-0 flex-col gap-2 bg-subtle p-3 ${pane === "preview" ? "flex" : "hidden lg:flex"}`}>
            <div className="flex shrink-0 items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">{single ? `Volante ${selected + 1}` : "Toca un volante para editarlo."}</p>
              <Button size="sm" variant="outline" onClick={() => setSingle((value) => !value)}>{single ? "Ver hoja completa" : "Ver en grande"}</Button>
            </div>
            <div className="flex min-h-0 flex-1 items-start justify-center overflow-auto">
              <FlyerPreview docs={docs} selected={selected} only={single} onSelect={setSelected} photoUrl={photoUrl} className="h-auto max-h-full w-full border shadow-md" />
            </div>
            {clipped.length > 0 && <p role="status" className="shrink-0 text-xs text-danger-text">No cabe todo: se recorta {clipped.map((key) => ({ title: "el título", feat: "la lista de características", info: "la descripción" })[key]).join(" y ")}. Acorta el texto para que salga completo.</p>}
          </div>
        </div>
        {(error || notice) && <p role={error ? "alert" : "status"} className={`shrink-0 px-4 pt-2 text-sm ${error ? "text-danger-text" : "text-muted-foreground"}`}>{error || notice}</p>}
        <div className="form-dialog-footer flex-wrap !px-4">
          {closing ? <>
            <p className="mr-auto self-center text-sm">Tienes cambios sin guardar.</p>
            <Button variant="outline" onClick={onClose} disabled={busy}>Descartar</Button>
            <Button onClick={() => void run(save).then((ok) => { if (ok) onClose(); })} disabled={busy}>Guardar y cerrar</Button>
          </> : <>
            <Button variant="outline" onClick={() => void run(save)} disabled={busy || !dirty}><Save className="h-4 w-4" /> Guardar</Button>
            <Button variant="outline" onClick={() => void print()} disabled={busy}><Printer className="h-4 w-4" /> Imprimir</Button>
            <Button onClick={() => void download()} disabled={busy}><Download className="h-4 w-4" /> {busy ? "Un momento…" : "Descargar PDF"}</Button>
          </>}
        </div>
      </>}
    </div>
  </div>;
}
