"use client";

import { useCallback, useEffect, useState } from "react";
import { LoadError } from "@/components/load-error";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { LimitedInput } from "@/components/ui/limited-field";
import { PDF_TEXT_LIMITS } from "@/lib/pdf-text-limits";
import { Label } from "@/components/ui/label";
import { DEFAULT_FICHA_DESIGN, type FichaDesign } from "@/lib/business-settings";
import { Loading } from "@/components/ui/loading";

const TEXT_FIELDS: Array<{ key: "headerText" | "subtitle" | "cta" | "flyerTagline" | "footer" | "notice"; label: string; limit: number }> = [
  { key: "headerText", label: "Encabezado", limit: PDF_TEXT_LIMITS.fichaHeader },
  { key: "subtitle", label: "Subtítulo", limit: PDF_TEXT_LIMITS.fichaSubtitle },
  { key: "cta", label: "Llamada a la acción", limit: PDF_TEXT_LIMITS.fichaCta },
  { key: "flyerTagline", label: "Frase del volante", limit: PDF_TEXT_LIMITS.flyerTagline },
  { key: "footer", label: "Pie de página", limit: PDF_TEXT_LIMITS.fichaFooter },
  { key: "notice", label: "Aviso comercial", limit: PDF_TEXT_LIMITS.fichaNotice },
];

const COLOR_FIELDS: Array<{ key: "primaryColor" | "secondaryColor" | "backgroundColor" | "textColor" | "headerColor" | "labelColor" | "buttonColor"; label: string }> = [
  { key: "primaryColor", label: "Color principal" },
  { key: "secondaryColor", label: "Color secundario" },
  { key: "backgroundColor", label: "Color de fondo" },
  { key: "textColor", label: "Color de textos" },
  { key: "headerColor", label: "Color de encabezados" },
  { key: "labelColor", label: "Color de etiquetas" },
  { key: "buttonColor", label: "Color de botones" },
];

const TOGGLE_FIELDS: Array<{ key: keyof Pick<FichaDesign, "showPrice" | "showLocation" | "showRooms" | "showBathrooms" | "showParking" | "showSurface" | "showFinancing" | "showDescription" | "showAdvisor" | "showPhone" | "showLogo" | "showCode" | "showPhotos">; label: string }> = [
  { key: "showPrice", label: "Precio" },
  { key: "showLocation", label: "Ubicación" },
  { key: "showRooms", label: "Recámaras" },
  { key: "showBathrooms", label: "Baños" },
  { key: "showParking", label: "Estacionamientos" },
  { key: "showSurface", label: "Superficie" },
  { key: "showFinancing", label: "Financiamiento" },
  { key: "showDescription", label: "Descripción" },
  { key: "showAdvisor", label: "Nombre del asesor" },
  { key: "showPhone", label: "Teléfono de contacto" },
  { key: "showLogo", label: "Logo del negocio (cargado en Marca)" },
  { key: "showCode", label: "Código comercial" },
  { key: "showPhotos", label: "Fotografías" },
];

export function SheetDesignClient() {
  const [design, setDesign] = useState<FichaDesign>(DEFAULT_FICHA_DESIGN);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(async () => {
    setLoadFailed(false);
    const res = await fetch("/api/settings/ficha-design").catch(() => null);
    const data = res?.ok ? await res.json().catch(() => null) as { design: FichaDesign } | null : null;
    if (!data?.design) {
      setLoadFailed(true);
      return;
    }
    setDesign(data.design);
    setLoaded(true);
  }, []);
  useEffect(() => { void load(); }, [load]);

  /** Todo cambio pasa por aquí para retirar el «guardada» de antes. */
  function edit(next: FichaDesign) {
    setDesign(next);
    setSaved(false);
  }

  async function save() {
    setBusy(true); setError(""); setSaved(false);
    const res = await fetch("/api/settings/ficha-design", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(design),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const data = await res?.json().catch(() => null) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "No se pudo guardar la configuración.");
      return;
    }
    setSaved(true);
  }

  if (loadFailed) return <LoadError message="No se pudo cargar el diseño de las fichas." onRetry={() => void load()} />;
  if (!loaded) return <Loading kind="form" rows={4} label="Cargando…" />;

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">Diseño de fichas y volantes</h2>
          <p className="text-xs text-muted-foreground">La configuración se aplica a las fichas y a la frase destacada de los volantes generados desde el inventario.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => edit(DEFAULT_FICHA_DESIGN)}>Restablecer</Button>
          <Button onClick={() => void save()} disabled={busy}>{busy ? "Guardando…" : "Guardar"}</Button>
        </div>
      </header>
      {error && <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">{error}</p>}
      {saved && <p role="status" className="rounded-md border border-success-soft bg-success-tint p-3 text-sm text-success-text">Configuración guardada.</p>}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle className="text-sm">Textos</CardTitle></CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              {TEXT_FIELDS.map((field) => <div key={field.key} className="space-y-1">
                <Label htmlFor={`design-${field.key}`}>{field.label}</Label>
                <LimitedInput id={`design-${field.key}`} limit={field.limit} value={design[field.key]} onChange={(event) => edit({ ...design, [field.key]: event.target.value })} />
              </div>)}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-sm">Colores</CardTitle></CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {COLOR_FIELDS.map((field) => <div key={field.key} className="space-y-1">
                <Label htmlFor={`design-${field.key}`}>{field.label}</Label>
                <div className="flex items-center gap-2">
                  <input id={`design-${field.key}`} type="color" value={design[field.key]} onChange={(event) => edit({ ...design, [field.key]: event.target.value })} className="h-10 w-12 cursor-pointer rounded border bg-card" />
                  <Input aria-label={`${field.label} hexadecimal`} value={design[field.key]} onChange={(event) => edit({ ...design, [field.key]: event.target.value })} />
                </div>
              </div>)}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-sm">Información visible</CardTitle></CardHeader>
            <CardContent className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {TOGGLE_FIELDS.map((field) => <label key={field.key} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={design[field.key]} onChange={(event) => edit({ ...design, [field.key]: event.target.checked })} />
                {field.label}
              </label>)}
            </CardContent>
          </Card>
        </div>
        <Card className="h-fit">
          <CardHeader><CardTitle className="text-sm">Vista previa</CardTitle></CardHeader>
          <CardContent>
            <div className="overflow-hidden rounded-xl border" style={{ background: design.backgroundColor, color: design.textColor }}>
              <div className="p-4" style={{ background: design.headerColor, color: "#fff" }}>
                <p className="text-sm font-bold">{design.headerText}</p>
                <p className="text-xs opacity-80">{design.subtitle}</p>
              </div>
              <div className="space-y-1 p-4 text-sm">
                <p className="font-semibold">CASA EN VENTA | CENTRO, TIJUANA</p>
                <p className="text-xs" style={{ color: design.labelColor }}>Propiedad de ejemplo</p>
                <div className="flex flex-wrap gap-2 pt-2">
                  {design.showPrice && <span className="rounded-full px-2 py-1 text-xs" style={{ background: design.secondaryColor, color: "#fff" }}>$2,500,000</span>}
                  {design.showLocation && <span className="rounded-full border px-2 py-1 text-xs">Centro, Tijuana</span>}
                  {design.showRooms && <span className="rounded-full border px-2 py-1 text-xs">3 recámaras</span>}
                  {design.showBathrooms && <span className="rounded-full border px-2 py-1 text-xs">2 baños</span>}
                  {design.showSurface && <span className="rounded-full border px-2 py-1 text-xs">180 m²</span>}
                </div>
                {design.showDescription && <p className="pt-2 text-xs">Descripción comercial de la propiedad.</p>}
                {design.notice && <p className="pt-2 text-xs" style={{ color: design.labelColor }}>{design.notice}</p>}
                <span className="mt-3 inline-block rounded-lg px-3 py-2 text-xs font-semibold" style={{ background: design.buttonColor, color: "#fff" }}>{design.cta}</span>
              </div>
              <p className="border-t px-4 py-2 text-[10px]" style={{ color: design.labelColor }}>{design.footer}</p>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
