"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { Check, Copy, ExternalLink, Globe2, Link2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { advisorPortalPath, advisorPortalSlug, normalizeWebsiteOrigin, type AdvisorPortalInput } from "@/lib/advisor-portal";

type AdvisorPortalSettings = AdvisorPortalInput & { webLinkConfigured?: boolean; webLinkTokenPrefix?: string | null };
type Advisor = { userId: string; name: string; email: string; role: string; portal: AdvisorPortalSettings | null };
const emptyPortal = (member: Advisor): AdvisorPortalInput => ({
  userId: member.userId,
  slug: `${advisorPortalSlug(member.name || member.email)}-${member.userId.slice(-6).toLowerCase()}`,
  enabled: false,
  headline: "ELEVA TU PATRIMONIO",
  subtitle: "Encuentra tu próxima propiedad con asesoría personalizada.",
  description: "Explora las propiedades disponibles y contáctame para conocer más.",
  photoPath: null,
  logoPath: null,
  websiteOrigin: "",
  whatsappNumber: "",
  whatsappMessage: "Hola, me interesa {producto} ({codigo}).",
  showProperties: true,
  showProducts: false,
});

export function AdvisorPortalsClient({ organizationId }: { organizationId: string }) {
  const [advisors, setAdvisors] = useState<Advisor[]>([]);
  const [userId, setUserId] = useState("");
  const [portal, setPortal] = useState<AdvisorPortalSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [origin, setOrigin] = useState("");
  const [embedCode, setEmbedCode] = useState("");
  const [embedUrl, setEmbedUrl] = useState("");
  const selected = advisors.find((member) => member.userId === userId);

  useEffect(() => {
    setOrigin(window.location.origin);
    fetch("/api/settings/advisor-portals").then(async (response) => {
      if (!response.ok) throw new Error("No se pudo cargar el equipo.");
      const data = await response.json() as { members: Advisor[] };
      setAdvisors(data.members);
      if (data.members[0]) {
        setUserId(data.members[0].userId);
        setPortal(data.members[0].portal ?? emptyPortal(data.members[0]));
      }
    }).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "No se pudo cargar la configuración."));
  }, []);

  function selectAdvisor(nextId: string) {
    setUserId(nextId);
    const member = advisors.find((item) => item.userId === nextId);
    setPortal(member ? member.portal ?? emptyPortal(member) : null);
    setEmbedCode("");
    setEmbedUrl("");
    setNotice(""); setError("");
  }

  function update<K extends keyof AdvisorPortalInput>(key: K, value: AdvisorPortalInput[K]) {
    setPortal((current) => current ? { ...current, [key]: value } : current);
    if (key === "websiteOrigin") { setEmbedCode(""); setEmbedUrl(""); }
  }

  async function upload(kind: "photo" | "logo", file: File | undefined) {
    if (!file || !portal) return;
    setBusy(true); setError(""); setNotice("");
    const form = new FormData(); form.set("kind", kind); form.set("file", file);
    const response = await fetch("/api/settings/advisor-portals/media", { method: "POST", body: form }).catch(() => null);
    const data = await response?.json().catch(() => null) as { path?: string; error?: { message?: string } } | null;
    setBusy(false);
    if (!response?.ok || !data?.path) { setError(data?.error?.message ?? "No se pudo subir la imagen."); return; }
    update(kind === "photo" ? "photoPath" : "logoPath", data.path);
    setNotice("Imagen cargada. Guarda la configuración para publicarla.");
  }

  async function save(): Promise<boolean> {
    if (!portal) return false;
    setBusy(true); setError(""); setNotice("");
    const embedSettingsChanged = (selected?.portal?.websiteOrigin ?? "") !== portal.websiteOrigin
      || (selected?.portal?.slug ?? "") !== portal.slug
      || !portal.enabled;
    const response = await fetch("/api/settings/advisor-portals", {
      method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(portal),
    }).catch(() => null);
    const data = await response?.json().catch(() => null) as { error?: { message?: string } } | null;
    setBusy(false);
    if (!response?.ok) { setError(data?.error?.message ?? "No se pudo guardar el catálogo."); return false; }
    const savedPortal = embedSettingsChanged ? { ...portal, webLinkConfigured: false, webLinkTokenPrefix: null } : portal;
    if (embedSettingsChanged) {
      setEmbedCode("");
      setEmbedUrl("");
      setPortal(savedPortal);
    }
    setAdvisors((current) => current.map((member) => member.userId === userId ? { ...member, portal: savedPortal } : member));
    setNotice("Catálogo guardado.");
    return true;
  }

  async function generateEmbedCode() {
    if (!portal || !userId) return;
    setError(""); setNotice(""); setEmbedCode("");
    if (!await save()) return;
    setBusy(true);
    const response = await fetch("/api/settings/advisor-portals/web-link", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId, websiteOrigin: portal.websiteOrigin }),
    }).catch(() => null);
    const data = await response?.json().catch(() => null) as { snippet?: string; embedUrl?: string; tokenPrefix?: string; websiteOrigin?: string; error?: { message?: string } } | null;
    setBusy(false);
    if (!response?.ok || !data?.snippet || !data.embedUrl) { setError(data?.error?.message ?? "No se pudo generar el código de vinculación."); return; }
    setEmbedCode(data.snippet);
    setEmbedUrl(data.embedUrl);
    setPortal((current) => current ? { ...current, websiteOrigin: data.websiteOrigin ?? current.websiteOrigin, webLinkConfigured: true, webLinkTokenPrefix: data.tokenPrefix ?? null } : current);
    setAdvisors((current) => current.map((member) => member.userId === userId && member.portal ? { ...member, portal: { ...member.portal, websiteOrigin: data.websiteOrigin ?? member.portal.websiteOrigin, webLinkConfigured: true, webLinkTokenPrefix: data.tokenPrefix ?? null } } : member));
    setNotice("Código creado. Pégalo en el subdominio autorizado; vuelve a generarlo si necesitas rotar el acceso.");
  }

  async function revokeEmbedCode() {
    if (!userId) return;
    setBusy(true); setError(""); setNotice("");
    const response = await fetch("/api/settings/advisor-portals/web-link", {
      method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ userId }),
    }).catch(() => null);
    setBusy(false);
    if (!response?.ok) { setError("No se pudo revocar el código web."); return; }
    setEmbedCode("");
    setEmbedUrl("");
    setPortal((current) => current ? { ...current, websiteOrigin: "", webLinkConfigured: false, webLinkTokenPrefix: null } : current);
    setAdvisors((current) => current.map((member) => member.userId === userId && member.portal ? { ...member, portal: { ...member.portal, websiteOrigin: "", webLinkConfigured: false, webLinkTokenPrefix: null } } : member));
    setNotice("Código de vinculación revocado.");
  }

  async function copyEmbedCode() {
    if (!embedCode) return;
    await navigator.clipboard.writeText(embedCode);
    setNotice("Código copiado al portapapeles.");
  }

  async function copyEmbedUrl() {
    if (!embedUrl) return;
    await navigator.clipboard.writeText(embedUrl);
    setNotice("URL de integración copiada.");
  }

  async function copyEnvironmentLine() {
    if (!embedUrl) return;
    await navigator.clipboard.writeText(`PUBLIC_ORIGIN=${JSON.stringify(portal?.websiteOrigin ?? "")}\nCRM_CATALOG_EMBED_URL=${JSON.stringify(embedUrl)}`);
    setNotice("PUBLIC_ORIGIN y CRM_CATALOG_EMBED_URL copiadas para .env.");
  }

  if (!portal) return <p className="text-sm text-muted-foreground">{error || "Cargando asesores…"}</p>;
  const displayPath = selected ? advisorPortalPath(organizationId, portal.slug) : "";
  let siteCatalogUrl: string | null = null;
  if (portal.websiteOrigin) {
    try { siteCatalogUrl = new URL("/propiedades.html", normalizeWebsiteOrigin(portal.websiteOrigin)).toString(); }
    catch { siteCatalogUrl = null; }
  }

  return <div className="space-y-5">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div className="max-w-3xl">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-3">PORTALES · CONFIGURACIÓN</p>
        <h2 className="mt-1 text-xl font-semibold">Vinculación de Web</h2>
        <p className="mt-1 text-sm text-text-2">Publica un catálogo por asesor y muéstralo dentro de su sitio. La conexión queda limitada al dominio que autorices.</p>
      </div>
      <Button onClick={() => void save()} disabled={busy}>{busy ? "Guardando…" : "Guardar cambios"}</Button>
    </header>
    <ol className="grid gap-2 sm:grid-cols-3" aria-label="Pasos para vincular un sitio">
      {[
        { n: "1", title: "Configura el catálogo", text: "Asesor, marca, inventario y contacto." },
        { n: "2", title: "Autoriza tu dominio", text: "Usa el origen exacto de la web." },
        { n: "3", title: "Instala y prueba", text: "Copia la URL en tu proyecto y verifica." },
      ].map((step) => <li key={step.n} className="flex gap-3 rounded-lg border bg-card p-3">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-tint text-xs font-semibold text-brand-text">{step.n}</span>
        <span><span className="block text-sm font-semibold">{step.title}</span><span className="text-xs text-text-2">{step.text}</span></span>
      </li>)}
    </ol>
    {error && <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">{error}</p>}
    {notice && <p role="status" className="rounded-md border border-success-soft bg-success-tint p-3 text-sm text-success-text">{notice}</p>}
    {!advisors.length ? <p className="rounded-md border p-4 text-sm">No hay miembros en el equipo.</p> : <>
      <Card><CardContent className="flex flex-wrap items-end justify-between gap-4 p-4">
        <div className="w-full max-w-md space-y-1"><Label htmlFor="portal-advisor">1. Asesor que publicará</Label><select id="portal-advisor" value={userId} onChange={(event) => selectAdvisor(event.target.value)} className="h-10 w-full rounded-md border bg-card px-3 text-sm">{advisors.map((member) => <option key={member.userId} value={member.userId}>{member.name || member.email} · {member.role}</option>)}</select></div>
        <div className="flex items-center gap-2 rounded-md bg-subtle px-3 py-2 text-xs text-text-2">
          {portal.enabled ? <Check className="h-4 w-4 text-success-text" /> : <ShieldCheck className="h-4 w-4 text-text-3" />}
          {portal.enabled ? "Catálogo publicado" : "Catálogo en borrador"}
          {portal.webLinkConfigured && <><span aria-hidden>·</span><Link2 className="h-4 w-4 text-success-text" />Dominio vinculado</>}
        </div>
      </CardContent></Card>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          <Card><CardHeader><CardTitle className="text-sm">2. Página y marca del asesor</CardTitle></CardHeader><CardContent className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1"><Label htmlFor="portal-slug">URL pública</Label><Input id="portal-slug" value={portal.slug} onChange={(event) => update("slug", advisorPortalSlug(event.target.value))} /><p className="text-xs text-text-2">Un enlace corto, sin espacios ni acentos.</p></div>
            <label className="flex items-center gap-2 self-center rounded-md border p-3 text-sm"><input type="checkbox" checked={portal.enabled} onChange={(event) => update("enabled", event.target.checked)} /> Publicar catálogo del asesor</label>
            <div className="space-y-1 sm:col-span-2"><Label htmlFor="portal-headline">Título principal</Label><Input id="portal-headline" maxLength={120} value={portal.headline} onChange={(event) => update("headline", event.target.value)} /></div>
            <div className="space-y-1 sm:col-span-2"><Label htmlFor="portal-subtitle">Subtítulo</Label><Input id="portal-subtitle" maxLength={240} value={portal.subtitle} onChange={(event) => update("subtitle", event.target.value)} /></div>
            <div className="space-y-1 sm:col-span-2"><Label htmlFor="portal-description">Presentación</Label><Textarea id="portal-description" maxLength={1200} rows={3} value={portal.description} onChange={(event) => update("description", event.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="portal-photo">Foto del asesor</Label><Input id="portal-photo" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => void upload("photo", event.target.files?.[0])} /></div>
            <div className="space-y-1"><Label htmlFor="portal-logo">Logotipo</Label><Input id="portal-logo" type="file" accept="image/png,image/jpeg" onChange={(event) => void upload("logo", event.target.files?.[0])} /></div>
          </CardContent></Card>
          <Card><CardHeader><CardTitle className="text-sm">3. Inventario y contacto</CardTitle></CardHeader><CardContent className="grid gap-3 sm:grid-cols-2">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={portal.showProperties} onChange={(event) => update("showProperties", event.target.checked)} /> Mostrar propiedades asignadas</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={portal.showProducts} onChange={(event) => update("showProducts", event.target.checked)} /> Mostrar productos asignados</label>
            <div className="space-y-1"><Label htmlFor="portal-whatsapp">WhatsApp (incluye país)</Label><Input id="portal-whatsapp" inputMode="tel" placeholder="52 664 123 4567" value={portal.whatsappNumber} onChange={(event) => update("whatsappNumber", event.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="portal-wa-message">Mensaje inicial</Label><Input id="portal-wa-message" maxLength={300} value={portal.whatsappMessage} onChange={(event) => update("whatsappMessage", event.target.value)} /></div>
            <p className="text-xs text-muted-foreground sm:col-span-2">Puedes usar <code>{"{producto}"}</code> y <code>{"{codigo}"}</code> en el mensaje.</p>
          </CardContent></Card>
          <Card><CardHeader><CardTitle className="text-sm">4. Autoriza el dominio de tu sitio</CardTitle></CardHeader><CardContent className="space-y-3">
            <div className="space-y-1"><Label htmlFor="portal-origin">Dominio público exacto</Label><Input id="portal-origin" type="url" inputMode="url" placeholder="https://www.grupo-eleva.mx" value={portal.websiteOrigin} onChange={(event) => update("websiteOrigin", event.target.value)} /><p className="text-xs text-text-2">Solo origen: protocolo + dominio. Sin /propiedades.html, ruta, query o barra final. Debe coincidir con el sitio que contiene el catálogo.</p></div>
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={() => void generateEmbedCode()} disabled={busy || !portal.enabled || !portal.websiteOrigin.trim()}>{busy ? "Guardando y preparando…" : portal.webLinkConfigured ? "Rotar vínculo" : "Guardar y generar vínculo"}</Button>
              {portal.webLinkConfigured && <Button variant="outline" className="text-destructive" onClick={() => void revokeEmbedCode()} disabled={busy}>Revocar vínculo</Button>}
            </div>
            {!portal.enabled && <p className="text-xs text-warning-text">Publica el catálogo antes de crear su vínculo.</p>}
            {portal.webLinkConfigured && !embedCode && <p className="text-xs text-text-2">Vínculo activo ({portal.webLinkTokenPrefix}…). El código completo solo se muestra al crearlo. Para recuperarlo, rótalo; el anterior deja de funcionar.</p>}
            {embedUrl && <div className="space-y-2 rounded-lg border bg-subtle p-3">
              <Label htmlFor="portal-embed-url">URL del catálogo para tu proyecto</Label>
              <Input id="portal-embed-url" readOnly value={embedUrl} className="font-mono text-xs" />
              <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => void copyEmbedUrl()}><Copy className="mr-2 h-4 w-4" />Copiar URL</Button><Button variant="outline" onClick={() => void copyEnvironmentLine()}><Copy className="mr-2 h-4 w-4" />Copiar variable .env</Button></div>
              <p className="text-xs text-text-2">Esta URL incluye un código público de solo lectura, ligado al dominio autorizado. No es una contraseña de tu cuenta.</p>
            </div>}
            {embedCode && <div className="space-y-2"><Label htmlFor="portal-embed-code">Iframe listo para pegar en cualquier página</Label><Textarea id="portal-embed-code" readOnly rows={4} value={embedCode} className="font-mono text-xs" /><Button variant="outline" onClick={() => void copyEmbedCode()}><Copy className="mr-2 h-4 w-4" />Copiar iframe</Button></div>}
          </CardContent></Card>
          <Card><CardHeader><CardTitle className="text-sm">5. Prueba la publicación</CardTitle></CardHeader><CardContent className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-xl text-sm text-text-2">Revisa primero el catálogo público; después abre la página de propiedades de tu sitio para comprobar el iframe completo.</p>
            <div className="flex flex-wrap gap-2">
              {portal.enabled && <a className="inline-flex h-10 items-center rounded-md border px-3 text-sm font-medium" href={`${origin}${displayPath}`} target="_blank" rel="noreferrer"><ExternalLink className="mr-2 h-4 w-4" />Vista pública</a>}
              {siteCatalogUrl && <a className="inline-flex h-10 items-center rounded-md border px-3 text-sm font-medium" href={siteCatalogUrl} target="_blank" rel="noreferrer"><Globe2 className="mr-2 h-4 w-4" />Abrir sitio conectado</a>}
            </div>
          </CardContent></Card>
          <details className="rounded-lg border bg-card p-4">
            <summary className="cursor-pointer text-sm font-semibold">Guía rápida: proyecto local «sitio propieedades»</summary>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-text-2">
              <li>Genera el vínculo y copia <code>CRM_CATALOG_EMBED_URL</code>.</li>
              <li>En el servidor del proyecto, añade esa línea a su archivo <code>.env</code> (no al JavaScript del navegador).</li>
              <li>Configura <code>PUBLIC_ORIGIN</code> con exactamente el dominio que autorizaste arriba.</li>
              <li>Reinicia Node y abre <code>/propiedades.html</code>. La página usa el catálogo de CRM; si la variable no está configurada, conserva Door como respaldo.</li>
              <li>Al cambiar de dominio, asesor o página, revoca/rota el vínculo desde aquí y actualiza la variable.</li>
            </ol>
            <a className="mt-3 inline-flex text-sm font-medium text-primary underline" href="/manuales/vinculacion-web.html" target="_blank" rel="noreferrer">Abrir manual completo</a>
          </details>
        </div>
        <Card className="h-fit overflow-hidden"><CardHeader><CardTitle className="text-sm">Vista previa</CardTitle></CardHeader><CardContent>
          <div className="rounded-xl bg-[#efe9de] p-5 text-[#1b2923]">
            {portal.logoPath && <Image src={`/api/media/public/${organizationId}/${portal.logoPath}`} alt="Logotipo" width={128} height={32} unoptimized className="mb-4 h-8 max-w-32 object-contain" />}
            <div className="flex items-center gap-3">{portal.photoPath && <Image src={`/api/media/public/${organizationId}/${portal.photoPath}`} alt="Foto del asesor" width={56} height={56} unoptimized className="h-14 w-14 rounded-full object-cover" />}<p className="text-xs uppercase tracking-[.2em]">Catálogo personal</p></div>
            <h3 className="mt-5 text-2xl font-semibold">{portal.headline}</h3><p className="mt-2 text-sm">{portal.subtitle}</p><p className="mt-3 text-xs leading-relaxed">{portal.description}</p>
            <div className="mt-5 rounded-lg bg-white/70 p-3 text-xs">El inventario público se carga desde las fichas asignadas a este asesor.</div>
          </div>
        </CardContent></Card>
      </div>
    </>}
  </div>;
}
