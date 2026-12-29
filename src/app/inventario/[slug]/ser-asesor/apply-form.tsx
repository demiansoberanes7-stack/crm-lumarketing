"use client";

import { useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { EXPERIENCE } from "@/lib/advisor-application";
import styles from "../inventory.module.css";

/** Pide lo justo para llamarle. No crea ninguna cuenta: la abre administración. */
export function ApplyForm({ slug, businessName, homePath }: { slug: string; businessName: string; homePath: string }) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const requestId = useRef("");
  const form = useRef<HTMLFormElement>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    // La misma clave mientras no se logre: reintentar no la registra dos veces.
    requestId.current ||= crypto.randomUUID();
    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name) ?? "");
    setSending(true); setProblem(""); setErrors({});
    const response = await fetch(`/api/public/inventario/${encodeURIComponent(slug)}/ser-asesor`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ requestId: requestId.current, name: text("name"), phone: text("phone"), email: text("email"), zone: text("zone"), experience: text("experience"), message: text("message"), consent: data.get("consent") === "si", website: text("website") }),
    }).catch(() => null);
    const result = await response?.json().catch(() => null) as { error?: { message?: string; fields?: Record<string, string> } } | null;
    setSending(false);
    if (response?.ok) { setSent(true); window.scrollTo({ top: 0 }); return; }
    const fields = result?.error?.fields ?? {};
    setErrors(fields);
    setProblem(result?.error?.message ?? "No se pudo enviar. Revisa tu conexión e inténtalo de nuevo; no perdiste lo que escribiste.");
    const first = ["name", "phone", "email", "consent"].find((name) => fields[name]);
    if (first) requestAnimationFrame(() => (form.current?.elements.namedItem(first) as HTMLElement | null)?.focus?.());
  }

  if (sent) {
    return (
      <div className={styles.group} role="status">
        <h1>Recibimos tu solicitud</h1>
        <p>{businessName} la revisará y se pondrá en contacto contigo.</p>
        <p><Link href={homePath} className={styles.back}>Ver las propiedades</Link></p>
      </div>
    );
  }

  const field = (name: string, label: string, control: (props: { name: string; "aria-invalid"?: true; "aria-describedby"?: string }) => ReactNode, wide = false) => (
    <label className={`${styles.field} ${wide ? styles.wide : ""}`}>
      {label}
      {control({ name, ...(errors[name] ? { "aria-invalid": true as const, "aria-describedby": `error-${name}` } : {}) })}
      {errors[name] && <span id={`error-${name}`} className={styles.error}>{errors[name]}</span>}
    </label>
  );
  return (
    <form ref={form} noValidate onSubmit={(event) => void submit(event)} onChange={(event) => {
      const { name } = event.target as unknown as HTMLInputElement;
      setProblem("");
      if (errors[name]) setErrors(({ [name]: _fixed, ...rest }) => rest);
    }}>
      <h1>Quiero ser asesor</h1>
      <p>Deja tus datos y {businessName} te contacta.</p>
      <section className={styles.group}>
        <div className={styles.fields}>
          {field("name", "Nombre", (props) => <input {...props} maxLength={120} autoComplete="name" />, true)}
          {field("phone", "Teléfono o WhatsApp", (props) => <input {...props} type="tel" maxLength={32} autoComplete="tel" />, true)}
          {field("email", "Correo", (props) => <input {...props} type="email" maxLength={160} autoComplete="email" />, true)}
          {field("zone", "Zona", (props) => <input {...props} maxLength={120} placeholder="Opcional" />)}
          {field("experience", "Experiencia", (props) => <select {...props} defaultValue=""><option value="">Opcional</option>{EXPERIENCE.map((option) => <option key={option}>{option}</option>)}</select>)}
          {field("message", "Cuéntanos de ti", (props) => <textarea {...props} rows={4} maxLength={1000} placeholder="Opcional" />, true)}
        </div>
      </section>
      <div className={styles.trap} aria-hidden>
        <label>No llenes este campo<input name="website" tabIndex={-1} autoComplete="off" /></label>
      </div>
      <label className={styles.consent}>
        <input type="checkbox" name="consent" value="si" aria-invalid={errors.consent ? true : undefined} />
        <span>Autorizo a {businessName} a guardar estos datos y contactarme sobre esta solicitud.{errors.consent && <span className={styles.error}> {errors.consent}</span>}</span>
      </label>
      {problem && <p role="alert" className={styles.error} style={{ marginBottom: 12 }}>{problem}</p>}
      <button type="submit" className={styles.send} disabled={sending}>{sending ? "Enviando…" : "Enviar solicitud"}</button>
    </form>
  );
}
