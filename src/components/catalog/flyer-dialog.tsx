"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { inventoryCodeFromId } from "@/lib/catalog/code";

type FlyerProduct = {
  id: string;
  name: string;
  caracteristicas: Record<string, string> | null;
  shortDescription: string | null;
  tipo: "producto" | "inmueble";
  available: boolean;
};
type FlyerDraft = { productId: string; productName: string; title: string; number: string; description: string };

function productCode(product: FlyerProduct) {
  return Object.entries(product.caracteristicas ?? {}).find(([key]) => ["código", "codigo", "code"].includes(key.trim().toLowerCase()))?.[1] ?? inventoryCodeFromId(product.id);
}

function draftFromProduct(product: FlyerProduct): FlyerDraft {
  return {
    productId: product.id,
    productName: product.name,
    title: product.name,
    number: productCode(product),
    description: product.shortDescription ?? "",
  };
}

export function FlyerDialog({
  product,
  availableProducts,
  onClose,
}: {
  product: FlyerProduct | null;
  availableProducts: FlyerProduct[];
  onClose: () => void;
}) {
  const [items, setItems] = useState<FlyerDraft[]>(() => product ? [draftFromProduct(product)] : []);
  const [addProductId, setAddProductId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!product) return null;
  const selectedIds = new Set(items.map((item) => item.productId));
  const addableProducts = availableProducts.filter((candidate) => candidate.available && !selectedIds.has(candidate.id));

  function updateItem(index: number, key: "title" | "number" | "description", value: string) {
    setItems((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, [key]: value } : item));
  }

  function addProduct() {
    const candidate = addableProducts.find((item) => item.id === addProductId);
    if (!candidate || items.length >= 4) return;
    setItems((current) => [...current, draftFromProduct(candidate)]);
    setAddProductId("");
  }

  async function download() {
    setBusy(true); setError("");
    const response = await fetch("/api/catalog/flyer", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ items: items.map(({ productId, title, number, description }) => ({ productId, title, number, description })) }),
    }).catch(() => null);
    if (!response?.ok || !response.headers.get("content-type")?.includes("application/pdf")) {
      const data = await response?.json().catch(() => null) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "No se pudo generar el volante."); setBusy(false); return;
    }
    const href = URL.createObjectURL(await response.blob());
    const link = document.createElement("a"); link.href = href; link.download = "volantes-4-en-1.pdf"; link.click();
    window.setTimeout(() => URL.revokeObjectURL(href), 60_000);
    setBusy(false); onClose();
  }

  return <div className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-overlay p-3 sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div role="dialog" aria-modal="true" aria-labelledby="flyer-title" className="form-dialog-shell w-full max-w-2xl">
      <div className="form-dialog-header"><div><h2 id="flyer-title" className="form-dialog-title">Preparar hoja de volantes</h2><p className="text-xs text-muted-foreground">Selecciona 4 propiedades distintas para llenar la hoja A4 · {items.length}/4</p></div><Button variant="ghost" onClick={onClose} disabled={busy}>Cerrar</Button></div>
      <div className="space-y-4 p-4">
        <div className="max-h-[55vh] space-y-3 overflow-y-auto">
          {items.map((item, index) => <section key={item.productId} className="space-y-3 rounded-xl border p-3">
            <div className="flex items-center justify-between gap-2"><div><p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Flyer {index + 1}</p><p className="text-sm font-semibold">{item.productName}</p></div>{items.length > 1 && <Button type="button" variant="ghost" size="sm" onClick={() => setItems((current) => current.filter((_, itemIndex) => itemIndex !== index))} disabled={busy}>Quitar</Button>}</div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1"><Label htmlFor={`flyer-heading-${index}`}>Título</Label><Input id={`flyer-heading-${index}`} maxLength={120} value={item.title} onChange={(event) => updateItem(index, "title", event.target.value)} /></div>
              <div className="space-y-1"><Label htmlFor={`flyer-number-${index}`}>Número / código</Label><Input id={`flyer-number-${index}`} maxLength={80} value={item.number} onChange={(event) => updateItem(index, "number", event.target.value)} /></div>
              <div className="space-y-1 sm:col-span-2"><Label htmlFor={`flyer-description-${index}`}>Descripción</Label><Textarea id={`flyer-description-${index}`} maxLength={1000} rows={2} value={item.description} onChange={(event) => updateItem(index, "description", event.target.value)} /></div>
            </div>
            <p className="text-xs text-muted-foreground">Fotos, medidas, recámaras, baños, autos y precio se toman de la ficha.</p>
          </section>)}
        </div>
        {items.length < 4 && <div className="flex flex-wrap items-end gap-2 rounded-lg border border-dashed p-3">
          <div className="min-w-56 flex-1 space-y-1"><Label htmlFor="flyer-add-product">Agregar otra propiedad</Label><select id="flyer-add-product" value={addProductId} onChange={(event) => setAddProductId(event.target.value)} className="h-10 w-full rounded-md border bg-card px-3 text-sm"><option value="">Seleccionar del inventario</option>{addableProducts.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}</select></div>
          <Button type="button" variant="outline" onClick={addProduct} disabled={busy || !addProductId}>Agregar</Button>
        </div>}
        <p className="text-xs text-muted-foreground">Cada propiedad ocupa una celda; la hoja se imprime en A4 vertical, en cuadrícula 2 × 2.</p>
        {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose} disabled={busy}>Cancelar</Button><Button onClick={() => void download()} disabled={busy || items.length !== 4 || items.some((item) => !item.title.trim())}>{busy ? "Generando…" : "Descargar hoja 4-en-1"}</Button></div>
      </div>
    </div>
  </div>;
}
