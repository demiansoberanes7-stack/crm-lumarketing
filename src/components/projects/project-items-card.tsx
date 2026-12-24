"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { LimitedInput } from "@/components/ui/limited-field";
import { PDF_TEXT_LIMITS } from "@/lib/pdf-text-limits";
import { Label } from "@/components/ui/label";
import { taskRequest } from "@/components/tasks/api";

interface ProjectItem {
  id: string;
  name: string;
  description: string | null;
  quantity: number;
  unitPrice: number;
  currency: string;
  productId?: string | null;
}

interface CatalogOption {
  id: string;
  name: string;
  tipo: "producto" | "inmueble";
  price: number;
  currency: string | null;
  stock: number | null;
  available: boolean;
}

const EMPTY = { name: "", description: "", quantity: 1, unitPrice: 0 };
const money = (cents: number, currency: string) => new Intl.NumberFormat("es-MX", { style: "currency", currency }).format(cents / 100);

/**
 * Productos / servicios del expediente: la lista que imprime el PDF.
 * Los precios van en centavos (integer en DB); aquí se capturan en pesos.
 */
export function ProjectItemsCard({ projectId }: { projectId: string }) {
  const [items, setItems] = useState<ProjectItem[]>([]);
  const [catalog, setCatalog] = useState<CatalogOption[]>([]);
  const [source, setSource] = useState<"manual" | "catalog">("manual");
  const [productId, setProductId] = useState("");
  const [draft, setDraft] = useState({ ...EMPTY });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await taskRequest<{ items: ProjectItem[] }>(`/api/projects/${projectId}/items`);
      setItems(res.items);
    } catch {
      // El PDF simplemente no mostrará la sección; no tira la vista.
    }
  }, [projectId]);

  const loadCatalog = useCallback(async () => {
    try {
      const res = await taskRequest<{ products: CatalogOption[] }>("/api/catalog?limit=500");
      setCatalog(res.products.filter((item) => item.available && (item.tipo === "inmueble" || item.stock == null || item.stock > 0)));
    } catch {
      setError("No se pudo leer el inventario; todavía puedes capturar una partida manualmente.");
    }
  }, []);

  useEffect(() => { void load(); void loadCatalog(); }, [load, loadCatalog]);

  function chooseCatalogItem(id: string) {
    setProductId(id);
    const product = catalog.find((item) => item.id === id);
    if (!product) return;
    setDraft((current) => ({ ...current, name: product.name, unitPrice: product.price / 100 }));
  }

  async function addItem() {
    if (!draft.name.trim()) return;
    setBusy(true); setError("");
    try {
      await taskRequest(`/api/projects/${projectId}/items`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: draft.name.trim(),
          description: draft.description.trim() || null,
          quantity: draft.quantity,
          unitPrice: Math.round(draft.unitPrice * 100),
          currency: source === "catalog" ? catalog.find((item) => item.id === productId)?.currency ?? "MXN" : "MXN",
          productId: source === "catalog" ? productId : null,
        }),
      });
      setDraft({ ...EMPTY });
      setProductId("");
      setSource("manual");
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo agregar la partida"); }
    finally { setBusy(false); }
  }

  async function removeItem(id: string) {
    setBusy(true); setError("");
    try {
      await taskRequest(`/api/projects/${projectId}/items/${id}`, { method: "DELETE" });
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo eliminar la partida"); }
    finally { setBusy(false); }
  }

  const totals = [...items.reduce((sum, item) => sum.set(item.currency, (sum.get(item.currency) ?? 0) + item.quantity * item.unitPrice), new Map<string, number>())];

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-3">
        <div>
          <CardTitle className="text-sm">Productos y servicios del proyecto</CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">Selecciona inventario disponible o agrega una partida manual. Aparecerán en el PDF del expediente.</p>
        </div>
        {!!items.length && <span className="flex flex-wrap justify-end gap-1.5">{totals.map(([currency, amount]) => <span key={currency} className="rounded-full bg-success-tint px-2.5 py-1 text-xs font-bold text-success-text">{money(amount, currency)}</span>)}</span>}
      </CardHeader>
      <CardContent className="space-y-4">
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

        {items.length ? (
          <ul className="space-y-2">
            {items.map((item) => (
              <li key={item.id} className="flex items-start gap-3 rounded-lg border border-brand-soft bg-brand-tint px-3 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-brand-text">{item.name}{item.productId && <span className="ml-2 rounded-full bg-info-tint px-2 py-0.5 text-[10px] font-semibold text-info">Inventario</span>}</p>
                  {item.description && <p className="text-xs text-muted-foreground">{item.description}</p>}
                  <p className="mt-0.5 text-xs text-text-2">
                    {item.quantity} × {money(item.unitPrice, item.currency)}
                  </p>
                </div>
                <span className="whitespace-nowrap font-bold text-success-text">{money(item.quantity * item.unitPrice, item.currency)}</span>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Eliminar ${item.name}`}
                  disabled={busy}
                  onClick={() => void removeItem(item.id)}
                >
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Sin productos todavía</p>
        )}

        <div className="space-y-3 rounded-lg border border-info-soft bg-info-tint p-3">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Origen de producto o servicio">
            <Button type="button" size="sm" variant={source === "manual" ? "default" : "outline"} onClick={() => { setSource("manual"); setProductId(""); }}>Captura manual</Button>
            <Button type="button" size="sm" variant={source === "catalog" ? "default" : "outline"} onClick={() => { setSource("catalog"); setProductId(""); void loadCatalog(); }}>Seleccionar del inventario</Button>
          </div>
          {source === "catalog" && (
            <label className="block space-y-1 text-xs font-medium text-info">Producto o propiedad disponible
              <select className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground" value={productId} onChange={(event) => chooseCatalogItem(event.target.value)}>
                <option value="">Selecciona un producto o propiedad…</option>
                {catalog.map((item) => <option key={item.id} value={item.id}>{item.tipo === "inmueble" ? "Propiedad" : "Producto"} · {item.name} · {new Intl.NumberFormat("es-MX", { style: "currency", currency: item.currency ?? "MXN" }).format(item.price / 100)}{item.tipo === "producto" && item.stock != null ? ` · ${item.stock} disponibles` : ""}</option>)}
              </select>
              {!catalog.length && <span className="block pt-1 text-muted-foreground">No hay inventario disponible; cambia a captura manual o revisa el inventario.</span>}
            </label>
          )}
          <div className="flex gap-2">
            <LimitedInput
              wrapperClassName="flex-1"
              limit={PDF_TEXT_LIMITS.itemName}
              placeholder="Nombre del producto o servicio"
              value={draft.name}
              readOnly={source === "catalog"}
              onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
            />
          </div>
          <LimitedInput
            limit={PDF_TEXT_LIMITS.itemDescription}
            placeholder="Descripción (opcional, va en letra chica al PDF)"
            value={draft.description}
            onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
          />
          <div className="flex gap-2">
            <div className="flex-1">
              <Label className="text-xs text-muted-foreground">Cantidad</Label>
              <Input
                type="number"
                min={1}
                value={draft.quantity}
                onChange={(e) => setDraft((d) => ({ ...d, quantity: Math.max(1, Number(e.target.value) || 1) }))}
              />
            </div>
            <div className="flex-1">
              <Label className="text-xs text-muted-foreground">Precio unitario</Label>
              <Input
                type="number"
                min={0}
                step="0.01"
                value={draft.unitPrice || ""}
                readOnly={source === "catalog"}
                onChange={(e) => setDraft((d) => ({ ...d, unitPrice: Number(e.target.value) || 0 }))}
              />
            </div>
            <div className="flex items-end">
              <Button variant="default" disabled={busy || !draft.name.trim() || (source === "catalog" && !productId)} onClick={() => void addItem()}>
                <Plus className="mr-1 h-4 w-4" /> Agregar al proyecto
              </Button>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
