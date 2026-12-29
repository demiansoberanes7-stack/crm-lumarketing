"use client";

import { useMemo, useState } from "react";
import { ImagePlus, Trash2 } from "lucide-react";
import { FlyerEditorShell, FlyerField, request, useFlyerActions } from "@/components/catalog/flyer-editor-shell";
import { FlyerLayoutPicker } from "@/components/catalog/flyer-layout-picker";
import { FlyerLogoField } from "@/components/catalog/flyer-logo-field";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { FREE_FLYER_DEFAULT, FREE_FLYER_LIMITS, FREE_FLYER_NAME_MAX, freeFlyerLogo, type FreeFlyer, type SavedFreeFlyer } from "@/lib/flyer/free";
import { freeArt } from "@/lib/flyer/layout";
import { FLYER_MAX_FEATURES, FLYERS_PER_SHEET } from "@/lib/flyer/model";
import type { FlyerLogo } from "@/lib/flyer/pen";
import { whatsappLink } from "@/lib/whatsapp-link";

type TextKey = Exclude<keyof typeof FREE_FLYER_LIMITS, "spec">;
type ColorKey = "c1" | "c2" | "background" | "ink";

export const freeFlyerPhotoUrl = (id: string) => `/api/volantes/photos/${id}`;

/** `initial` null abre un volante nuevo. */
export function FreeFlyerEditor({ initial, business, onSaved, onClose }: {
  initial: SavedFreeFlyer | null;
  business: { name: string; logo: FlyerLogo | null };
  onSaved: (flyer: SavedFreeFlyer) => void;
  onClose: () => void;
}) {
  const [id, setId] = useState(initial?.id ?? null);
  const [name, setName] = useState(initial?.name ?? "");
  const [designs, setDesigns] = useState<FreeFlyer[]>(() => initial?.designs ?? Array.from({ length: FLYERS_PER_SHEET }, () => ({ ...FREE_FLYER_DEFAULT, logo: "auto", brand: business.name.slice(0, FREE_FLYER_LIMITS.brand) || FREE_FLYER_DEFAULT.brand })));
  const [selected, setSelected] = useState(0);
  // Una hoja guardada con volantes distintos no debe igualarse al primer cambio.
  const [sync, setSync] = useState(() => designs.every((design) => JSON.stringify(design) === JSON.stringify(designs[0])));
  const [dirty, setDirty] = useState(false);
  const actions = useFlyerActions();
  const { busy, run, setNotice } = actions;
  const arts = useMemo(() => designs.map((item) => freeArt(item, business.logo)), [designs, business.logo]);
  const design = designs[selected]!;

  function change(patch: (design: FreeFlyer) => Partial<FreeFlyer>) {
    setDesigns((previous) => previous.map((item, index) => sync || index === selected ? { ...item, ...patch(item) } : item));
    setDirty(true); setNotice("");
  }

  async function save() {
    const body = { name: name.trim() || design.title.trim() || "Volante sin nombre", designs };
    const { flyer } = await request<{ flyer: SavedFreeFlyer }>(id ? `/api/volantes/${id}` : "/api/volantes", id ? "PUT" : "POST", body);
    setId(flyer.id); setName(flyer.name); setDirty(false);
    onSaved(flyer);
    return "Volante guardado.";
  }

  function upload(file: File | undefined) {
    if (!file) return;
    void run(async () => {
      const form = new FormData();
      form.set("file", file);
      const { id: photo } = await request<{ id: string }>("/api/volantes/photos", "POST", form);
      change(() => ({ photo }));
      return "Foto agregada.";
    });
  }

  const field = (key: TextKey, label: string, options: { placeholder?: string; inputMode?: "decimal" | "tel" | "email"; rows?: number; hint?: string } = {}) =>
    <FlyerField id={`flyer-${key}`} label={label} value={design[key]} max={FREE_FLYER_LIMITS[key]} disabled={busy} onChange={(value) => change(() => ({ [key]: value }))} {...options} />;
  const color = (key: ColorKey, label: string) => <div className="space-y-1"><Label htmlFor={`flyer-${key}`} className="text-xs">{label}</Label>
    <input id={`flyer-${key}`} type="color" value={design[key]} onChange={(event) => { const { value } = event.target; change(() => ({ [key]: value })); }} disabled={busy} className="h-9 w-full cursor-pointer rounded-md border border-input bg-background p-1" /></div>;
  const spec = (index: number, key: "label" | "value", title: string) =>
    <FlyerField id={`flyer-spec-${index}-${key}`} label={title} value={design.specs[index]?.[key] ?? ""} max={FREE_FLYER_LIMITS.spec} disabled={busy}
      onChange={(value) => change((item) => ({ specs: item.specs.map((entry, at) => at === index ? { ...entry, [key]: value } : entry) }))} />;
  const heading = "form-dialog-section-title border-b pb-1 !text-sm";
  const fields = "grid grid-cols-2 gap-3";

  return <FlyerEditorShell
    title={id ? "Editar volante" : "Crear volante"} subtitle="Diseño libre · 4 volantes por hoja carta"
    arts={arts} selected={selected} onSelect={setSelected} photoUrl={freeFlyerPhotoUrl}
    actions={actions} dirty={dirty} onSave={save} pdf={{ url: "/api/volantes/pdf", body: () => ({ designs }) }} onClose={onClose}
  >
    <section className="space-y-3">
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5" checked={sync} onChange={(event) => setSync(event.target.checked)} /><span>Replicar cambios en los 4<span className="block text-xs text-muted-foreground">Quítalo para que cada volante de la hoja sea distinto.</span></span></label>
      <FlyerField id="flyer-name" label="Nombre para encontrarlo (no se imprime)" value={name} max={FREE_FLYER_NAME_MAX} placeholder="Ej. Promoción de enero" disabled={busy} onChange={(value) => { setName(value); setDirty(true); }} />
    </section>
    <FlyerLayoutPicker art={arts[selected]!} photoUrl={freeFlyerPhotoUrl} disabled={busy} onChange={(layout) => change(() => ({ layout }))} />
    <section className="space-y-3">
      <h3 className={heading}>Marca y colores</h3>
      <div className={fields}>
        <FlyerLogoField value={freeFlyerLogo(design)} businessLogo={business.logo} busy={busy} run={run} onChange={(logo) => change(() => ({ logo }))} />
        {field("brand", "Marca", { hint: arts[selected]!.logo ? "Sale si quitas el logo." : undefined })}{field("tag", "Leyenda (pastilla)")}
        {color("c1", "Color principal")}{color("c2", "Color de acento")}{color("background", "Color de fondo")}{color("ink", "Color de los textos")}
      </div>
    </section>
    <section className="space-y-3">
      <h3 className={heading}>Foto</h3>
      <div className="flex items-center gap-3">
        {design.photo && <>
          {/* eslint-disable-next-line @next/next/no-img-element -- foto privada servida con sesión; el optimizador no la puede leer. */}
          <img src={freeFlyerPhotoUrl(design.photo)} alt="Foto del volante" className="h-16 w-24 rounded-md border object-cover" />
        </>}
        <label className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-border-strong px-4 text-sm font-semibold focus-within:ring-2 focus-within:ring-ring ${busy ? "pointer-events-none opacity-50" : "hover:border-foreground"}`}>
          <ImagePlus className="h-4 w-4" /> {design.photo ? "Cambiar foto" : "Subir foto"}
          <input id="flyer-photo" type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy} onChange={(event) => { upload(event.target.files?.[0]); event.target.value = ""; }} />
        </label>
        {design.photo && <Button size="sm" variant="ghost" onClick={() => change(() => ({ photo: null }))} disabled={busy}><Trash2 className="h-3.5 w-3.5" /> Quitar</Button>}
      </div>
      <p className="text-xs text-muted-foreground">Una foto por volante. Sin foto, el texto usa ese espacio.</p>
    </section>
    <section className="space-y-3">
      <h3 className={heading}>Contenido</h3>
      <div className={fields}>
        {field("status", "Cinta sobre la foto", { placeholder: "Nuevo, Oferta, Evento" })}{field("title", "Título")}
        <div className="col-span-full">{field("loc", "Línea bajo el título", { placeholder: "Lugar, fecha u horario" })}</div>
        {field("pl", "Etiqueta de la barra", { placeholder: "Precio" })}{field("price", "Precio o frase", { placeholder: "1500, Gratis, 2x1", hint: "Vacío: no se muestra la barra." })}
        {field("cur", "Moneda", { placeholder: "MXN" })}{field("fin", "Texto a la derecha")}
        {field("feat", "Lista de puntos", { rows: 4, hint: `Uno por línea, máximo ${FLYER_MAX_FEATURES}.` })}
        {field("info", "Descripción", { rows: 4, hint: "Los emojis no se imprimen." })}
      </div>
    </section>
    <section className="space-y-3">
      <h3 className={heading}>Recuadro de datos</h3>
      <p className="text-xs text-muted-foreground">Hasta 6 datos con el nombre que quieras, por ejemplo Duración: 2 horas. Los vacíos no se imprimen.</p>
      {design.specs.map((_, index) => <div key={index} className={fields}>{spec(index, "label", `Nombre ${index + 1}`)}{spec(index, "value", `Dato ${index + 1}`)}</div>)}
    </section>
    <section className="space-y-3">
      <h3 className={heading}>Contacto y QR</h3>
      <div className={fields}>
        {field("lbl", "Etiqueta", { placeholder: "Informes" })}{field("adv", "Nombre")}
        {field("tel", "WhatsApp", { inputMode: "tel", placeholder: "10 dígitos" })}{field("email", "Correo o página", { inputMode: "email" })}
        {field("qrt", "Texto bajo el QR", { placeholder: "Escríbenos" })}
      </div>
      <p className="text-xs text-muted-foreground">{whatsappLink(design.tel) ? `El QR abre el WhatsApp ${whatsappLink(design.tel).replace("https://wa.me/", "+")}.` : "Escribe un número de 10 dígitos para que aparezca el QR."}</p>
    </section>
  </FlyerEditorShell>;
}
