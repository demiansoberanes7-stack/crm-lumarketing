"use client";

import { useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { NumberInput } from "@/components/ui/number-input";
import { SUBMISSION_KINDS, SUBMISSION_MAX_PHOTOS, SUBMISSION_OPERATIONS } from "@/lib/property-submission";
import styles from "../inventory.module.css";

type Photo = { id: string; blob: Blob; url: string };
type Errors = Record<string, string>;

/** Reduce la foto en el teléfono: sube rápido y no lleva la ubicación que guarda la cámara. */
async function shrink(file: File): Promise<Blob | null> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 1920 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d")!;
    // Un JPG no tiene transparencia: sin este fondo, un logo queda sobre negro.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function PublishForm({ slug, businessName, homePath }: { slug: string; businessName: string; homePath: string }) {
  const [price, setPrice] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [reading, setReading] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<{ rejectedPhotos: number } | null>(null);
  const requestId = useRef("");
  const form = useRef<HTMLFormElement>(null);

  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    setReading(true);
    setProblem("");
    const room = SUBMISSION_MAX_PHOTOS - photos.length;
    const added: Photo[] = [];
    let unreadable = 0;
    for (const file of Array.from(files).slice(0, room)) {
      const blob = await shrink(file);
      if (blob) added.push({ id: crypto.randomUUID(), blob, url: URL.createObjectURL(blob) });
      else unreadable++;
    }
    setPhotos((current) => [...current, ...added]);
    setReading(false);
    if (files.length > room) setProblem(`Puedes mandar hasta ${SUBMISSION_MAX_PHOTOS} fotos.`);
    else if (unreadable) setProblem(unreadable === 1 ? "Una foto no se pudo leer. Prueba con JPG o PNG." : `${unreadable} fotos no se pudieron leer. Prueba con JPG o PNG.`);
  }

  function removePhoto(id: string) {
    setPhotos((current) => current.filter((photo) => {
      if (photo.id === id) URL.revokeObjectURL(photo.url);
      return photo.id !== id;
    }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending || reading) return;
    // El mismo número mientras no se logre: reintentar no la manda dos veces.
    requestId.current ||= crypto.randomUUID();
    const body = new FormData(event.currentTarget);
    body.set("price", price);
    body.set("requestId", requestId.current);
    body.delete("photos");
    photos.forEach((photo, index) => body.append("photos", photo.blob, `foto-${index + 1}.jpg`));
    setSending(true);
    setProblem("");
    setErrors({});
    const response = await fetch(`/api/public/inventario/${encodeURIComponent(slug)}/propiedades`, { method: "POST", body }).catch(() => null);
    const data = await response?.json().catch(() => null) as { rejectedPhotos?: number; error?: { message?: string; fields?: Errors } } | null;
    setSending(false);
    if (response?.ok) {
      setSent({ rejectedPhotos: data?.rejectedPhotos ?? 0 });
      window.scrollTo({ top: 0 });
      return;
    }
    const fields = data?.error?.fields ?? {};
    setErrors(fields);
    setProblem(data?.error?.message ?? "No se pudo enviar. Revisa tu conexión e inténtalo de nuevo; no perdiste lo que escribiste.");
    const first = Object.keys(fields)[0];
    if (first) requestAnimationFrame(() => (form.current?.elements.namedItem(first) as HTMLElement | null)?.focus?.());
  }

  if (sent) {
    return (
      <div className={styles.group} role="status">
        <h1>Recibimos tu propiedad</h1>
        <p>{businessName} la revisará antes de publicarla. Si hace falta algo, te llaman o te escriben al teléfono que dejaste.</p>
        {sent.rejectedPhotos > 0 && <p>{sent.rejectedPhotos === 1 ? "Una foto no se pudo guardar." : `${sent.rejectedPhotos} fotos no se pudieron guardar.`} Te las pueden pedir después.</p>}
        <p><Link href={homePath} className={styles.back}>Ver las propiedades</Link></p>
      </div>
    );
  }

  const field = (name: string, label: string, control: (props: { name: string; "aria-invalid"?: true; "aria-describedby"?: string }) => ReactNode, wide = false, hint = "") => (
    <label className={`${styles.field} ${wide ? styles.wide : ""}`}>
      {label} {hint && <span className={styles.hint}>{hint}</span>}
      {control({ name, ...(errors[name] ? { "aria-invalid": true as const, "aria-describedby": `error-${name}` } : {}) })}
      {errors[name] && <span id={`error-${name}`} className={styles.error}>{errors[name]}</span>}
    </label>
  );
  return (
    <form
      ref={form}
      noValidate
      onSubmit={(event) => void submit(event)}
      onChange={(event) => {
        // Al corregir un dato, su aviso se quita sin esperar otro envío.
        const { name } = event.target as unknown as HTMLInputElement;
        if (errors[name]) setErrors(({ [name]: _fixed, ...rest }) => rest);
      }}
    >
      <h1>Publica tu propiedad</h1>
      <p>Mándanos los datos y las fotos. {businessName} la revisa antes de que aparezca en la página.</p>

      <section className={styles.group}>
        <h2>La propiedad</h2>
        <div className={styles.fields}>
          {field("kind", "¿Qué es?", (props) => <select {...props} defaultValue=""><option value="" disabled>Elige</option>{SUBMISSION_KINDS.map((kind) => <option key={kind}>{kind}</option>)}</select>)}
          {field("operation", "¿Venta o renta?", (props) => <select {...props} defaultValue=""><option value="" disabled>Elige</option>{SUBMISSION_OPERATIONS.map((operation) => <option key={operation}>{operation}</option>)}</select>)}
          {field("price", "Precio", (props) => <NumberInput {...props} value={price} onValueChange={setPrice} min={0} placeholder="1,200,000.00" />)}
          {field("currency", "Moneda", (props) => <select {...props} defaultValue="MXN"><option value="MXN">Pesos</option><option value="USD">Dólares</option></select>)}
          {field("city", "Ciudad", (props) => <input {...props} maxLength={80} autoComplete="address-level2" />)}
          {field("neighborhood", "Colonia", (props) => <input {...props} maxLength={120} placeholder="Opcional" />)}
          {field("street", "Calle y número", (props) => <input {...props} maxLength={160} autoComplete="street-address" placeholder="Opcional" />, true, "(no se publica)")}
          {field("mapsUrl", "Enlace de Google Maps", (props) => <input {...props} type="url" inputMode="url" maxLength={1000} autoComplete="off" placeholder="Opcional. Pega el enlace de la ubicación" />, true, "(no se publica)")}
          {field("bedrooms", "Recámaras", (props) => <input {...props} inputMode="numeric" maxLength={3} placeholder="Opcional" />)}
          {field("bathrooms", "Baños", (props) => <input {...props} inputMode="decimal" maxLength={5} placeholder="Opcional" />)}
          {field("parking", "Autos", (props) => <input {...props} inputMode="numeric" maxLength={3} placeholder="Opcional" />)}
          {field("built", "Construcción m²", (props) => <input {...props} inputMode="decimal" maxLength={11} placeholder="Opcional" />)}
          {field("land", "Terreno m²", (props) => <input {...props} inputMode="decimal" maxLength={11} placeholder="Opcional" />)}
          {field("description", "Descripción", (props) => <textarea {...props} maxLength={1500} placeholder="Opcional. Cuenta lo mejor de la propiedad" />, true)}
        </div>
      </section>

      <section className={styles.group}>
        <h2>Fotos <span className={styles.hint}>{photos.length ? `${photos.length} de ${SUBMISSION_MAX_PHOTOS}` : `hasta ${SUBMISSION_MAX_PHOTOS}`}</span></h2>
        {photos.length < SUBMISSION_MAX_PHOTOS && (
          <label className={styles.addPhotos}>
            {reading ? "Preparando fotos…" : photos.length ? "Agregar más fotos" : "Agregar fotos"}
            <input type="file" accept="image/*" multiple disabled={reading} aria-label="Agregar fotos" onChange={(event) => { const input = event.currentTarget; void addPhotos(input.files).then(() => { input.value = ""; }); }} />
          </label>
        )}
        {photos.length > 0 && (
          <ul className={styles.photos}>
            {photos.map((photo, index) => (
              <li key={photo.id}>
                {/* eslint-disable-next-line @next/next/no-img-element -- vista previa local */}
                <img src={photo.url} alt={`Foto ${index + 1}`} />
                <button type="button" aria-label={`Quitar foto ${index + 1}`} onClick={() => removePhoto(photo.id)}><span aria-hidden>×</span></button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={styles.group}>
        <h2>Tus datos <span className={styles.hint}>no se publican</span></h2>
        <div className={styles.fields}>
          {field("name", "Nombre", (props) => <input {...props} maxLength={120} autoComplete="name" />, true)}
          {field("phone", "Teléfono", (props) => <input {...props} type="tel" maxLength={32} autoComplete="tel" />)}
          {field("email", "Correo", (props) => <input {...props} type="email" maxLength={160} autoComplete="email" placeholder="Opcional" />)}
        </div>
      </section>

      <div className={styles.trap} aria-hidden>
        <label>No llenes este campo<input name="website" tabIndex={-1} autoComplete="off" /></label>
      </div>
      <label className={styles.consent}>
        <input type="checkbox" name="consent" value="si" aria-invalid={errors.consent ? true : undefined} />
        <span>Puedo ofrecer esta propiedad y autorizo a {businessName} a revisarla, publicarla y contactarme.{errors.consent && <span className={styles.error}> {errors.consent}</span>}</span>
      </label>
      {problem && <p role="alert" className={styles.error} style={{ marginBottom: 12 }}>{problem}</p>}
      <button type="submit" className={styles.send} disabled={sending || reading}>{sending ? "Enviando…" : "Enviar propiedad"}</button>
    </form>
  );
}
