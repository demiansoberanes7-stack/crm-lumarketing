"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { CrmMember } from "@/components/member-picker";
import type { ProductImageDto } from "@/lib/catalog/dto";
import { toggleFlyerPhotoSelection } from "@/lib/catalog/flyer-sheet-layout";

type FlyerProduct = {
  id: string;
  name: string;
  caracteristicas: Record<string, string> | null;
  shortDescription: string | null;
  tipo: "producto" | "inmueble";
  available: boolean;
  assignedUserId: string | null;
  primaryImage: ProductImageDto | null;
  images: ProductImageDto[];
};
type FlyerDraft = { productId: string; productName: string; title: string; description: string; advisorUserId: string; advisorName: string | null; advisorEmail: string | null; advisorPhone: string; photoIds: string[] };

function draftFromProduct(product: FlyerProduct): FlyerDraft {
  return {
    productId: product.id,
    productName: product.name,
    title: product.name,
    description: product.shortDescription ?? "",
    advisorUserId: product.assignedUserId ?? "",
    advisorName: null,
    advisorEmail: null,
    advisorPhone: "",
    photoIds: (product.images ?? (product.primaryImage ? [product.primaryImage] : [])).slice(0, 2).map((image) => image.id),
  };
}

export function FlyerDialog({
  product,
  availableProducts,
  advisors,
  onClose,
}: {
  product: FlyerProduct | null;
  availableProducts: FlyerProduct[];
  advisors: CrmMember[];
  onClose: () => void;
}) {
  const [items, setItems] = useState<FlyerDraft[]>(() => product ? [draftFromProduct(product)] : []);
  const [addProductId, setAddProductId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [flyerTagline, setFlyerTagline] = useState("ASESORIAS TOTALMENTE GRATIS");
  const flyerTaglineEdited = useRef(false);

  useEffect(() => {
    if (!product) return;
    const controller = new AbortController();
    void fetch("/api/settings/ficha-design", { signal: controller.signal })
      .then((response) => response.ok ? response.json() as Promise<{ design?: { flyerTagline?: string } }> : null)
      .then((data) => { if (!flyerTaglineEdited.current && data?.design?.flyerTagline) setFlyerTagline(data.design.flyerTagline); })
      .catch(() => undefined);
    return () => controller.abort();
  }, [product]);

  if (!product) return null;
  const selectedIds = new Set(items.map((item) => item.productId));
  const addableProducts = availableProducts.filter((candidate) => candidate.available && !selectedIds.has(candidate.id));

  function updateItem(index: number, key: keyof Pick<FlyerDraft, "title" | "description" | "advisorName" | "advisorEmail" | "advisorPhone" | "advisorUserId">, value: string) {
    setItems((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, [key]: value } : item));
  }

  function togglePhoto(index: number, photoId: string) {
    setItems((current) => current.map((draft, itemIndex) => {
      if (itemIndex !== index) return draft;
      return { ...draft, photoIds: toggleFlyerPhotoSelection(draft.photoIds, photoId) };
    }));
  }

  function addProduct() {
    const candidate = addableProducts.find((item) => item.id === addProductId);
    if (!candidate || items.length >= 4) return;
    setItems((current) => [...current, draftFromProduct(candidate)]);
    setAddProductId("");
  }

  async function download() {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/catalog/flyer", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({
          flyerTagline,
          items: items.map(({ productId, title, description, advisorUserId, advisorName, advisorEmail, advisorPhone, photoIds }) => ({
            productId, title, description, advisorUserId: advisorUserId || null, advisorName: advisorName ?? "", advisorEmail: advisorEmail ?? "", advisorPhone,
            photoIds,
          })),
        }),
      });
      if (!response.ok || !response.headers.get("content-type")?.includes("application/pdf")) {
        const data = await response.json().catch(() => null) as { error?: { message?: string } } | null;
        setError(data?.error?.message ?? "No se pudo generar el volante.");
        return;
      }
      const href = URL.createObjectURL(await response.blob());
      const link = document.createElement("a"); link.href = href; link.download = "volantes-4-en-1.pdf"; link.click();
      window.setTimeout(() => URL.revokeObjectURL(href), 60_000);
      onClose();
    } catch {
      setError("No se pudo completar la descarga. Revisa tu conexión e inténtalo de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-overlay p-3 sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div role="dialog" aria-modal="true" aria-labelledby="flyer-title" className="form-dialog-shell w-full max-w-2xl">
      <div className="form-dialog-header"><div><h2 id="flyer-title" className="form-dialog-title">Preparar hoja de volantes</h2><p className="text-xs text-muted-foreground">Elige de 1 a 4 propiedades; se repetirán para llenar la hoja · {items.length}/4</p></div><Button variant="ghost" onClick={onClose} disabled={busy}>Cerrar</Button></div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        <div className="space-y-1"><Label htmlFor="flyer-tagline">Frase destacada del volante</Label><Input id="flyer-tagline" maxLength={120} value={flyerTagline} onChange={(event) => { flyerTaglineEdited.current = true; setFlyerTagline(event.target.value); }} placeholder="Ej. Asesoría personalizada" /><p className="text-xs text-muted-foreground">Solo se aplica a esta descarga; puedes guardar la frase predeterminada en Diseño de fichas.</p></div>
        <div className="space-y-3">
          {items.map((item, index) => {
            const flyerProduct = availableProducts.find((candidate) => candidate.id === item.productId) ?? (product.id === item.productId ? product : null);
            const photos = flyerProduct?.images ?? (flyerProduct?.primaryImage ? [flyerProduct.primaryImage] : []);
            return <section key={item.productId} className="space-y-3 rounded-xl border p-3">
            <div className="flex items-center justify-between gap-2"><div><p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Flyer {index + 1}</p><p className="text-sm font-semibold">{item.productName}</p></div>{items.length > 1 && <Button type="button" variant="ghost" size="sm" onClick={() => setItems((current) => current.filter((_, itemIndex) => itemIndex !== index))} disabled={busy}>Quitar</Button>}</div>
            <div className="space-y-2"><div className="flex items-center justify-between gap-2"><Label>Fotos del volante</Label><span className="text-xs text-muted-foreground">{item.photoIds.length}/2 seleccionadas</span></div><p className="text-xs text-muted-foreground">El orden en que las selecciones determina su posición en el volante.</p>{photos.length ? <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{photos.map((photo, photoIndex) => {
              const selected = item.photoIds.includes(photo.id);
              const selectionOrder = item.photoIds.indexOf(photo.id) + 1;
              const fullImage = photo.fichaUrl || photo.url;
              return <button key={photo.id} type="button" aria-pressed={selected} aria-label={`${selected ? "Quitar" : "Agregar"} foto ${photoIndex + 1} de ${item.productName}`} onClick={() => togglePhoto(index, photo.id)} disabled={busy || (!selected && item.photoIds.length >= 2)} className={`relative overflow-hidden rounded-lg border-2 text-left transition-colors ${selected ? "border-primary ring-2 ring-primary/20" : "border-border opacity-70 hover:opacity-100"}`}>
                <Image src={fullImage} alt={photo.altText || `Foto ${photoIndex + 1} de ${item.productName}`} width={480} height={360} unoptimized className="h-24 w-full object-cover" />
                <span className="flex items-center gap-1.5 px-2 py-1.5 text-xs">{selected ? `✓ ${selectionOrder} · En volante` : "Seleccionar"}</span>
              </button>;
            })}</div> : <p className="rounded-md border border-dashed p-3 text-xs text-muted-foreground">Esta propiedad no tiene fotos en el inventario.</p>}</div>
            <div className="space-y-3">
              <div className="space-y-1"><Label htmlFor={`flyer-heading-${index}`}>Título</Label><Input id={`flyer-heading-${index}`} maxLength={120} value={item.title} onChange={(event) => updateItem(index, "title", event.target.value)} /></div>
              <div className="space-y-1"><Label htmlFor={`flyer-description-${index}`}>Descripción</Label><Textarea id={`flyer-description-${index}`} maxLength={1000} rows={2} value={item.description} onChange={(event) => updateItem(index, "description", event.target.value)} /></div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1 sm:col-span-2"><Label htmlFor={`flyer-advisor-${index}`}>Asesor para este volante</Label><select id={`flyer-advisor-${index}`} value={item.advisorUserId} onChange={(event) => {
                  const advisorUserId = event.target.value;
                  const advisor = advisors.find((member) => member.userId === advisorUserId);
                  setItems((current) => current.map((draft, itemIndex) => itemIndex === index ? {
                    ...draft, advisorUserId, advisorName: advisor?.name ?? "", advisorEmail: advisor?.email ?? "", advisorPhone: "",
                  } : draft));
                }} className="h-10 w-full rounded-md border bg-card px-3 text-sm"><option value="">Capturar contacto manualmente</option>{advisors.map((advisor) => <option key={advisor.userId} value={advisor.userId}>{advisor.name || advisor.email}</option>)}</select></div>
                <div className="space-y-1"><Label htmlFor={`flyer-advisor-name-${index}`}>Nombre a imprimir</Label><Input id={`flyer-advisor-name-${index}`} maxLength={120} value={item.advisorName ?? advisors.find((member) => member.userId === item.advisorUserId)?.name ?? ""} onChange={(event) => updateItem(index, "advisorName", event.target.value)} placeholder="Nombre del asesor" /></div>
                <div className="space-y-1"><Label htmlFor={`flyer-advisor-phone-${index}`}>Teléfono</Label><Input id={`flyer-advisor-phone-${index}`} maxLength={40} value={item.advisorPhone} onChange={(event) => updateItem(index, "advisorPhone", event.target.value)} placeholder={item.advisorUserId ? "Usar teléfono del perfil" : "Teléfono de contacto"} /></div>
                <div className="space-y-1 sm:col-span-2"><Label htmlFor={`flyer-advisor-email-${index}`}>Correo electrónico</Label><Input id={`flyer-advisor-email-${index}`} type="email" maxLength={254} value={item.advisorEmail ?? advisors.find((member) => member.userId === item.advisorUserId)?.email ?? ""} onChange={(event) => updateItem(index, "advisorEmail", event.target.value)} placeholder="correo@ejemplo.com" /></div>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">Medidas, recámaras, baños, autos y precio se toman de la ficha. Si eliges un asesor, el teléfono se toma de su perfil cuando está configurado.</p>
          </section>;
          })}
        </div>
        {items.length < 4 && <div className="flex flex-wrap items-end gap-2 rounded-lg border border-dashed p-3">
          <div className="min-w-56 flex-1 space-y-1"><Label htmlFor="flyer-add-product">Agregar otra propiedad</Label><select id="flyer-add-product" value={addProductId} onChange={(event) => setAddProductId(event.target.value)} className="h-10 w-full rounded-md border bg-card px-3 text-sm"><option value="">Seleccionar del inventario</option>{addableProducts.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}</select></div>
          <Button type="button" variant="outline" onClick={addProduct} disabled={busy || !addProductId}>Agregar</Button>
        </div>}
        <p className="text-xs text-muted-foreground">La descarga siempre trae 4 volantes. Si eliges menos de 4 propiedades, se repiten en orden para llenar todas las celdas.</p>
      </div>
      {error && <p role="alert" className="shrink-0 px-4 pt-3 text-sm text-danger-text">{error}</p>}
      <div className="form-dialog-footer"><Button variant="outline" onClick={onClose} disabled={busy}>Cancelar</Button><Button onClick={() => void download()} disabled={busy || items.length === 0 || items.some((item) => !item.title.trim())}>{busy ? "Generando…" : "Descargar hoja 4-en-1"}</Button></div>
    </div>
  </div>;
}
