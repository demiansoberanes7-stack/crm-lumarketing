"use client";

import { useEffect, useRef, useState } from "react";
import { UserRound } from "lucide-react";
import { CheckRow, SpecialtyPicker, ZonePicker } from "@/components/distribution/advisor-fields";
import { LoadError } from "@/components/load-error";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PUBLIC_FIELD_LABELS } from "@/lib/lead-distribution";
import type { AdvisorProfile } from "@/server/advisor-portal/profile";

const URL = "/api/account/perfil-asesor";
const messageOf = async (response: Response | null, fallback: string) => ((await response?.json().catch(() => null)) as { error?: { message?: string } } | null)?.error?.message ?? fallback;

/** Los datos profesionales de quien abrió la sesión: una sola captura para volantes, enlaces, web y perfil público. */
export function ProfileForm() {
  const [profile, setProfile] = useState<AdvisorProfile | null>(null);
  const [failed, setFailed] = useState(false);
  const [visiting, setVisiting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  async function load() {
    setFailed(false);
    const response = await fetch(URL).catch(() => null);
    if (response?.ok) setProfile(await response.json());
    else if (response?.status === 403) setVisiting(true);
    else setFailed(true);
  }
  useEffect(() => { void load(); }, []);

  if (visiting) return null;
  if (failed) return <LoadError message="No se pudo cargar tu perfil." onRetry={() => void load()} />;
  if (!profile) return <Card><CardContent className="p-5 text-sm text-muted-foreground">Cargando tu perfil…</CardContent></Card>;

  const set = (change: Partial<AdvisorProfile>) => { setSaved(false); setProfile({ ...profile, ...change }); };
  const setOwn = (change: Partial<AdvisorProfile["own"]>) => set({ own: { ...profile.own, ...change } });

  async function upload(photo: File | undefined) {
    if (!photo) return;
    setBusy(true); setError("");
    const body = new FormData();
    body.set("file", photo);
    const response = await fetch(`${URL}/foto`, { method: "POST", body }).catch(() => null);
    setBusy(false);
    if (!response?.ok) return setError(await messageOf(response, "No se pudo subir la foto."));
    const { photoUrl } = await response.json() as { photoUrl: string };
    setProfile((current) => current && { ...current, photoUrl });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!profile || busy) return;
    setBusy(true); setError(""); setSaved(false);
    const { displayName, roleTitle, phone, whatsapp, email, bio, own } = profile;
    const response = await fetch(URL, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ displayName, roleTitle, phone, whatsapp, email, bio, own }) }).catch(() => null);
    setBusy(false);
    if (!response?.ok) return setError(await messageOf(response, "No se pudo guardar tu perfil."));
    setProfile(await response.json());
    setSaved(true);
  }

  const text = (key: "displayName" | "roleTitle" | "phone" | "whatsapp" | "email", label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={`profile-${key}`}>{label}</Label>
      <Input id={`profile-${key}`} value={profile[key]} onChange={(event) => set({ [key]: event.target.value })} {...props} />
    </div>
  );
  return (
    <Card>
      <CardHeader>
        <CardTitle>Mi perfil profesional</CardTitle>
        <CardDescription>Se captura una sola vez: tus volantes, tu enlace del inventario y tu página web nuevos usan estos datos.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-4" data-profile-form>
          <div className="flex items-center gap-4">
            {profile.photoUrl
              // eslint-disable-next-line @next/next/no-img-element -- foto subida por la persona, servida desde MEDIA_DIR
              ? <img src={profile.photoUrl} alt="Tu foto" className="h-20 w-20 rounded-full border object-cover" />
              : <span className="grid h-20 w-20 place-items-center rounded-full border bg-subtle text-text-3"><UserRound className="h-8 w-8" aria-hidden /></span>}
            <Button type="button" variant="outline" disabled={busy} onClick={() => file.current?.click()}>{profile.photoUrl ? "Cambiar foto" : "Subir foto"}</Button>
            <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-label="Foto de perfil" onChange={(event) => { const input = event.currentTarget; void upload(input.files?.[0]).then(() => { input.value = ""; }); }} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {text("displayName", "Nombre", { required: true, maxLength: 120, autoComplete: "name" })}
            {text("roleTitle", "Puesto", { maxLength: 120, placeholder: "Ej. Asesor inmobiliario" })}
            {text("phone", "Teléfono", { type: "tel", maxLength: 64, autoComplete: "tel" })}
            {text("whatsapp", "WhatsApp", { type: "tel", maxLength: 32, placeholder: "10 dígitos" })}
            {text("email", "Correo", { type: "email", maxLength: 255, autoComplete: "email" })}
            <div className="space-y-1.5">
              <Label htmlFor="profile-hours">Horario de atención</Label>
              <Input id="profile-hours" value={profile.own.hours} maxLength={120} placeholder="Ej. Lunes a sábado de 9 a 6" onChange={(event) => setOwn({ hours: event.target.value })} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="profile-bio">Descripción</Label>
            <Textarea id="profile-bio" rows={4} maxLength={2000} value={profile.bio} placeholder="Tu experiencia y cómo ayudas a tus clientes" onChange={(event) => set({ bio: event.target.value })} />
          </div>
          <div className="space-y-2">
            <p className="text-sm font-medium">Especialidades</p>
            <SpecialtyPicker label="Mis especialidades" value={profile.own.specialties} onChange={(specialties) => setOwn({ specialties })} />
          </div>
          <ZonePicker label="Zonas que atiendes" value={profile.own.zones} onChange={(zones) => setOwn({ zones })} />
          <CheckRow label="Disponible para recibir prospectos" help="Quítalo en vacaciones o descansos. No cambia los que ya tienes." checked={profile.own.available} onChange={(available) => setOwn({ available })} />
          <p className="rounded-lg bg-subtle p-3 text-xs leading-relaxed text-text-2">
            {profile.pageEnabled && profile.visible
              ? `Tu perfil sale en la página del inventario con tu nombre${profile.publicFields.length ? ` y: ${profile.publicFields.map((field) => PUBLIC_FIELD_LABELS[field].toLowerCase()).join(", ")}` : ""}.`
              : "Tu perfil no se muestra al público. Administración decide quién sale y qué datos se ven."}
          </p>
          {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
          {saved && <p role="status" className="text-sm text-success-text">Perfil guardado.</p>}
          <Button type="submit" disabled={busy}>{busy ? "Guardando…" : "Guardar perfil"}</Button>
        </form>
      </CardContent>
    </Card>
  );
}
