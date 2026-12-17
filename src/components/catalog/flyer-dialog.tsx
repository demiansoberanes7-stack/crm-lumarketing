"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { inventoryCodeFromId } from "@/lib/catalog/code";

type FlyerProduct = { id: string; name: string; caracteristicas: Record<string, string> | null; shortDescription: string | null };

function productCode(product: FlyerProduct) {
  return Object.entries(product.caracteristicas ?? {}).find(([key]) => ["código", "codigo", "code"].includes(key.trim().toLowerCase()))?.[1] ?? inventoryCodeFromId(product.id);
}

export function FlyerDialog({ product, onClose }: { product: FlyerProduct | null; onClose: () => void }) {
  const [title, setTitle] = useState(product?.name ?? "");
  const [number, setNumber] = useState(product ? productCode(product) : "");
  const [description, setDescription] = useState(product?.shortDescription ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!product) return null;
  const selectedProduct = product;

  async function download() {
    setBusy(true); setError("");
    const response = await fetch("/api/catalog/flyer", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ items: [{ productId: selectedProduct.id, title, number, description }] }),
    }).catch(() => null);
    if (!response?.ok || !response.headers.get("content-type")?.includes("application/pdf")) {
      const data = await response?.json().catch(() => null) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "No se pudo generar el volante."); setBusy(false); return;
    }
    const href = URL.createObjectURL(await response.blob());
    const link = document.createElement("a"); link.href = href; link.download = `volante-${number.replace(/[^a-zA-Z0-9_-]+/g, "-") || "producto"}.pdf`; link.click();
    window.setTimeout(() => URL.revokeObjectURL(href), 60_000);
    setBusy(false); onClose();
  }

  return <div className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-overlay p-3 sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div role="dialog" aria-modal="true" aria-labelledby="flyer-title" className="form-dialog-shell w-full max-w-2xl">
      <div className="form-dialog-header"><div><h2 id="flyer-title" className="form-dialog-title">Personalizar volante</h2><p className="text-xs text-muted-foreground">{product.name}</p></div><Button variant="ghost" onClick={onClose} disabled={busy}>Cerrar</Button></div>
      <div className="space-y-4 p-4">
        <div className="space-y-1"><Label htmlFor="flyer-heading">Título</Label><Input id="flyer-heading" maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="flyer-number">Número / código</Label><Input id="flyer-number" maxLength={80} value={number} onChange={(event) => setNumber(event.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="flyer-description">Descripción publicitaria</Label><Textarea id="flyer-description" maxLength={1000} rows={4} value={description} onChange={(event) => setDescription(event.target.value)} /></div>
        <div className="rounded-xl border bg-subtle p-4"><p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Vista previa</p><h3 className="mt-2 text-lg font-semibold">{title}</h3><p className="text-xs text-muted-foreground">Código {number}</p><p className="mt-2 whitespace-pre-wrap text-sm">{description || "Agrega una descripción para el volante."}</p><p className="mt-3 border-t pt-2 text-xs text-muted-foreground">Precio, fotos y características se tomarán de la ficha del producto.</p></div>
        {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose} disabled={busy}>Cancelar</Button><Button onClick={() => void download()} disabled={busy || !title.trim()}>{busy ? "Generando…" : "Descargar volante PDF"}</Button></div>
      </div>
    </div>
  </div>;
}
