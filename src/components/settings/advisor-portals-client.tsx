"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { Check, Copy, ExternalLink, Globe2, Link2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useEvents } from "@/components/use-events";
import { advisorCatalogPublicOrigin, advisorPortalPath, advisorPortalSlug } from "@/lib/advisor-portal";

type Member = {
  userId: string;
  name: string;
  email: string;
  role: string;
  portal: {
    slug: string;
    enabled: boolean;
    headline: string;
    subtitle: string;
    description: string;
    photoPath: string | null;
    logoPath: string | null;
    whatsappNumber: string;
    whatsappMessage: string;
    displayName: string | null;
    roleTitle: string | null;
    publicEmail: string | null;
    phone: string | null;
    bio: string | null;
    showProperties: boolean;
    showProducts: boolean;
  } | null;
  config: {
    id: string;
    advisorSlug: string;
    visibilityMode: "public" | "unlisted" | "embed_only";
    selectionMode: "all" | "selected";
    includedPropertyIds: string[];
    excludedPropertyIds: string[];
    featuredPropertyIds: string[];
    manualOrder: string[];
    configVersion: number;
    status: "draft" | "published" | "archived";
  } | null;
  binding: {
    tokenPrefix: string;
    allowedOrigins: string[];
    targetPageUrl: string | null;
    pathnameStrict: boolean;
    expiresAt: string | null;
  } | null;
  assignment: {
    themeId: string;
    themeVersion: number;
    customOverrides: { primaryColor?: string; logoUrl?: string; ctaLabel?: string };
    publishedUrlSlug: string | null;
    isActive: boolean;
  } | null;
};

type Product = { id: string; name: string; tipo: string; estado: string; assignedUserId: string | null };
type Theme = { id: string; themeKey: string; version: number; status: string };

const emptyPortal = (member: Member): NonNullable<Member["portal"]> => ({
  slug: `${advisorPortalSlug(member.name || member.email)}-${member.userId.slice(-6).toLowerCase()}`.slice(0, 80),
  enabled: false,
  headline: "ELEVA TU PATRIMONIO",
  subtitle: "Encuentra tu próxima propiedad con asesoría personalizada.",
  description: "Explora las propiedades disponibles y contáctame para conocer más.",
  photoPath: null,
  logoPath: null,
  whatsappNumber: "",
  whatsappMessage: "Hola, me interesa {producto} ({codigo}).",
  displayName: member.name || member.email,
  roleTitle: "Asesor inmobiliario",
  publicEmail: member.email,
  phone: "",
  bio: "",
  showProperties: true,
  showProducts: false,
});

const emptyConfig = (member: Member) => ({
  id: "",
  advisorSlug: `${advisorPortalSlug(member.name || member.email)}-${member.userId.slice(-6).toLowerCase()}`.slice(0, 80),
  visibilityMode: "public" as const,
  selectionMode: "all" as const,
  includedPropertyIds: [] as string[],
  excludedPropertyIds: [] as string[],
  featuredPropertyIds: [] as string[],
  manualOrder: [] as string[],
  configVersion: 1,
  status: "draft" as const,
});

const ERROR_MESSAGES: Record<string, string> = {
  invalid_embed_token: "El código de vinculación no es válido.",
  embed_revoked: "El vínculo fue revocado o expiró. Genera uno nuevo.",
  catalog_not_found: "El catálogo no existe o no está publicado.",
  origin_not_allowed: "El dominio que carga el catálogo no está autorizado.",
  invalid_target_page_url: "Revisa la URL completa de la página destino.",
  invalid_target_origin: "La URL destino debe estar en un origen autorizado.",
  invalid_theme_manifest: "La carpeta de tema contiene código no permitido.",
  whatsapp_required: "Configura un WhatsApp válido antes de publicar.",
  invalid_site: "Indica un dominio HTTPS válido, solo origen.",
  invalid_member: "El asesor debe pertenecer a este negocio.",
};

function errorMessage(code: string | undefined, fallback: string) {
  return code ? ERROR_MESSAGES[code] ?? fallback : fallback;
}

/** Iguala la forma de un evento SSE con la de una respuesta de error JSON. */
function useCatalogRefresh(onRefresh: () => void) {
  useEvents({ onCatalogPublished: () => onRefresh() });
}

export function AdvisorPortalsClient({ organizationId }: { organizationId: string }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [userId, setUserId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [origin, setOrigin] = useState("");
  const [products, setProducts] = useState<Product[]>([]);
  const [themes, setThemes] = useState<Theme[]>([]);
  const [allowedOriginsText, setAllowedOriginsText] = useState("");
  const [targetPageUrl, setTargetPageUrl] = useState("");
  const [pathnameStrict, setPathnameStrict] = useState(false);
  const [expiresAt, setExpiresAt] = useState("");
  const [embedUrl, setEmbedUrl] = useState("");
  const [embedCode, setEmbedCode] = useState("");
  const [themeId, setThemeId] = useState("");
  const [publishedUrlSlug, setPublishedUrlSlug] = useState("");
  const [primaryColor, setPrimaryColor] = useState("");
  const [themeJson, setThemeJson] = useState("");

  const selected = members.find((member) => member.userId === userId);
  const config = selected?.config ?? (selected ? emptyConfig(selected) : null);

  const load = useCallback(async () => {
    const response = await fetch("/api/settings/advisor-catalog/configs", { cache: "no-store" });
    if (!response.ok) {
      const data = await response.json().catch(() => null) as { error?: { code?: string; message?: string } } | null;
      setError(errorMessage(data?.error?.code, "No se pudo cargar la configuración."));
      return;
    }
    const data = await response.json() as { members: Member[] };
    const normalized = data.members.map((member) => ({
      ...member,
      portal: member.portal ?? emptyPortal(member),
      config: member.config ?? emptyConfig(member),
    }));
    setMembers(normalized);
    const first = normalized[0];
    setUserId((current) => current || first?.userId || "");
    setAllowedOriginsText(first?.binding?.allowedOrigins.join("\n") ?? "");
    setTargetPageUrl(first?.binding?.targetPageUrl ?? "");
    setPathnameStrict(Boolean(first?.binding?.pathnameStrict));
    setThemeId(first?.assignment?.themeId ?? "");
    setPublishedUrlSlug(first?.assignment?.publishedUrlSlug ?? first?.config?.advisorSlug ?? "");
    setPrimaryColor(first?.assignment?.customOverrides?.primaryColor ?? "");
  }, []);

  useEffect(() => {
    setOrigin(window.location.origin);
    void load();
  }, [load]);
  useCatalogRefresh(load);

  useEffect(() => {
    void fetch("/api/catalog?limit=500", { cache: "no-store" })
      .then(async (response) => response.ok ? await response.json() as { products?: Product[] } : null)
      .then((data) => setProducts(Array.isArray(data?.products) ? data.products : []))
      .catch(() => setProducts([]));
    void fetch("/api/settings/advisor-catalog/themes", { cache: "no-store" })
      .then(async (response) => response.ok ? await response.json() as { themes?: Theme[] } : null)
      .then((data) => setThemes(Array.isArray(data?.themes) ? data.themes : []))
      .catch(() => setThemes([]));
  }, []);

  function selectAdvisor(nextId: string) {
    setUserId(nextId);
    const member = members.find((item) => item.userId === nextId);
    setAllowedOriginsText(member?.binding?.allowedOrigins.join("\n") ?? "");
    setTargetPageUrl(member?.binding?.targetPageUrl ?? "");
    setPathnameStrict(Boolean(member?.binding?.pathnameStrict));
    setThemeId(member?.assignment?.themeId ?? "");
    setPublishedUrlSlug(member?.assignment?.publishedUrlSlug ?? member?.config?.advisorSlug ?? "");
    setPrimaryColor(member?.assignment?.customOverrides?.primaryColor ?? "");
    setEmbedCode(""); setEmbedUrl(""); setError(""); setNotice("");
  }

  function updateConfig(patch: Partial<NonNullable<typeof config>>) {
    if (!config) return;
    setMembers((current) => current.map((member) => member.userId === userId
      ? { ...member, config: { ...config, ...patch } as Member["config"] }
      : member));
    setEmbedCode(""); setEmbedUrl("");
  }

  function updatePortal(patch: Partial<NonNullable<Member["portal"]>>) {
    if (!selected?.portal) return;
    setMembers((current) => current.map((member) => member.userId === userId
      ? { ...member, portal: { ...member.portal!, ...patch } }
      : member));
  }

  async function upload(kind: "photo" | "logo", file: File | undefined) {
    if (!file) return;
    setBusy(true); setError("");
    const form = new FormData();
    form.set("kind", kind);
    form.set("file", file);
    const response = await fetch("/api/settings/advisor-portals/media", { method: "POST", body: form }).catch(() => null);
    const data = await response?.json().catch(() => null) as { path?: string; error?: { message?: string } } | null;
    setBusy(false);
    if (!response?.ok || !data?.path) {
      setError(data?.error?.message ?? "No se pudo subir la imagen.");
      return;
    }
    updatePortal(kind === "photo" ? { photoPath: data.path } : { logoPath: data.path });
    setNotice("Imagen cargada. Guarda los cambios para publicarla.");
  }

  const advisorProducts = useMemo(
    () => products.filter((product) => product.assignedUserId === userId).slice(0, 200),
    [products, userId]
  );

  async function saveConfig(statusOverride?: "draft" | "published"): Promise<string | null> {
    if (!selected?.portal || !config) return null;
    setBusy(true); setError(""); setNotice("");
    const response = await fetch("/api/settings/advisor-catalog/configs", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        userId,
        advisorSlug: config.advisorSlug,
        visibilityMode: config.visibilityMode,
        selectionMode: config.selectionMode,
        includedPropertyIds: config.includedPropertyIds,
        excludedPropertyIds: config.excludedPropertyIds,
        featuredPropertyIds: config.featuredPropertyIds,
        manualOrder: config.manualOrder,
        status: statusOverride ?? config.status,
        headline: selected.portal.headline,
        subtitle: selected.portal.subtitle,
        description: selected.portal.description,
        whatsappNumber: selected.portal.whatsappNumber,
        whatsappMessage: selected.portal.whatsappMessage,
        displayName: selected.portal.displayName,
        roleTitle: selected.portal.roleTitle,
        publicEmail: selected.portal.publicEmail,
        phone: selected.portal.phone,
        bio: selected.portal.bio,
        showProperties: selected.portal.showProperties,
        showProducts: selected.portal.showProducts,
        photoPath: selected.portal.photoPath,
        logoPath: selected.portal.logoPath,
      }),
    }).catch(() => null);
    const data = await response?.json().catch(() => null) as { error?: { code?: string; message?: string }; configId?: string } | null;
    setBusy(false);
    if (!response?.ok || !data?.configId) { setError(errorMessage(data?.error?.code, "No se pudo guardar el catálogo.")); return null; }
    setNotice("Catálogo guardado.");
    await load();
    return data.configId;
  }

  async function generateEmbed() {
    if (!config || config.status !== "published") { setError("Publica el catálogo antes de crear el vínculo."); return; }
    if (!await saveConfig()) return;
    setBusy(true); setError(""); setNotice("");
    const response = await fetch("/api/settings/advisor-catalog/embed-bindings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        userId,
        allowedOrigins: allowedOriginsText.split(/[\n,]+/).map((item) => item.trim()).filter(Boolean),
        targetPageUrl: targetPageUrl.trim() || undefined,
        pathnameStrict,
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
      }),
    }).catch(() => null);
    const data = await response?.json().catch(() => null) as {
      error?: { code?: string; message?: string }; embedUrl?: string; snippet?: string; targetPageUrl?: string | null;
    } | null;
    setBusy(false);
    if (!response?.ok || !data?.embedUrl) { setError(errorMessage(data?.error?.code, "No se pudo generar el vínculo.")); return; }
    setEmbedUrl(data.embedUrl);
    setEmbedCode(data.snippet ?? "");
    setTargetPageUrl(data.targetPageUrl ?? "");
    setNotice("Vínculo generado. Copia la URL completa en tu proyecto.");
    await load();
  }

  async function revokeEmbed() {
    setBusy(true); setError(""); setNotice("");
    const response = await fetch("/api/settings/advisor-catalog/embed-bindings", {
      method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ userId }),
    }).catch(() => null);
    setBusy(false);
    if (!response?.ok) { setError("No se pudo revocar el vínculo."); return; }
    setEmbedCode(""); setEmbedUrl(""); setNotice("Vínculo revocado."); await load();
  }

  async function saveTheme() {
    setBusy(true); setError(""); setNotice("");
    let folder: unknown;
    try { folder = JSON.parse(themeJson); }
    catch { setBusy(false); setError("El JSON de la carpeta no es válido."); return; }
    const response = await fetch("/api/settings/advisor-catalog/themes", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(folder),
    }).catch(() => null);
    const data = await response?.json().catch(() => null) as { error?: { code?: string; message?: string }; themeId?: string } | null;
    setBusy(false);
    if (!response?.ok || !data?.themeId) { setError(errorMessage(data?.error?.code, "No se pudo guardar el tema.")); return; }
    setThemeId(data.themeId); setNotice("Tema guardado y versionado.");
    const themesResponse = await fetch("/api/settings/advisor-catalog/themes", { cache: "no-store" });
    if (themesResponse.ok) setThemes(((await themesResponse.json()) as { themes?: Theme[] }).themes ?? []);
  }

  async function publishWebsite() {
    if (!config) return;
    setError(""); setNotice("");
    const configId = await saveConfig("published");
    if (!configId) return;

    let selectedThemeId = themeId;
    if (!selectedThemeId) {
      const standardTheme = themes.find((theme) => theme.themeKey === "asesor-listo" && theme.status === "published");
      selectedThemeId = standardTheme?.id ?? "";
    }
    if (!selectedThemeId) {
      setBusy(true);
      const themeResponse = await fetch("/api/settings/advisor-catalog/themes", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          key: "asesor-listo",
          folderRef: "Diseño profesional incluido en CRM Lumark",
          manifest: {
            version: 1,
            name: "Web profesional para asesor",
            entry: "index.html",
            slots: ["advisor", "branding", "properties", "whatsapp"],
            tokens: { "--brand": "#144e3f", "--ink": "#17211d", "--paper": "#f6f5f0" },
            assets: [],
          },
          css: "*{box-sizing:border-box}body{margin:0;background:#f6f5f0;color:#17211d;font-family:Inter,ui-sans-serif,system-ui,sans-serif}header{padding:clamp(36px,8vw,96px) max(24px,calc((100vw - 1120px)/2));background:linear-gradient(135deg,#123d33,#276b56);color:white}header p{max-width:680px;color:#dce9e2;font-size:1.1rem;line-height:1.7}h1{max-width:800px;margin:12px 0;font-size:clamp(2.4rem,7vw,5rem);line-height:1.02;letter-spacing:-.05em}main{max-width:1120px;margin:auto;padding:48px 24px 80px}.intro{display:flex;align-items:center;justify-content:space-between;gap:24px;padding:28px 0;border-bottom:1px solid #d8ddd8}.intro h2{margin:0;font-size:1.8rem}.intro a,.lumark-property a{display:inline-block;border-radius:999px;background:#144e3f;color:#fff;padding:12px 18px;text-decoration:none;font-weight:700}.inventory h2{margin:48px 0 22px;font-size:2rem}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:20px}.lumark-property{overflow:hidden;border:1px solid #e1e5df;border-radius:20px;background:#fff;padding:16px;box-shadow:0 14px 35px #17211d0d}.lumark-property img{display:block;width:100%;height:210px;object-fit:cover;border-radius:12px}.lumark-property h3{font-size:1.2rem}.lumark-property p{color:#64716a}.lumark-property strong{display:block;margin:14px 0}.lumark-property a{margin-top:8px}@media(max-width:560px){.intro{align-items:flex-start;flex-direction:column}}",
          template: "<header><p>CATÁLOGO PERSONAL · {{advisor_name}}</p><h1>{{headline}}</h1><p>{{subtitle}}</p></header><main><section class=\"intro\"><div><h2>{{advisor_name}}</h2><p>{{description}}</p></div><a href=\"{{contact_url}}\">{{contact_label}}</a></section><section class=\"inventory\"><h2>Propiedades disponibles</h2><div class=\"cards\">{{properties}}</div></section></main>",
        }),
      }).catch(() => null);
      const themeData = await themeResponse?.json().catch(() => null) as { themeId?: string; error?: { code?: string; message?: string } } | null;
      setBusy(false);
      if (!themeResponse?.ok || !themeData?.themeId) {
        setError(errorMessage(themeData?.error?.code, "Se publicó el catálogo, pero no se pudo preparar el diseño automático."));
        return;
      }
      selectedThemeId = themeData.themeId;
      setThemeId(selectedThemeId);
    }

    setBusy(true);
    const urlSlug = advisorPortalSlug(publishedUrlSlug || config.advisorSlug);
    const response = await fetch("/api/settings/advisor-catalog/landing", {
      method: "PUT", headers: { "content-type": "application/json" },
      body: JSON.stringify({
        configId,
        themeId: selectedThemeId,
        customOverrides: primaryColor ? { primaryColor } : {},
        publishedUrlSlug: urlSlug,
        isActive: true,
      }),
    }).catch(() => null);
    const data = await response?.json().catch(() => null) as { error?: { code?: string; message?: string } } | null;
    setBusy(false);
    if (!response?.ok) { setError(errorMessage(data?.error?.code, "No se pudo publicar la web.")); return; }
    setPublishedUrlSlug(urlSlug);
    setNotice("¡Tu web está publicada! Ya puedes copiar y compartir el enlace.");
    await load();
    setPublishedUrlSlug(urlSlug);
    window.location.assign(`${advisorCatalogPublicOrigin(window.location.origin)}/l/${organizationId}--${urlSlug}`);
  }

  async function copy(value: string, message: string) {
    if (!value) return;
    await navigator.clipboard.writeText(value);
    setNotice(message);
  }

  function toggleIncluded(productId: string) {
    if (!config) return;
    const included = config.includedPropertyIds.includes(productId)
      ? config.includedPropertyIds.filter((id) => id !== productId)
      : [...config.includedPropertyIds, productId];
    updateConfig({ selectionMode: "selected", includedPropertyIds: included });
  }

  function toggleFeatured(productId: string) {
    if (!config) return;
    const featured = config.featuredPropertyIds.includes(productId)
      ? config.featuredPropertyIds.filter((id) => id !== productId)
      : [...config.featuredPropertyIds, productId];
    updateConfig({ featuredPropertyIds: featured });
  }

  function moveOrder(productId: string, direction: -1 | 1) {
    if (!config) return;
    const order = [...config.manualOrder];
    const index = order.indexOf(productId);
    const next = index < 0 ? order.length : index + direction;
    if (next < 0 || next >= order.length + (index < 0 ? 1 : 0)) return;
    if (index < 0) order.push(productId);
    else order.splice(index, 1);
    order.splice(next, 0, productId);
    updateConfig({ manualOrder: order });
  }

  if (!selected || !config) return <p className="text-sm text-muted-foreground">{error || "Cargando asesores…"}</p>;
  const portal = selected.portal ?? emptyPortal(selected);
  const publicOrigin = advisorCatalogPublicOrigin(origin);
  const publicUrl = `${publicOrigin}${advisorPortalPath(organizationId, config.advisorSlug)}`;
  const canOpenPublic = config.status === "published" && portal.enabled;
  const connectedUrl = selected.binding?.targetPageUrl ?? "";
  const landingUrl = selected.assignment?.publishedUrlSlug
    ? `${publicOrigin}/l/${organizationId}--${selected.assignment.publishedUrlSlug}`
    : "";
  const publicPreviewUrl = landingUrl || publicUrl;

  return <div className="space-y-5">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div className="max-w-3xl">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-3">PORTALES · CONFIGURACIÓN</p>
        <h2 className="mt-1 text-xl font-semibold">Vinculación de Web</h2>
        <p className="mt-1 text-sm text-text-2">Publica un catálogo por asesor, elige qué inventario mostrar y muéstralo en tu sitio o en una landing con tu diseño.</p>
      </div>
      <Button onClick={() => void saveConfig()} disabled={busy}>{busy ? "Guardando…" : "Guardar cambios"}</Button>
    </header>
    <ol className="grid gap-2 sm:grid-cols-3" aria-label="Pasos para vincular un sitio">
      {[
        { n: "1", title: "Configura catálogo", text: "Marca, inventario y WhatsApp." },
        { n: "2", title: "Autoriza dominios", text: "Orígenes y URL completa de destino." },
        { n: "3", title: "Publica y prueba", text: "Link, landing o iframe." },
      ].map((step) => <li key={step.n} className="flex gap-3 rounded-lg border bg-card p-3">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-tint text-xs font-semibold text-brand-text">{step.n}</span>
        <span><span className="block text-sm font-semibold">{step.title}</span><span className="text-xs text-text-2">{step.text}</span></span>
      </li>)}
    </ol>
    {error && <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">{error}</p>}
    {notice && <p role="status" className="rounded-md border border-success-soft bg-success-tint p-3 text-sm text-success-text">{notice}</p>}

    <Card><CardContent className="flex flex-wrap items-end gap-4 p-4">
      <div className="w-full max-w-md space-y-1"><Label htmlFor="portal-advisor">Asesor que publicará</Label>
        <select id="portal-advisor" value={userId} onChange={(event) => selectAdvisor(event.target.value)} className="h-10 w-full rounded-md border bg-card px-3 text-sm">
          {members.map((member) => <option key={member.userId} value={member.userId}>{member.name || member.email} · {member.role}</option>)}
        </select>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-text-2">
        {config.status === "published" ? <Check className="h-4 w-4 text-success-text" /> : <ShieldCheck className="h-4 w-4 text-text-3" />}
        {config.status === "published" ? "Publicado" : "Borrador"} · v{config.configVersion}
        {selected.binding && <><Link2 className="h-4 w-4 text-success-text" />Dominio vinculado</>}
      </div>
    </CardContent></Card>

    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
      <div className="space-y-4">
        <Card><CardHeader><CardTitle className="text-sm">Página y marca</CardTitle></CardHeader><CardContent className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label htmlFor="portal-slug">URL pública</Label><Input id="portal-slug" value={config.advisorSlug} onChange={(event) => updateConfig({ advisorSlug: advisorPortalSlug(event.target.value) })} /></div>
          <div className="space-y-1"><Label htmlFor="portal-visibility">Visibilidad</Label>
            <select id="portal-visibility" value={config.visibilityMode} onChange={(event) => updateConfig({ visibilityMode: event.target.value as NonNullable<Member["config"]>["visibilityMode"] })} className="h-10 w-full rounded-md border bg-card px-3 text-sm">
              <option value="public">Pública (indexable)</option><option value="unlisted">Oculta (noindex, nofollow)</option><option value="embed_only">Solo vía vínculo autorizado</option>
            </select>
          </div>
          <div className="space-y-1 sm:col-span-2"><Label htmlFor="portal-headline">Título principal</Label><Input id="portal-headline" maxLength={120} value={portal.headline} onChange={(event) => updatePortal({ headline: event.target.value })} /></div>
          <div className="space-y-1 sm:col-span-2"><Label htmlFor="portal-subtitle">Subtítulo</Label><Input id="portal-subtitle" maxLength={240} value={portal.subtitle} onChange={(event) => updatePortal({ subtitle: event.target.value })} /></div>
          <div className="space-y-1 sm:col-span-2"><Label htmlFor="portal-description">Presentación</Label><Textarea id="portal-description" maxLength={1200} rows={3} value={portal.description} onChange={(event) => updatePortal({ description: event.target.value })} /></div>
          <label className="flex items-center gap-2 self-center rounded-md border p-3 text-sm"><input type="checkbox" checked={config.status === "published"} onChange={(event) => updateConfig({ status: event.target.checked ? "published" : "draft" })} /> Publicar catálogo</label>
        </CardContent></Card>

        <Card><CardHeader><CardTitle className="text-sm">Datos del asesor</CardTitle></CardHeader><CardContent className="grid gap-3 sm:grid-cols-2"><Label htmlFor="display-name">Nombre a mostrar</Label><Input id="display-name" value={portal.displayName ?? ""} onChange={(event) => updatePortal({ displayName: event.target.value })} className="h-10 w-full rounded-md border bg-card px-3 text-sm" /><Label htmlFor="role-title">Puesto/Rol</Label><Input id="role-title" value={portal.roleTitle ?? ""} onChange={(event) => updatePortal({ roleTitle: event.target.value })} className="h-10 w-full rounded-md border bg-card px-3 text-sm" /><Label htmlFor="public-email">Correo público</Label><Input id="public-email" type="email" value={portal.publicEmail ?? ""} onChange={(event) => updatePortal({ publicEmail: event.target.value })} className="h-10 w-full rounded-md border bg-card px-3 text-sm" /><Label htmlFor="phone">Teléfono</Label><Input id="phone" type="tel" value={portal.phone ?? ""} onChange={(event) => updatePortal({ phone: event.target.value })} className="h-10 w-full rounded-md border bg-card px-3 text-sm" /><label className="space-y-1 text-sm"><span className="block font-medium">Fotografía</span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => void upload("photo", event.target.files?.[0])} className="block w-full text-xs" /></label><label className="space-y-1 text-sm"><span className="block font-medium">Logotipo</span><input type="file" accept="image/jpeg,image/png" onChange={(event) => void upload("logo", event.target.files?.[0])} className="block w-full text-xs" /></label><div className="sm:col-span-2"><Label htmlFor="bio">Breve biografía</Label><Textarea id="bio" rows={3} value={portal.bio ?? ""} onChange={(event) => updatePortal({ bio: event.target.value })} /></div></CardContent></Card>

        <Card><CardHeader><CardTitle className="text-sm">Selección de inventario</CardTitle></CardHeader><CardContent className="space-y-3">
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2"><input type="radio" checked={config.selectionMode === "all"} onChange={() => updateConfig({ selectionMode: "all" })} /> Todas las propiedades asignadas</label>
            <label className="flex items-center gap-2"><input type="radio" checked={config.selectionMode === "selected"} onChange={() => updateConfig({ selectionMode: "selected" })} /> Solo seleccionadas</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={portal.showProducts} onChange={(event) => updatePortal({ showProducts: event.target.checked })} /> Incluir productos</label>
          </div>
          <div className="max-h-72 space-y-1 overflow-auto rounded-md border p-2">
            {advisorProducts.length === 0 ? <p className="p-2 text-xs text-text-2">No hay propiedades asignadas a este asesor.</p> : advisorProducts.map((product) => (
              <div key={product.id} className="flex flex-wrap items-center gap-2 rounded p-1 text-xs">
                <label className="flex items-center gap-1"><input type="checkbox" checked={config.includedPropertyIds.includes(product.id)} onChange={() => toggleIncluded(product.id)} /> Incluir</label>
                <label className="flex items-center gap-1"><input type="checkbox" checked={config.featuredPropertyIds.includes(product.id)} onChange={() => toggleFeatured(product.id)} /> Destacar</label>
                <span className="min-w-0 flex-1 truncate">{product.name}</span>
                <button type="button" className="rounded border px-2" onClick={() => moveOrder(product.id, -1)} aria-label={`Subir ${product.name}`}>↑</button>
                <button type="button" className="rounded border px-2" onClick={() => moveOrder(product.id, 1)} aria-label={`Bajar ${product.name}`}>↓</button>
              </div>
            ))}
          </div>
          <p className="text-xs text-text-2">Orden manual: {config.manualOrder.length ? config.manualOrder.length : "automático"} elementos. Estado y disponibilidad se respetan siempre.</p>
        </CardContent></Card>

        <Card><CardHeader><CardTitle className="text-sm">Dominios autorizados y página destino</CardTitle></CardHeader><CardContent className="space-y-3">
          <div className="space-y-1"><Label htmlFor="portal-origins">Orígenes permitidos (uno por línea)</Label>
            <Textarea id="portal-origins" rows={3} value={allowedOriginsText} onChange={(event) => setAllowedOriginsText(event.target.value)} placeholder={"https://demiansoberanes7-stack.github.io"} />
            <p className="text-xs text-text-2">Solo protocolo + dominio. Se acepta http para localhost.</p>
          </div>
          <div className="space-y-1"><Label htmlFor="portal-target">URL completa de la página destino</Label>
            <Input id="portal-target" value={targetPageUrl} onChange={(event) => setTargetPageUrl(event.target.value)} placeholder="https://demiansoberanes7-stack.github.io/portafolio-propiedades/propiedades.html" />
            <p className="text-xs text-text-2">Se guarda para “Abrir sitio conectado”. Debe pertenecer a un origen autorizado.</p>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={pathnameStrict} onChange={(event) => setPathnameStrict(event.target.checked)} /> Exigir además la ruta exacta (pathname_strict)</label>
          <div className="space-y-1"><Label htmlFor="portal-expires">Expiración del vínculo (opcional)</Label><Input id="portal-expires" type="datetime-local" value={expiresAt} onChange={(event) => setExpiresAt(event.target.value)} /></div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void generateEmbed()} disabled={busy || config.status !== "published" || !allowedOriginsText.trim()}>Guardar y generar vínculo</Button>
            {selected.binding && <Button variant="outline" className="text-destructive" onClick={() => void revokeEmbed()} disabled={busy}>Revocar vínculo</Button>}
          </div>
          {embedUrl && <div className="space-y-2 rounded-lg border bg-subtle p-3">
            <Label htmlFor="portal-embed-url">URL del catálogo para tu proyecto</Label>
            <Input id="portal-embed-url" readOnly value={embedUrl} className="font-mono text-xs" />
            <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => void copy(embedUrl, "URL copiada.")}><Copy className="mr-2 h-4 w-4" />Copiar URL</Button></div>
          </div>}
          {embedCode && <div className="space-y-2"><Label htmlFor="portal-embed-code">Iframe listo para pegar</Label><Textarea id="portal-embed-code" readOnly rows={4} value={embedCode} className="font-mono text-xs" /><Button variant="outline" onClick={() => void copy(embedCode, "Iframe copiado.")}><Copy className="mr-2 h-4 w-4" />Copiar iframe</Button></div>}
        </CardContent></Card>

        <Card><CardHeader><CardTitle className="text-sm">Tu web del asesor</CardTitle></CardHeader><CardContent className="space-y-4">
          <p className="max-w-2xl text-sm text-text-2">Publica una web lista para compartir con un clic. Usa tus datos, foto y las propiedades seleccionadas arriba; no necesitas preparar código ni una carpeta de diseño.</p>
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Diseño de la web" value={themeId} onChange={(event) => setThemeId(event.target.value)} className="h-10 rounded-md border bg-card px-3 text-sm">
              <option value="">Diseño profesional automático</option>
              {themes.filter((theme) => theme.themeKey !== "asesor-listo").map((theme) => <option key={theme.id} value={theme.id}>{theme.themeKey} · v{theme.version}</option>)}
            </select>
            <Button onClick={() => void publishWebsite()} disabled={busy}>{busy ? "Publicando…" : canOpenPublic ? "Guardar y actualizar web" : "Publicar mi web"}</Button>
          </div>
          {!portal.whatsappNumber.trim() && <p className="text-xs text-text-2">Puedes publicar sin WhatsApp. La web mostrará el correo o teléfono del asesor si están configurados.</p>}
          {landingUrl && <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-subtle p-3"><div className="min-w-0 flex-1"><Label htmlFor="published-advisor-web">URL de tu web</Label><Input id="published-advisor-web" readOnly value={landingUrl} className="mt-1 font-mono text-xs" /></div><Button variant="outline" onClick={() => void copy(landingUrl, "Enlace de la web copiado.")}><Copy className="mr-2 h-4 w-4" />Copiar enlace</Button><a className="inline-flex h-10 items-center rounded-md border px-3 text-sm font-medium" href={landingUrl} target="_blank" rel="noreferrer"><ExternalLink className="mr-2 h-4 w-4" />Abrir web</a></div>}
          <details className="rounded-lg border p-3">
            <summary className="cursor-pointer text-sm font-medium">Personalización avanzada (opcional)</summary>
            <div className="mt-3 space-y-3">
              <div className="grid gap-3 sm:grid-cols-2"><div className="space-y-1"><Label htmlFor="landing-slug">Parte final del enlace</Label><Input id="landing-slug" value={publishedUrlSlug || config.advisorSlug} onChange={(event) => setPublishedUrlSlug(advisorPortalSlug(event.target.value))} /></div><div className="space-y-1"><Label htmlFor="landing-color">Color principal (opcional)</Label><Input id="landing-color" value={primaryColor} onChange={(event) => setPrimaryColor(event.target.value)} placeholder="#0a52cc" /></div></div>
              <div className="flex flex-wrap items-center gap-2"><select aria-label="Diseño guardado" value={themeId} onChange={(event) => setThemeId(event.target.value)} className="h-10 rounded-md border bg-card px-3 text-sm"><option value="">Diseño profesional automático</option>{themes.map((theme) => <option key={theme.id} value={theme.id}>{theme.themeKey} · v{theme.version}</option>)}</select></div>
              <div className="space-y-1"><Label htmlFor="portal-theme-json">Tema personalizado (JSON)</Label><Textarea id="portal-theme-json" rows={5} value={themeJson} onChange={(event) => setThemeJson(event.target.value)} className="font-mono text-xs" placeholder={'{"key":"mi-tema","folderRef":"web CRM","manifest":{"version":1,...},"css":"...","template":"..."}'} /><p className="text-xs text-text-2">Avanzado: solo HTML estático y CSS; no se ejecuta JavaScript.</p></div>
              <Button variant="outline" onClick={() => void saveTheme()} disabled={busy}>Guardar tema personalizado</Button>
            </div>
          </details>
        </CardContent></Card>

        <Card><CardHeader><CardTitle className="text-sm">Prueba la publicación</CardTitle></CardHeader><CardContent className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-xl text-sm text-text-2">Revisa el catálogo público, la landing y la página de tu sitio donde pegaste el iframe.</p>
          <div className="flex flex-wrap gap-2">
            {canOpenPublic
              ? <a className="inline-flex h-10 items-center rounded-md border px-3 text-sm font-medium" href={publicPreviewUrl} target="_blank" rel="noreferrer"><ExternalLink className="mr-2 h-4 w-4" />Vista pública</a>
              : <Button variant="outline" onClick={() => void publishWebsite()} disabled={busy} title={!portal.whatsappNumber.trim() ? "Puedes publicar sin WhatsApp; se usará el correo o teléfono si están configurados." : "Publica el catálogo y abre la web del asesor."}><ExternalLink className="mr-2 h-4 w-4" />{busy ? "Publicando…" : "Publica para ver"}</Button>}
            {landingUrl && <a className="inline-flex h-10 items-center rounded-md border px-3 text-sm font-medium" href={landingUrl} target="_blank" rel="noreferrer"><ExternalLink className="mr-2 h-4 w-4" />Ver landing</a>}
            {connectedUrl && <a className="inline-flex h-10 items-center rounded-md border px-3 text-sm font-medium" href={connectedUrl} target="_blank" rel="noreferrer"><Globe2 className="mr-2 h-4 w-4" />Abrir sitio conectado</a>}
          </div>
        </CardContent></Card>

        <details className="rounded-lg border bg-card p-4">
          <summary className="cursor-pointer text-sm font-semibold">Guía rápida del proyecto portafolio-propiedades</summary>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-text-2">
            <li>Autoriza el origen exacto y guarda la URL completa de <code>propiedades.html</code>.</li>
            <li>Genera el vínculo y copia la URL del catálogo.</li>
            <li>Pega el iframe en <code>propiedades.html</code> del repo <code>portafolio-propiedades</code> y haz push; GitHub Pages reconstruye solo.</li>
            <li>Si cambias dominio, asesor o expira el vínculo, rótalo y actualiza la página.</li>
          </ol>
          <a className="mt-3 inline-flex text-sm font-medium text-primary underline" href="/manuales/vinculacion-web.html" target="_blank" rel="noreferrer">Abrir manual completo</a>
        </details>
      </div>
      <Card className="h-fit overflow-hidden"><CardHeader><CardTitle className="text-sm">Vista previa</CardTitle></CardHeader><CardContent>
        <div className="rounded-xl bg-[#efe9de] p-5 text-[#1b2923]">
          {portal.logoPath && <Image src={`/api/media/public/${organizationId}/${portal.logoPath}`} alt="Logotipo" width={128} height={32} unoptimized className="mb-4 h-8 max-w-32 object-contain" />}
          <div className="flex items-center gap-3">{portal.photoPath && <Image src={`/api/media/public/${organizationId}/${portal.photoPath}`} alt="Foto del asesor" width={56} height={56} unoptimized className="h-14 w-14 rounded-full object-cover" />}<p className="text-xs uppercase tracking-[.2em]">Catálogo personal</p></div>
          <h3 className="mt-5 text-2xl font-semibold">{portal.headline}</h3><p className="mt-2 text-sm">{portal.subtitle}</p><p className="mt-3 text-xs leading-relaxed">{portal.description}</p>
          <div className="mt-5 rounded-lg bg-white/70 p-3 text-xs">{config.selectionMode === "all" ? "Todas las fichas disponibles asignadas" : `${config.includedPropertyIds.length} fichas seleccionadas`}</div>
        </div>
      </CardContent></Card>
    </div>
  </div>;
}
