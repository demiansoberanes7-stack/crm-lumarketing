"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loading } from "@/components/ui/loading";
import { whatsappNumber, type SiteSettings } from "@/lib/global-channel/settings";
import { request } from "./global-channel-request";

type Contact = { whatsapp: string; telefono: string; correo: string; privacidad: string };
type Social = { nombre: string; url: string };

const SUGGESTED = ["Facebook", "Instagram", "TikTok", "YouTube"];
const FIELDS: { key: keyof Contact; label: string; type: string; placeholder: string }[] = [
  { key: "whatsapp", label: "WhatsApp", type: "text", placeholder: "Número a diez dígitos o enlace" },
  { key: "telefono", label: "Teléfono", type: "tel", placeholder: "Para llamadas" },
  { key: "correo", label: "Correo", type: "email", placeholder: "correo@tu-negocio.com" },
  { key: "privacidad", label: "Aviso de privacidad", type: "text", placeholder: "https://…" },
];

function contactOf(settings: SiteSettings): Contact {
  const saved = settings.contacto;
  const digits = whatsappNumber(saved?.whatsapp);
  return {
    whatsapp: digits ? `+${digits}` : saved?.whatsapp ?? "",
    telefono: saved?.telefono ?? "",
    correo: saved?.correo ?? "",
    privacidad: saved?.privacidad ?? "",
  };
}

const socialsOf = (settings: SiteSettings): Social[] =>
  settings.redes ?? SUGGESTED.map((nombre) => ({ nombre, url: "" }));

/** Lo que la web muestra para que la contacten. Se guarda completo con un solo botón. */
export function SiteContactPanel({ channel }: { channel: { id: string; name: string } }) {
  const url = `/api/settings/global-channel/${channel.id}/site`;
  const [contact, setContact] = useState<Contact | null>(null);
  const [socials, setSocials] = useState<Social[]>([]);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void request<{ settings: SiteSettings }>(url).then((result) => {
      if (cancelled) return;
      if ("error" in result) return setError(result.error);
      setContact(contactOf(result.data.settings));
      setSocials(socialsOf(result.data.settings));
    });
    return () => { cancelled = true; };
  }, [url]);

  function editSocial(index: number, change: Partial<Social>) {
    setSaved(false);
    setSocials((current) => current.map((social, i) => (i === index ? { ...social, ...change } : social)));
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setSaved(false);
    setError("");
    const redes = socials.filter((social) => social.nombre.trim() || social.url.trim());
    const result = await request<{ settings: SiteSettings }>(url, {
      method: "PUT",
      body: JSON.stringify({ contacto: contact, redes }),
    });
    setSaving(false);
    if ("error" in result) return setError(result.error);
    setContact(contactOf(result.data.settings));
    setSocials(socialsOf(result.data.settings));
    setSaved(true);
  }

  return (
    <section className="space-y-4 rounded-lg border bg-card p-4" aria-label={`Contacto y redes de ${channel.name}`}>
      <div>
        <h4 className="font-semibold">Contacto y redes de {channel.name}</h4>
        <p className="text-sm text-muted-foreground">
          El WhatsApp se usa en todos los botones de la web y en cada propiedad. Lo que dejes vacío en contacto conserva el dato que la web ya trae.
        </p>
      </div>
      {!contact && !error && <Loading kind="form" rows={4} label="Cargando…" />}
      {contact && (
        <form onSubmit={(event) => void save(event)} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {FIELDS.map((field) => (
              <div key={field.key} className="space-y-1.5">
                <Label htmlFor={`site-${field.key}`}>{field.label}</Label>
                <Input id={`site-${field.key}`} type={field.type} maxLength={1024} placeholder={field.placeholder}
                  value={contact[field.key]}
                  onChange={(event) => { setSaved(false); setContact({ ...contact, [field.key]: event.target.value }); }} />
              </div>
            ))}
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Redes sociales</legend>
            <p className="text-sm text-muted-foreground">Una red sin enlace no aparece en la web.</p>
            {socials.map((social, index) => (
              <div key={index} className="grid grid-cols-[1fr_auto] items-center gap-2 sm:grid-cols-[12rem_1fr_auto]" data-social>
                <Input aria-label={`Nombre de la red ${index + 1}`} maxLength={60} placeholder="Nombre"
                  value={social.nombre} onChange={(event) => editSocial(index, { nombre: event.target.value })} />
                <Input aria-label={`Enlace de ${social.nombre || `la red ${index + 1}`}`} inputMode="url" maxLength={1024}
                  className="col-span-2 row-start-2 sm:col-span-1 sm:row-start-auto" placeholder="https://…"
                  value={social.url} onChange={(event) => editSocial(index, { url: event.target.value })} />
                <Button type="button" size="sm" variant="ghost" aria-label={`Quitar ${social.nombre || `la red ${index + 1}`}`}
                  onClick={() => { setSaved(false); setSocials((current) => current.filter((_, i) => i !== index)); }}>
                  Quitar
                </Button>
              </div>
            ))}
            <Button type="button" size="sm" variant="outline" disabled={socials.length >= 20}
              onClick={() => { setSaved(false); setSocials((current) => [...current, { nombre: "", url: "" }]); }}>
              Agregar red
            </Button>
          </fieldset>
          <Button type="submit" size="sm" disabled={saving}>{saving ? "Guardando…" : "Guardar contacto y redes"}</Button>
          {saved && <p role="status" className="text-sm text-success">Guardado. La web lo muestra en la próxima visita.</p>}
        </form>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </section>
  );
}
