"use client";

import { useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { NumberInput } from "@/components/ui/number-input";
import { QUESTIONS, visibleQuestions, type Answers, type QuestionId, type QuestionSettings } from "@/lib/lead-questions";
import type { PublicAdvisor } from "@/server/advisor-portal/profile";
import { recallTracking } from "@/lib/landing-tracking";
import { trackLanding } from "../landing-analytics";
import styles from "../inventory.module.css";

type Props = {
  slug: string; businessName: string; askAds: boolean; backPath: string; questions: QuestionSettings; property: { id: string; title: string } | null;
  advisors: PublicAdvisor[]; code: string; campaign: string; origin: string;
};

/** Pide lo justo: cada pregunta aparece solo cuando lo contestado la hace necesaria. */
export function AttentionForm({ slug, businessName, askAds, backPath, questions, property, advisors, code, campaign, origin }: Props) {
  // Quien llegó por el enlace de alguien ya lo trae elegido.
  const [advisor, setAdvisor] = useState(advisors.some((person) => person.code === code) ? code : "");
  const [answers, setAnswers] = useState<Answers>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const requestId = useRef("");
  const form = useRef<HTMLFormElement>(null);
  const shown = visibleQuestions(questions, answers);
  const chosen = advisors.find((person) => person.code === advisor);

  const answer = (id: QuestionId, value: string) => {
    setAnswers((current) => ({ ...current, [id]: value }));
    if (errors[id]) setErrors(({ [id]: _fixed, ...rest }) => rest);
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    // La misma clave mientras no se logre: reintentar no lo registra dos veces.
    requestId.current ||= crypto.randomUUID();
    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name) ?? "");
    setSending(true); setProblem(""); setErrors({});
    const response = await fetch(`/api/public/inventario/${encodeURIComponent(slug)}/asesor`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({
        requestId: requestId.current, name: text("name"), phone: text("phone"), email: text("email").trim(), consent: data.get("consent") === "si", adsConsent: data.get("adsConsent") === "si", website: text("website"),
        answers: Object.fromEntries(shown.flatMap((id) => (answers[id] ? [[id, answers[id]]] : []))), propertyId: property?.id ?? "", advisor, code, campaign, origin, tracking: recallTracking(slug),
      }),
    }).catch(() => null);
    const result = await response?.json().catch(() => null) as { error?: { message?: string; fields?: Record<string, string> } } | null;
    setSending(false);
    if (response?.ok) {
      // La clave del envío, sin datos de la persona: es la misma que guarda el CRM.
      trackLanding("generate_lead", { solicitud_id: requestId.current, item_id: property?.id ?? "" });
      setSent(true);
      window.scrollTo({ top: 0 });
      return;
    }
    const fields = result?.error?.fields ?? {};
    setErrors(fields);
    setProblem(result?.error?.message ?? "No se pudo enviar. Revisa tu conexión e inténtalo de nuevo; no perdiste lo que escribiste.");
    const first = [...shown, "name", "phone", "email", "consent"].find((name) => fields[name]);
    if (first) requestAnimationFrame(() => (form.current?.elements.namedItem(first) as HTMLElement | null)?.focus?.());
  }

  if (sent) {
    return (
      <div className={styles.group} role="status">
        <h1>Recibimos tu solicitud</h1>
        <p>{chosen ? `${chosen.name} se pondrá en contacto contigo.` : `Un asesor de ${businessName} se pondrá en contacto contigo.`}</p>
        <p><Link href={backPath} className={styles.back}>Seguir viendo</Link></p>
      </div>
    );
  }

  const field = (name: string, label: string, control: (props: { name: string; "aria-invalid"?: true; "aria-describedby"?: string }) => ReactNode, wide = false) => (
    <label key={name} className={`${styles.field} ${wide ? styles.wide : ""}`}>
      {label}
      {control({ name, ...(errors[name] ? { "aria-invalid": true as const, "aria-describedby": `error-${name}` } : {}) })}
      {errors[name] && <span id={`error-${name}`} className={styles.error}>{errors[name]}</span>}
    </label>
  );
  return (
    <form ref={form} noValidate onSubmit={(event) => void submit(event)} onChange={(event) => {
      const { name } = event.target as unknown as HTMLInputElement;
      if (errors[name]) setErrors(({ [name]: _fixed, ...rest }) => rest);
    }}>
      <h1>Te atiende un asesor</h1>
      <p>{property ? <>Te interesa: <strong>{property.title}</strong>. </> : null}Contesta estas preguntas y te contactamos.</p>

      {advisors.length > 0 && (
        <fieldset className={styles.group}>
          <legend className={styles.legend}>Elige a tu asesor</legend>
          <div className={styles.advisors}>
            {[null, ...advisors].map((person) => (
              <label key={person?.code ?? "cualquiera"} className={styles.advisor}>
                <input type="radio" name="advisor" value={person?.code ?? ""} checked={advisor === (person?.code ?? "")} onChange={() => setAdvisor(person?.code ?? "")} />
                {person?.photo
                  // eslint-disable-next-line @next/next/no-img-element -- foto del asesor servida desde MEDIA_DIR
                  ? <img src={person.photo} alt="" className={styles.face} />
                  : <span className={styles.face} aria-hidden>{person ? person.name.slice(0, 1).toUpperCase() : "✓"}</span>}
                <span className={styles.who}>
                  <strong>{person?.name ?? "El que esté disponible"}</strong>
                  {person?.role && <span>{person.role}</span>}
                  {person && person.specialties.length > 0 && <span>Atiende: {person.specialties.join(", ")}</span>}
                  {person && person.zones.length > 0 && <span>Zonas: {person.zones.join(", ")}</span>}
                  {person?.hours && <span>Horario: {person.hours}</span>}
                </span>
              </label>
            ))}
          </div>
          {chosen && (chosen.bio || chosen.phone || chosen.whatsapp || chosen.email) && (
            <div className={styles.contact} data-chosen-advisor>
              {chosen.bio && <p className={styles.prose}>{chosen.bio}</p>}
              {chosen.whatsapp && <p><a href={`https://wa.me/${chosen.whatsapp}`} target="_blank" rel="noopener noreferrer">Escribirle por WhatsApp</a></p>}
              {chosen.phone && <p>Teléfono: <a href={`tel:${chosen.phone.replace(/[^\d+]/g, "")}`}>{chosen.phone}</a></p>}
              {chosen.email && <p>Correo: <a href={`mailto:${chosen.email}`}>{chosen.email}</a></p>}
            </div>
          )}
        </fieldset>
      )}

      {shown.length > 0 && (
        <section className={styles.group}>
          <h2>Qué buscas</h2>
          <div className={styles.fields}>
            {shown.map((id) => {
              const { label, options } = QUESTIONS[id];
              const optional = questions[id].required ? "" : "Opcional";
              return field(id, label, (props) => options
                ? <select {...props} value={answers[id] ?? ""} onChange={(event) => answer(id, event.target.value)}><option value="">{optional || "Elige"}</option>{options.map((option) => <option key={option}>{option}</option>)}</select>
                : id === "presupuesto"
                  ? <NumberInput {...props} value={answers[id] ?? ""} onValueChange={(value) => answer(id, value)} min={0} placeholder={optional || "1,200,000.00"} />
                  : <input {...props} value={answers[id] ?? ""} maxLength={200} placeholder={optional || "Ciudad o colonia"} onChange={(event) => answer(id, event.target.value)} />, true);
            })}
          </div>
        </section>
      )}

      <section className={styles.group}>
        <h2>Tus datos</h2>
        <div className={styles.fields}>
          {field("name", "Nombre", (props) => <input {...props} maxLength={120} autoComplete="name" />, true)}
          {field("phone", "Teléfono o WhatsApp", (props) => <input {...props} type="tel" maxLength={40} autoComplete="tel" />)}
          {field("email", "Correo", (props) => <input {...props} type="email" maxLength={255} autoComplete="email" placeholder="Opcional" />)}
        </div>
      </section>

      <div className={styles.trap} aria-hidden>
        <label>No llenes este campo<input name="website" tabIndex={-1} autoComplete="off" /></label>
      </div>
      <label className={styles.consent}>
        <input type="checkbox" name="consent" value="si" aria-invalid={errors.consent ? true : undefined} />
        <span>Autorizo a {businessName} a guardar estos datos y contactarme sobre esta solicitud.{errors.consent && <span className={styles.error}> {errors.consent}</span>}</span>
      </label>
      {askAds && (
        <label className={styles.consent}>
          <input type="checkbox" name="adsConsent" value="si" />
          <span>Opcional: acepto que {businessName} comparta mi teléfono y correo, cifrados, con Meta para mostrarme sus anuncios en Facebook e Instagram.</span>
        </label>
      )}
      {problem && <p role="alert" className={styles.error} style={{ marginBottom: 12 }}>{problem}</p>}
      <button type="submit" className={styles.send} disabled={sending}>{sending ? "Enviando…" : "Quiero que me atiendan"}</button>
    </form>
  );
}
