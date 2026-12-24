"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LoadError } from "@/components/load-error";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DEFAULT_INVENTORY_MODE, INVENTORY_MODE_LABELS, INVENTORY_MODES, type InventoryMode } from "@/lib/inventory-settings";

const DESCRIPTIONS: Record<InventoryMode, string> = {
  ambos: "Muestra los productos para cotizaciones y las propiedades con sus filtros inmobiliarios.",
  productos: "Catálogo sencillo de productos con existencias y cálculo de costo, margen y retorno. Oculta campos de inmuebles y filtros de ciudad.",
  propiedades: "Inventario inmobiliario con operación, ubicación, tipología, financiamiento y características. No muestra costos de producción.",
};

export function InventorySettingsClient() {
  const router = useRouter();
  const [mode, setMode] = useState<InventoryMode>(DEFAULT_INVENTORY_MODE);
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoadFailed(false);
    const response = await fetch("/api/settings/inventory").catch(() => null);
    const data = response?.ok
      ? await response.json().catch(() => null) as { mode?: InventoryMode } | null
      : null;
    if (!data?.mode) {
      setLoadFailed(true);
      return;
    }
    setMode(data.mode);
    setLoaded(true);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function save() {
    setSaving(true);
    setError("");
    setMessage("");
    const response = await fetch("/api/settings/inventory", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode }),
    }).catch(() => null);
    setSaving(false);
    if (!response?.ok) {
      const data = await response?.json().catch(() => null) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "No se pudo guardar la configuración.");
      return;
    }
    setMessage("Configuración guardada.");
    router.refresh();
  }

  if (loadFailed) return <LoadError message="No se pudo leer el tipo de inventario." onRetry={() => void load()} />;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Tipo de inventario</CardTitle>
        <CardDescription>Elige qué experiencia verá el equipo en Inventario. Los datos existentes se conservan al cambiar el modo.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          {INVENTORY_MODES.map((value) => (
            <label key={value} className={`cursor-pointer rounded-xl border p-4 transition-colors focus-within:ring-2 focus-within:ring-ring ${loaded && mode === value ? "border-primary bg-brand-tint" : "hover:bg-accent"}`}>
              <input type="radio" name="inventory-mode" value={value} checked={loaded && mode === value} onChange={() => { setMode(value); setMessage(""); }} className="sr-only" disabled={!loaded || saving} />
              <span className="block text-sm font-semibold">{INVENTORY_MODE_LABELS[value]}</span>
              <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{DESCRIPTIONS[value]}</span>
            </label>
          ))}
        </div>
        <div className="flex items-center justify-between gap-3 border-t pt-4">
          <div className="text-sm" aria-live="polite">
            {error && <span className="text-danger-text">{error}</span>}
            {message && <span className="text-success-text">{message}</span>}
          </div>
          <Button onClick={() => void save()} disabled={!loaded || saving}>{saving ? "Guardando…" : "Guardar"}</Button>
        </div>
      </CardContent>
    </Card>
  );
}
