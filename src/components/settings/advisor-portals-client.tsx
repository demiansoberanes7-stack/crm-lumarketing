"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import { Check, Copy, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useEvents } from "@/components/use-events";
import { advisorCatalogPublicOrigin, advisorLandingPath, advisorPortalSlug, isSocialNetworkUrl } from "@/lib/advisor-portal";

type Portal = {
  slug: string;
  enabled: boolean;
  headline: string;
  subtitle: string;
  description: string;
  photoPath: string | null;
  photoUrl: string | null;
  logoPath: string | null;
  logoUrl: string | null;
  whatsappNumber: string;
  whatsappMessage: string;
  displayName: string | null;
  roleTitle: string | null;
  publicEmail: string | null;
  phone: string | null;
  bio: string | null;
  visitAddress: string | null;
  socialLinks: { facebook: string | null; instagram: string | null; tiktok: string | null };
  showProperties: boolean;
  showProducts: boolean;
};

type Member = {
  userId: string;
  name: string;
  email: string;
  role: string;
  portal: Portal | null;
  config: { id: string; advisorSlug: string; status: "draft" | "published" | "archived" } | null;
  assignment: { publishedUrlSlug: string | null } | null;
};

const emptyPortal = (member: Member): Portal => ({
  slug: advisorPortalSlug(member.name || member.email),
  enabled: false,
  headline: "ELEVA TU PATRIMONIO",
  subtitle: "Encuentra tu próxima propiedad con asesoría personalizada.",
  description: "Explora las propiedades disponibles y contáctame para conocer más.",
  photoPath: null,
  photoUrl: null,
  logoPath: null,
  logoUrl: null,
  whatsappNumber: "",
  whatsappMessage: "Hola, me interesa {producto} ({codigo}).",
  displayName: member.name || member.email,
  roleTitle: "Asesor inmobiliario",
  publicEmail: member.email,
  phone: "",
  bio: "",
  visitAddress: "",
  socialLinks: { facebook: "", instagram: "", tiktok: "" },
  showProperties: true,
  showProducts: false,
});

const emptyConfig = (member: Member) => ({
  id: "",
  advisorSlug: advisorPortalSlug(member.name || member.email),
  status: "draft" as const,
});

function apiMessage(data: { error?: { message?: string } } | null, fallback: string) {
  return data?.error?.message || fallback;
}

function SocialLinkWarning({ network, name, value }: { network: "facebook" | "instagram" | "tiktok"; name: string; value: string | null | undefined }) {
  if (!value?.trim() || isSocialNetworkUrl(network, value.trim())) return null;
  return <p role="alert" className="text-xs text-warning-text">Este enlace no es de {name}, así que no se mostrará en la web.</p>;
}

export function AdvisorPortalsClient() {
  const [members, setMembers] = useState<Member[]>([]);
  const [userId, setUserId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [origin, setOrigin] = useState("");

  const selected = members.find((member) => member.userId === userId);
  const config = selected?.config ?? (selected ? emptyConfig(selected) : null);

  const load = useCallback(async () => {
    const response = await fetch("/api/settings/advisor-catalog/configs", { cache: "no-store" }).catch(() => null);
    const data = await response?.json().catch(() => null) as { members?: Member[]; error?: { message?: string } } | null;
    if (!response?.ok || !Array.isArray(data?.members)) {
      setError(apiMessage(data, "No se pudo cargar la configuración de las webs."));
      return;
    }
    const normalized = data.members.map((member) => ({
      ...member,
      portal: member.portal ? {
        ...member.portal,
        socialLinks: member.portal.socialLinks ?? { facebook: null, instagram: null, tiktok: null },
      } : emptyPortal(member),
      config: member.config ?? emptyConfig(member),
    }));
    setMembers(normalized);
    setUserId((current) => current || normalized[0]?.userId || "");
  }, []);

  useEffect(() => {
    setOrigin(window.location.origin);
    void load();
  }, [load]);
  useEvents({ onCatalogPublished: () => void load() });

  function updatePortal(patch: Partial<Portal>) {
    if (!selected) return;
    setMembers((current) => current.map((member) => member.userId === userId
      ? { ...member, portal: { ...(member.portal ?? emptyPortal(member)), ...patch } }
      : member));
  }

  async function upload(kind: "photo" | "logo", file: File | undefined) {
    if (!file) return;
    setBusy(true); setError(""); setNotice("");
    const formData = new FormData();
    const targetUserId = userId;
    formData.set("kind", kind);
    formData.set("userId", targetUserId);
    formData.set("file", file);
    const response = await fetch("/api/settings/advisor-portals/media", { method: "POST", body: formData }).catch(() => null);
    const data = await response?.json().catch(() => null) as { path?: string; url?: string; error?: { message?: string } } | null;
    setBusy(false);
    if (!response?.ok || !data?.path) {
      setError(apiMessage(data, "No se pudo subir la imagen."));
      return;
    }
    setMembers((current) => current.map((member) => member.userId === targetUserId
      ? {
          ...member,
          portal: {
            ...(member.portal ?? emptyPortal(member)),
            ...(kind === "photo"
              ? { photoPath: data.path!, photoUrl: data.url ?? null }
              : { logoPath: data.path!, logoUrl: data.url ?? null }),
          },
        }
      : member));
    setNotice("Imagen cargada. Guarda o publica la web para aplicarla.");
  }

  async function saveConfig(status: "draft" | "published" = config?.status === "published" ? "published" : "draft"): Promise<string | null> {
    if (!selected) return null;
    const portal = selected.portal ?? emptyPortal(selected);
    const advisorSlug = config?.advisorSlug ?? emptyConfig(selected).advisorSlug;
    setBusy(true); setError(""); setNotice("");
    const response = await fetch("/api/settings/advisor-catalog/configs", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        userId,
        advisorSlug,
        visibilityMode: "public",
        selectionMode: "all",
        includedPropertyIds: [],
        excludedPropertyIds: [],
        featuredPropertyIds: [],
        manualOrder: [],
        status,
        headline: portal.headline,
        subtitle: portal.subtitle,
        description: portal.description,
        whatsappNumber: portal.whatsappNumber,
        whatsappMessage: portal.whatsappMessage,
        displayName: portal.displayName,
        roleTitle: portal.roleTitle,
        publicEmail: portal.publicEmail,
        phone: portal.phone,
        bio: portal.bio,
        visitAddress: portal.visitAddress,
        // Una red sin capturar vuelve del servidor como `null`; al guardar se espera texto.
        socialLinks: { facebook: portal.socialLinks.facebook ?? "", instagram: portal.socialLinks.instagram ?? "", tiktok: portal.socialLinks.tiktok ?? "" },
        showProperties: true,
        showProducts: false,
        photoPath: portal.photoPath,
        logoPath: portal.logoPath,
      }),
    }).catch(() => null);
    const data = await response?.json().catch(() => null) as { configId?: string; error?: { message?: string } } | null;
    setBusy(false);
    if (!response?.ok || !data?.configId) {
      setError(apiMessage(data, "No se pudo guardar la web."));
      return null;
    }
    await load();
    return data.configId;
  }

  async function ensureReferenceTheme(): Promise<string | null> {
    const response = await fetch("/api/settings/advisor-catalog/themes?key=crm-web-reference", { cache: "no-store" }).catch(() => null);
    const data = await response?.json().catch(() => null) as { themes?: Array<{ id: string; status: string }> } | null;
    const existing = data?.themes?.find((theme) => theme.status === "published");
    if (response?.ok && existing) return existing.id;

    setBusy(true);
    const created = await fetch("/api/settings/advisor-catalog/themes", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        key: "crm-web-reference",
        folderRef: "CRM · plantilla web de referencia",
        manifest: {
          version: 1,
          name: "Web CRM de referencia",
          entry: "index.html",
          slots: ["advisor", "branding", "properties", "whatsapp"],
          tokens: {},
          assets: ["index.html", "properties.html", "styles.css", "properties.css", "script.js", "properties.js"],
        },
        css: "",
        template: "",
      }),
    }).catch(() => null);
    const createdData = await created?.json().catch(() => null) as { themeId?: string; error?: { message?: string } } | null;
    setBusy(false);
    if (!created?.ok || !createdData?.themeId) {
      setError(apiMessage(createdData, "No se pudo preparar la plantilla web."));
      return null;
    }
    return createdData.themeId;
  }

  async function publishWebsite() {
    if (!selected || !config) return;
    setError(""); setNotice("");
    const configId = await saveConfig("published");
    if (!configId) return;
    const themeId = await ensureReferenceTheme();
    if (!themeId) return;
    const shortNameSlug = advisorPortalSlug(selected.name || selected.email);
    const duplicateName = members.some((member) => member.userId !== selected.userId && advisorPortalSlug(member.name || member.email) === shortNameSlug);
    const ownSlug = `${shortNameSlug.slice(0, 75)}-${selected.userId.slice(-4).toLowerCase()}`;
    setBusy(true);
    const publish = (publishedUrlSlug: string) => fetch("/api/settings/advisor-catalog/landing", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ configId, themeId, customOverrides: {}, publishedUrlSlug, isActive: true }),
    }).catch(() => null);
    let response = await publish(duplicateName ? ownSlug : shortNameSlug);
    // Otra web o un enlace ya compartido usa ese nombre: el suyo lleva una terminación propia.
    if (response?.status === 409 && !duplicateName) response = await publish(ownSlug);
    const data = await response?.json().catch(() => null) as { error?: { message?: string } } | null;
    setBusy(false);
    if (!response?.ok) {
      setError(apiMessage(data, "No se pudo publicar la web."));
      return;
    }
    setNotice("¡Web publicada! El inventario se cargará automáticamente desde el CRM.");
    await load();
  }

  async function copy(value: string) {
    if (!value) return;
    await navigator.clipboard.writeText(value);
    setNotice("Enlace de la web copiado.");
  }

  if (!selected || !config) return <p className="text-sm text-muted-foreground">{error || "Cargando asesores…"}</p>;
  const portal = selected.portal ?? emptyPortal(selected);
  const publicUrl = origin
    ? `${advisorCatalogPublicOrigin(origin)}${advisorLandingPath(selected.assignment?.publishedUrlSlug || config.advisorSlug)}`
    : "";
  const isPublished = config.status === "published" && portal.enabled;

  return <div className="space-y-5">
    <header className="max-w-3xl">
      <p className="kicker">PORTALES · WEB DEL ASESOR</p>
      <h2 className="mt-1 text-xl font-semibold">Crea la web de propiedades</h2>
      <p className="mt-1 text-sm text-text-2">Usa la plantilla de referencia y publica automáticamente todas las propiedades activas del inventario de esta instancia.</p>
    </header>
    {error && <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">{error}</p>}
    {notice && <p role="status" className="rounded-md border border-success-soft bg-success-tint p-3 text-sm text-success-text">{notice}</p>}

    <Card><CardContent className="flex flex-wrap items-end gap-4 p-4">
      <div className="w-full max-w-md space-y-1"><Label htmlFor="portal-advisor">Asesor de la web</Label>
        <select id="portal-advisor" value={userId} onChange={(event) => { setUserId(event.target.value); setError(""); setNotice(""); }} className="h-10 w-full rounded-md border bg-card px-3 text-sm">
          {members.map((member) => <option key={member.userId} value={member.userId}>{member.name || member.email} · {member.role}</option>)}
        </select>
      </div>
      <div className="flex items-center gap-2 text-xs text-text-2">{isPublished && <Check className="h-4 w-4 text-success-text" />}{isPublished ? "Web publicada" : "Lista para publicar"}</div>
    </CardContent></Card>

    <Card><CardHeader><CardTitle className="text-sm">Contenido principal</CardTitle></CardHeader><CardContent className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1 sm:col-span-2"><Label htmlFor="portal-headline">Título principal</Label><Input id="portal-headline" maxLength={120} value={portal.headline} onChange={(event) => updatePortal({ headline: event.target.value })} /></div>
      <div className="space-y-1 sm:col-span-2"><Label htmlFor="portal-subtitle">Subtítulo</Label><Input id="portal-subtitle" maxLength={240} value={portal.subtitle} onChange={(event) => updatePortal({ subtitle: event.target.value })} /></div>
      <div className="space-y-1 sm:col-span-2"><Label htmlFor="portal-description">Presentación</Label><Textarea id="portal-description" maxLength={1200} rows={3} value={portal.description} onChange={(event) => updatePortal({ description: event.target.value })} /></div>
      <p className="text-xs text-text-2 sm:col-span-2">La URL y la lista de propiedades se generan automáticamente; no hay que autorizar dominios ni seleccionar fichas.</p>
    </CardContent></Card>

    <Card><CardHeader><CardTitle className="text-sm">Perfil del asesor</CardTitle></CardHeader><CardContent className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1"><Label htmlFor="display-name">Nombre a mostrar</Label><Input id="display-name" value={portal.displayName ?? ""} onChange={(event) => updatePortal({ displayName: event.target.value })} /></div>
      <div className="space-y-1"><Label htmlFor="role-title">Puesto o rol</Label><Input id="role-title" value={portal.roleTitle ?? ""} onChange={(event) => updatePortal({ roleTitle: event.target.value })} /></div>
      <div className="space-y-1"><Label htmlFor="public-email">Correo público</Label><Input id="public-email" type="email" value={portal.publicEmail ?? ""} onChange={(event) => updatePortal({ publicEmail: event.target.value })} /></div>
      <div className="space-y-1"><Label htmlFor="phone">Teléfono</Label><Input id="phone" type="tel" value={portal.phone ?? ""} onChange={(event) => updatePortal({ phone: event.target.value })} /></div>
      <div className="space-y-1 sm:col-span-2"><Label htmlFor="visit-address">Dirección para “Visítanos”</Label><Input id="visit-address" value={portal.visitAddress ?? ""} maxLength={255} onChange={(event) => updatePortal({ visitAddress: event.target.value })} placeholder="Ciudad, estado o domicilio de atención" /></div>
      <div className="space-y-2 text-sm">
        <span className="block font-medium">Fotografía de {portal.displayName || selected.name}</span>
        {portal.photoUrl ? (
          <Image src={portal.photoUrl} alt={`Fotografía de ${portal.displayName || selected.name}`} width={112} height={112} unoptimized className="h-28 w-28 rounded-lg border object-cover" />
        ) : (
          <div className="grid h-28 w-28 place-items-center rounded-lg border border-dashed bg-subtle px-2 text-center text-xs text-text-3">Sin fotografía cargada</div>
        )}
        <input aria-label="Subir fotografía" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; void upload("photo", file); }} className="block w-full text-xs" />
        {portal.photoPath && <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => updatePortal({ photoPath: null, photoUrl: null })}>Quitar foto de esta web</Button>}
      </div>
      <div className="space-y-2 text-sm">
        <span className="block font-medium">Logotipo de {portal.displayName || selected.name}</span>
        {portal.logoUrl ? (
          <Image src={portal.logoUrl} alt={`Logotipo de ${portal.displayName || selected.name}`} width={160} height={80} unoptimized className="h-20 max-w-40 rounded-lg border bg-white object-contain p-2" />
        ) : (
          <div className="grid h-20 w-40 place-items-center rounded-lg border border-dashed bg-subtle text-xs text-text-3">Sin logotipo cargado</div>
        )}
        <input aria-label="Subir logotipo" type="file" accept="image/jpeg,image/png" disabled={busy} onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; void upload("logo", file); }} className="block w-full text-xs" />
        {portal.logoPath && <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => updatePortal({ logoPath: null, logoUrl: null })}>Quitar logotipo de esta web</Button>}
      </div>
      <div className="space-y-1 sm:col-span-2"><Label htmlFor="bio">Breve biografía</Label><Textarea id="bio" rows={3} value={portal.bio ?? ""} onChange={(event) => updatePortal({ bio: event.target.value })} /></div>
      <div className="sm:col-span-2"><p className="mb-2 text-sm font-medium">Conecta · redes sociales</p><div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1"><Label htmlFor="social-facebook">Facebook</Label><Input id="social-facebook" type="url" value={portal.socialLinks?.facebook ?? ""} onChange={(event) => updatePortal({ socialLinks: { ...portal.socialLinks, facebook: event.target.value } })} placeholder="https://facebook.com/tu-pagina" /><SocialLinkWarning network="facebook" name="Facebook" value={portal.socialLinks?.facebook} /></div>
        <div className="space-y-1"><Label htmlFor="social-instagram">Instagram</Label><Input id="social-instagram" type="url" value={portal.socialLinks?.instagram ?? ""} onChange={(event) => updatePortal({ socialLinks: { ...portal.socialLinks, instagram: event.target.value } })} placeholder="https://instagram.com/tu-cuenta" /><SocialLinkWarning network="instagram" name="Instagram" value={portal.socialLinks?.instagram} /></div>
        <div className="space-y-1"><Label htmlFor="social-tiktok">TikTok</Label><Input id="social-tiktok" type="url" value={portal.socialLinks?.tiktok ?? ""} onChange={(event) => updatePortal({ socialLinks: { ...portal.socialLinks, tiktok: event.target.value } })} placeholder="https://tiktok.com/@tu-cuenta" /><SocialLinkWarning network="tiktok" name="TikTok" value={portal.socialLinks?.tiktok} /></div>
      </div></div>
    </CardContent></Card>

    <Card><CardHeader><CardTitle className="text-sm">Publicar y compartir</CardTitle></CardHeader><CardContent className="space-y-3">
      <p className="text-sm text-text-2">La plantilla usa los cinco archivos de referencia y muestra automáticamente todas las propiedades activas de la instancia.</p>
      {!portal.whatsappNumber.trim() && <p className="text-xs text-text-2">Puedes publicar sin WhatsApp; el botón de WhatsApp usará el teléfono del asesor.</p>}
      <Button onClick={() => void publishWebsite()} disabled={busy}>{busy ? "Publicando…" : isPublished ? "Guardar y actualizar web" : "Publicar mi web"}</Button>
      {isPublished && (publicUrl
        ? <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-subtle p-3"><div className="min-w-0 flex-1"><Label htmlFor="published-advisor-web">URL de la web</Label><Input id="published-advisor-web" readOnly value={publicUrl} className="mt-1 font-mono text-xs" /></div><Button variant="outline" onClick={() => void copy(publicUrl)}><Copy className="mr-2 h-4 w-4" />Copiar enlace</Button><a className="inline-flex h-10 items-center rounded-md border px-3 text-sm font-medium" href={publicUrl} target="_blank" rel="noreferrer"><ExternalLink className="mr-2 h-4 w-4" />Abrir web</a></div>
        : <p role="alert" className="rounded-md border border-warning-soft bg-warning-tint p-3 text-sm text-warning-text">Este negocio aún no tiene una dirección pública configurada.</p>)}
    </CardContent></Card>
  </div>;
}
