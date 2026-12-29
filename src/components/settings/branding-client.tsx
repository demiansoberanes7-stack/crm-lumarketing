"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ACCENT_PRESETS,
  accentCssVariables,
  DEFAULT_BRANDING,
  DEFAULT_PDF_COLORS,
  isValidHex,
  pdfInkOn,
  resolveAccentSet,
  type Branding,
} from "@/lib/branding";
import { CURRENCIES, DEFAULT_CURRENCY, type Currency } from "@/lib/money";
import { cn } from "@/lib/utils";
import { useResolvedTheme } from "@/components/use-theme";
import { BrandLogo } from "@/components/brand-mark";
import { LoadError } from "@/components/load-error";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Loading } from "@/components/ui/loading";

const ID_ESTILO_MARCA = "marca-acento";

/**
 * Pinta el acento en el documento sin esperar una recarga manual.
 *
 * El `<style>` del layout raíz vive en el `<head>` que genera el servidor, y el
 * `router.refresh()` de `save()` no es garantía de que el navegador suelte el
 * color viejo: es justamente ese “guardé Dorado y sigue lima” que reportó el
 * dueño. Se aplica el MISMO bloque de CSS (`accentCssVariables`, con los dos temas) que
 * emite el layout, así no hay dos fuentes de verdad y el cambio se ve al
 * instante. Va en su propia etiqueta con id, al final del `<head>`, para ganar
 * por orden sin pisar el `<style>` de servidor.
 */
function pintarAcento(accent: string) {
  const css = accentCssVariables(accent);
  let el = document.getElementById(ID_ESTILO_MARCA) as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement("style");
    el.id = ID_ESTILO_MARCA;
    document.head.appendChild(el);
  }
  el.textContent = css;
}

export function BrandingClient() {
  const router = useRouter();
  const mode = useResolvedTheme();
  const [name, setName] = useState("");
  const [accent, setAccent] = useState<string>(DEFAULT_BRANDING.accent);
  const [currency, setCurrency] = useState<Currency>(DEFAULT_CURRENCY);
  const [pdfColors, setPdfColors] = useState(DEFAULT_PDF_COLORS);
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  // Sin lectura no hay formulario: guardar los valores por defecto cambiaría el
  // color, la moneda y los PDF del negocio sin que nadie lo pidiera.
  const load = useCallback(async () => {
    setLoadFailed(false);
    const res = await fetch("/api/settings/branding").catch(() => null);
    const data = res?.ok ? ((await res.json().catch(() => null)) as { branding: Branding } | null) : null;
    if (!data?.branding) {
      setLoadFailed(true);
      return;
    }
    setName(data.branding.name);
    setAccent(data.branding.accent);
    if (data.branding.currency) setCurrency(data.branding.currency);
    if (data.branding.pdfColors) setPdfColors(data.branding.pdfColors);
    setLoaded(true);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const isPreset = accent.toLowerCase() in ACCENT_PRESETS;
  // La vista previa muestra el acento tal como se verá en el tema activo: los
  // presets están pensados para fondo claro y en oscuro se aclaran.
  const previewSet = resolveAccentSet(accent, mode);

  async function save() {
    setSaving(true);
    setError(null);
    setSaved(false);
    const res = await fetch("/api/settings/branding", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      // El nombre NO se manda: sale de Datos de Empresa. Mandarlo aquí
      // devolvería el segundo nombre que este panel justamente eliminó.
      body: JSON.stringify({ accent, currency, pdfColors }),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setError(data?.error?.message ?? "No se pudo guardar");
      return;
    }
    setSaved(true);
    pintarAcento(accent);
    // Re-renderiza el árbol server (layout raíz inyecta el acento y el título)
    router.refresh();
  }

  if (loadFailed) return <LoadError message="No se pudo cargar la marca." onRetry={() => void load()} />;
  if (!loaded) return <Loading kind="form" rows={4} label="Cargando…" />;

  return (
    <div className="max-w-2xl space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Marca del CRM</CardTitle>
          <CardDescription>
            El nombre que ven tu equipo y la pestaña del navegador es el de
            Datos de Empresa. Aquí eliges el color y la moneda de la interfaz y
            de los PDF. La pantalla de inicio de sesión lleva la marca de la
            instancia: si en ella hay varios negocios, se ve la neutra, nunca
            el logo de otro.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-1.5">
            <Label>Nombre visible</Label>
            <p className="rounded-md border border-input bg-muted px-3 py-2 text-sm">
              {name.trim() || DEFAULT_BRANDING.name}
            </p>
            <p className="text-xs text-text-3">
              Se cambia en{" "}
              <Link href="/settings/business" className="font-semibold text-brand-text hover:underline">
                Datos de Empresa
              </Link>
              , junto con el logo, el RFC y la dirección de las cotizaciones.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="brand-currency">Moneda del negocio</Label>
            <select
              id="brand-currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value as Currency)}
              className="block h-9 w-full max-w-xs rounded-md border border-input bg-card px-2 text-sm"
            >
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <p className="text-xs text-text-3">
              Es la única que el Pipeline suma. Los montos capturados en otra
              moneda se muestran, pero quedan fuera del total de su columna.
            </p>
          </div>

          <div className="space-y-2">
            <Label>Color de acento</Label>
            <div className="flex flex-wrap items-center gap-2">
              {Object.entries(ACCENT_PRESETS).map(([hex, preset]) => (
                <button
                  key={hex}
                  onClick={() => setAccent(hex)}
                  title={preset.label}
                  aria-label={preset.label}
                  className={cn(
                    "flex items-center gap-2 rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition-colors",
                    accent.toLowerCase() === hex
                      ? "border-text-2 bg-secondary"
                      : "border-border-strong hover:bg-accent"
                  )}
                >
                  <span
                    className="h-4 w-4 rounded-full"
                    style={{ background: resolveAccentSet(hex, mode).accent }}
                  />
                  {preset.label}
                </button>
              ))}
              <label
                className={cn(
                  "flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition-colors",
                  !isPreset ? "border-text-2 bg-secondary" : "border-border-strong hover:bg-accent"
                )}
              >
                <input
                  type="color"
                  value={isValidHex(accent) ? accent : DEFAULT_BRANDING.accent}
                  onChange={(e) => setAccent(e.target.value)}
                  className="h-4 w-4 cursor-pointer appearance-none border-0 bg-transparent p-0"
                />
                Personalizado
              </label>
            </div>
            <p className="text-xs text-text-3">
              Con un color personalizado, los tonos derivados (hover, fondos
              suaves) se calculan solos y se ajusta el contraste.
            </p>
          </div>

          {/* Vista previa. Los tokens del acento se sobreescriben SOLO dentro
              de esta caja, así la marca y el botón se pintan con el color que
              se está eligiendo (aún sin guardar) y con los mismos componentes
              que la barra lateral real. */}
          <div
            className="rounded-md border border-border-strong bg-brand-tint p-4"
            style={
              {
                "--accent": previewSet.accent,
                "--accent-hover": previewSet.hover,
                "--accent-soft": previewSet.soft,
                "--accent-tint": previewSet.tint,
                "--accent-text": previewSet.text,
                "--accent-fg": previewSet.fg,
              } as React.CSSProperties
            }
          >
            <div className="flex items-center gap-2.5">
              <div className="min-w-0">
                <BrandLogo branding={{ name: name.trim() || DEFAULT_BRANDING.name }} />
                <span className="kicker mt-1.5 block">CRM · WhatsApp</span>
              </div>
              <span className="flex-1" />
              <span className="rounded-full bg-brand px-3.5 py-1.5 text-xs font-semibold text-brand-fg shadow-sm">
                Botón de ejemplo
              </span>
            </div>
          </div>

          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {saved && <p role="status" className="text-sm text-success-text">Marca guardada ✓</p>}
          <Button disabled={saving} onClick={() => void save()}>
            {saving ? "Guardando…" : "Guardar marca"}
          </Button>
        </CardContent>
      </Card>

      {/* Colores de los PDF (cotización y expediente). Mismo botón de guardar
          que la marca: son parte de la identidad, no un panel aparte. */}
      <Card>
        <CardHeader>
          <CardTitle>Colores de los PDF</CardTitle>
          <CardDescription>
            Cotizaciones y expedientes se pintan con estos tonos: el primero
            para cabeceras, barras de proceso y la caja del TOTAL; el segundo
            para divisores y líneas de acento.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {([
            ["header", "Cabeceras y TOTAL"],
            ["accent", "Divisores y acentos"],
          ] as const).map(([key, label]) => (
            <div key={key} className="space-y-1.5">
              <Label htmlFor={`pdf-${key}`}>{label}</Label>
              <div className="flex items-center gap-3">
                <input
                  id={`pdf-${key}`}
                  type="color"
                  value={isValidHex(pdfColors[key]) ? pdfColors[key] : DEFAULT_PDF_COLORS[key]}
                  onChange={(e) => setPdfColors((c) => ({ ...c, [key]: e.target.value }))}
                  className="h-9 w-14 cursor-pointer appearance-none rounded-md border border-input bg-card p-1"
                />
                <code className="rounded bg-muted px-2 py-1 text-xs uppercase text-text-3">
                  {pdfColors[key]}
                </code>
                {/* Muestra el texto ENCIMA del color elegido: así se ve de un
                    vistazo si queda legible (blanco u oscuro, según contraste). */}
                <span
                  className="rounded px-3 py-1.5 text-xs font-bold"
                  style={{
                    background: pdfColors[key],
                    color: (() => {
                      const { r, g, b } = pdfInkOn(pdfColors[key]);
                      return `rgb(${r}, ${g}, ${b})`;
                    })(),
                  }}
                >
                  TOTAL $0.00
                </span>
              </div>
            </div>
          ))}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {saved && <p role="status" className="text-sm text-success-text">Colores guardados ✓</p>}
          <Button disabled={saving} onClick={() => void save()}>
            {saving ? "Guardando…" : "Guardar colores"}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
