"use client";

import { DEFAULT_CONTACT_TYPE_LABELS } from "@/lib/contact-type-labels";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Upload, X } from "lucide-react";
import { LoadError } from "@/components/load-error";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { LimitedInput } from "@/components/ui/limited-field";
import { PDF_TEXT_LIMITS } from "@/lib/pdf-text-limits";
import { Label } from "@/components/ui/label";
import { DEFAULT_FICHA_DESIGN, type BusinessSettings } from "@/lib/business-settings";
import { Loading } from "@/components/ui/loading";

export function BusinessSettingsClient() {
  const router = useRouter();
  const [settings, setSettings] = useState<BusinessSettings>({
    companyName: "",
    legalRepresentativeName: "",
    rfc: "",
    address: "",
    phone: "",
    email: "",
    logoUrl: "",
    website: "",
    timezone: "America/Tijuana",
    commissionRateBps: 400,
    chargeTax: true,
    usdMxnRate: null,
    fichaDesign: DEFAULT_FICHA_DESIGN,
    contactTypeLabels: DEFAULT_CONTACT_TYPE_LABELS,
  });
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Si la lectura falla NO se enseña el formulario: aparecería vacío y al pulsar
  // «Guardar» borraría el nombre, el RFC y el resto de los datos reales.
  const load = useCallback(async () => {
    setLoadFailed(false);
    const res = await fetch("/api/settings/business").catch(() => null);
    const data = res?.ok
      ? ((await res.json().catch(() => null)) as { settings: BusinessSettings } | null)
      : null;
    if (!data?.settings) {
      setLoadFailed(true);
      return;
    }
    setSettings(data.settings);
    setLoaded(true);
  }, []);
  useEffect(() => { void load(); }, [load]);

  function update<K extends keyof BusinessSettings>(key: K, value: BusinessSettings[K]) {
    setSettings((prev) => ({ ...prev, [key]: value }));
    setSaved(false);
  }

  async function handleLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    const form = new FormData();
    form.append("file", file);
    const res = await fetch("/api/settings/business/logo", {
      method: "POST",
      body: form,
    }).catch(() => null);
    setUploading(false);
    if (fileRef.current) fileRef.current.value = "";
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "No se pudo subir el logo");
      return;
    }
    const data = (await res.json()) as { logoUrl: string };
    // El logo ya quedó guardado; los demás campos editados todavía no.
    setSettings((prev) => ({ ...prev, logoUrl: data.logoUrl }));
    // La barra lateral y la cabecera leen el logo del layout de servidor: sin
    // refrescar el árbol, la subida se guardaba pero seguía viéndose el viejo
    // hasta cambiar de página.
    router.refresh();
  }

  function removeLogo() {
    update("logoUrl", "");
    if (fileRef.current) fileRef.current.value = "";
  }

  async function save() {
    setSaving(true);
    setError(null);
    setSaved(false);
    const res = await fetch("/api/settings/business", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      // El IVA se guarda en su propia pantalla: desde aquí iría una copia vieja.
      body: JSON.stringify({ ...settings, chargeTax: undefined }),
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
    router.refresh();
  }

  if (loadFailed) return <LoadError message="No se pudieron cargar los datos de la empresa." onRetry={() => void load()} />;
  if (!loaded) return <Loading kind="form" rows={4} label="Cargando…" />;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Datos de Empresa</CardTitle>
        <CardDescription>
          Información que aparece en el encabezado de las cotizaciones PDF. Deja
          en blanco los campos que no quieras mostrar.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Logo */}
        <div className="space-y-2">
          <Label>Logo de la empresa</Label>
          <p className="text-xs text-muted-foreground">
            Si subes un logo (PNG, JPG o SVG), se mostrará en el panel, las
            cotizaciones y los expedientes de proyecto. Si lo dejas vacío, se usa
            el nombre de la empresa como texto. Al quitar el logo, guarda los
            datos para aplicarlo.
          </p>
          <div className="flex items-center gap-4">
            {settings.logoUrl ? (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                aria-label="Cambiar logo"
                title="Haz clic para cambiar el logo"
                className="group relative h-16 w-16 shrink-0 overflow-hidden rounded-md border border-border-strong bg-secondary"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={settings.logoUrl} alt="Logo" className="h-full w-full object-contain p-1" />
                <span className="absolute inset-0 flex items-center justify-center bg-black/50 text-[9px] font-semibold text-white opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100">Cambiar</span>
              </button>
            ) : (
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-md border border-dashed border-border-strong bg-secondary text-muted-foreground">
                <Upload className="h-5 w-5" />
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/svg+xml"
                className="hidden"
                onChange={(e) => void handleLogoUpload(e)}
              />
              <Button type="button" variant="outline" disabled={uploading} onClick={() => fileRef.current?.click()}>
                <Upload className="mr-2 h-4 w-4" />
                {uploading ? "Subiendo…" : settings.logoUrl ? "Cambiar logo" : "Subir logo"}
              </Button>
              {settings.logoUrl && (
                <Button type="button" variant="ghost" onClick={removeLogo} aria-label="Quitar logo">
                  <X className="mr-1 h-4 w-4" /> Quitar
                </Button>
              )}
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="bs-company">Nombre de la empresa</Label>
          <LimitedInput
            id="bs-company"
            limit={PDF_TEXT_LIMITS.companyName}
            wrapperClassName="max-w-md"
            value={settings.companyName}
            onChange={(e) => update("companyName", e.target.value)}
            placeholder="Mi Empresa S.A. de C.V."
            className="max-w-md"
          />
        </div>
        <section className="space-y-3 rounded-xl border border-border p-4" aria-labelledby="bs-contact-labels-title">
          <div>
            <h3 id="bs-contact-labels-title" className="text-sm font-semibold">Etiquetas de tipo de contacto</h3>
            <p className="mt-1 text-xs text-muted-foreground">Nombra los tipos de contacto que manejas, por ejemplo «Exclusiva», «Venta» y «Renta». Son solo etiquetas, cada una con su pipeline: que alguien esté en Prospectos o en Clientes no depende de ellas.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="bs-contact-label-client">Etiqueta del primer tipo</Label>
              <Input
                id="bs-contact-label-client"
                maxLength={50}
                value={settings.contactTypeLabels.cliente}
                onChange={(event) => update("contactTypeLabels", { ...settings.contactTypeLabels, cliente: event.target.value })}
                placeholder="Exclusiva"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bs-contact-label-prospect">Etiqueta del segundo tipo</Label>
              <Input
                id="bs-contact-label-prospect"
                maxLength={50}
                value={settings.contactTypeLabels.prospecto}
                onChange={(event) => update("contactTypeLabels", { ...settings.contactTypeLabels, prospecto: event.target.value })}
                placeholder="Venta"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bs-contact-label-rental">Etiqueta del tercer tipo</Label>
              <Input
                id="bs-contact-label-rental"
                maxLength={50}
                value={settings.contactTypeLabels.renta}
                onChange={(event) => update("contactTypeLabels", { ...settings.contactTypeLabels, renta: event.target.value })}
                placeholder="Renta"
              />
            </div>
          </div>
        </section>
        <div className="space-y-1.5">
          <Label htmlFor="bs-legal-representative">Representante legal</Label>
          <LimitedInput
            id="bs-legal-representative"
            limit={PDF_TEXT_LIMITS.personName}
            wrapperClassName="max-w-md"
            value={settings.legalRepresentativeName}
            onChange={(e) => update("legalRepresentativeName", e.target.value)}
            placeholder="Nombre completo"
            className="max-w-md"
          />
          <p className="text-xs text-muted-foreground">Si no lo escribes, el contrato lo marcará como pendiente.</p>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="bs-rfc">RFC</Label>
            <Input
              id="bs-rfc"
              maxLength={20}
              value={settings.rfc}
              onChange={(e) => update("rfc", e.target.value)}
              placeholder="XAXX010101000"
              className="max-w-xs"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bs-phone">Teléfono</Label>
            <Input
              id="bs-phone"
              maxLength={30}
              value={settings.phone}
              onChange={(e) => update("phone", e.target.value)}
              placeholder="55 1234 5678"
              className="max-w-xs"
            />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="bs-email">Correo electrónico</Label>
            <LimitedInput
              id="bs-email"
              type="email"
              limit={PDF_TEXT_LIMITS.companyEmail}
              wrapperClassName="max-w-md"
              value={settings.email}
              onChange={(e) => update("email", e.target.value)}
              placeholder="ventas@miempresa.com"
              className="max-w-md"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bs-website">Sitio web</Label>
            <LimitedInput
              id="bs-website"
              limit={PDF_TEXT_LIMITS.companyWebsite}
              wrapperClassName="max-w-md"
              value={settings.website}
              onChange={(e) => update("website", e.target.value)}
              placeholder="www.miempresa.com"
              className="max-w-md"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bs-commission">Honorario comercial general (%)</Label>
            <Input
              id="bs-commission"
              type="number"
              min={0}
              max={100}
              step={0.01}
              value={settings.commissionRateBps / 100}
              onChange={(e) => {
                const percent = Number(e.target.value);
                update("commissionRateBps", Number.isFinite(percent) ? Math.round(Math.max(0, Math.min(100, percent)) * 100) : 0);
              }}
              placeholder="4"
              className="max-w-32"
            />
            <p className="text-xs text-muted-foreground">Se usa en las comisiones estimadas de cada cliente que no tenga un honorario propio.</p>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="bs-timezone">Zona horaria del negocio</Label>
          <Input
            id="bs-timezone"
            maxLength={64}
            value={settings.timezone}
            onChange={(e) => update("timezone", e.target.value)}
            placeholder="America/Tijuana"
            className="max-w-md"
          />
          <p className="text-xs text-muted-foreground">Se usa para los días por defecto de agenda, pagos, gastos y reportes. Debe ser un identificador IANA, por ejemplo America/Tijuana.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="bs-usd-mxn-rate">Tipo de cambio de referencia (MXN por 1 USD)</Label>
          <NumberInput
            id="bs-usd-mxn-rate"
            decimals={4}
            min={0.0001}
            max={100000}
            value={settings.usdMxnRate ?? ""}
            onValueChange={(value) => update("usdMxnRate", value === "" ? null : Number(value))}
            placeholder="Ej. 17.25"
            className="max-w-48"
          />
          <p className="text-xs text-muted-foreground">Captura la tasa vigente que quieres usar. El dashboard divide los importes en MXN entre esta tasa; no consulta un servicio externo.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="bs-address">Dirección fiscal</Label>
          <LimitedInput
            id="bs-address"
            limit={PDF_TEXT_LIMITS.companyAddress}
            value={settings.address}
            onChange={(e) => update("address", e.target.value)}
            placeholder="Calle, número, colonia y ciudad"
          />
        </div>

        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {saved && <p role="status" className="text-sm text-success-text">Datos guardados correctamente</p>}
        <Button disabled={saving} onClick={() => void save()}>
          {saving ? "Guardando…" : "Guardar datos de empresa"}
        </Button>
      </CardContent>
    </Card>
  );
}
