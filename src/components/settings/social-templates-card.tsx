"use client";

import { useEffect, useRef, useState } from "react";
import { FileText } from "lucide-react";
import { taskRequest } from "@/components/tasks/api";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SOCIAL_LIMITS, TEMPLATE_FIELDS, type SocialTemplate } from "@/lib/social-posts";

const URL_BASE = "/api/publicaciones/plantillas";

/** Textos del negocio para sus publicaciones. Con ADS apagado la dirección no existe y la tarjeta no sale. */
export function SocialTemplatesCard() {
  const [templates, setTemplates] = useState<SocialTemplate[] | null>(null);
  const [editing, setEditing] = useState<SocialTemplate | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const field = useRef<HTMLLabelElement>(null);

  useEffect(() => {
    taskRequest<{ templates: SocialTemplate[] }>(URL_BASE).then((data) => setTemplates(data.templates), () => undefined);
  }, []);
  if (!templates) return null;

  async function save(next: SocialTemplate[]) {
    setBusy(true);
    setError("");
    try {
      setTemplates((await taskRequest<{ templates: SocialTemplate[] }>(URL_BASE, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ templates: next }) })).templates);
      setEditing(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo guardar.");
    }
    setBusy(false);
  }
  const insert = (name: string) => {
    if (!editing) return;
    const text = field.current?.querySelector("textarea");
    const at = text?.selectionStart ?? editing.body.length;
    setEditing({ ...editing, body: `${editing.body.slice(0, at)}{${name}}${editing.body.slice(text?.selectionEnd ?? at)}` });
    text?.focus();
  };
  const remove = async (template: SocialTemplate) => {
    if (await confirmAction({ title: `¿Eliminar «${template.name}»?`, description: "Las publicaciones que ya la usaron no cambian.", confirmLabel: "Eliminar", tone: "danger" })) await save(templates.filter((item) => item.id !== template.id));
  };

  return (
    <section aria-labelledby="social-templates-title" className="space-y-4 rounded-xl border bg-card p-4 shadow-sm sm:p-6">
      <h3 id="social-templates-title" className="flex items-center gap-2 font-semibold text-info-text">
        <span className="rounded-md bg-info-tint p-1"><FileText className="h-4 w-4" aria-hidden /></span>
        Plantillas de publicación
      </h3>
      <p className="text-sm text-text-2">Escribe tu estilo una vez. Al preparar una publicación en ADS, se llena con los datos de la propiedad.</p>
      {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
      {templates.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {templates.map((template) => (
            <li key={template.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <p className="min-w-0 break-words text-sm font-semibold">{template.name}</p>
              <span className="flex gap-1">
                <Button variant="ghost" disabled={busy} aria-label={`Editar ${template.name}`} onClick={() => { setError(""); setEditing(template); }}>Editar</Button>
                <Button variant="ghost" disabled={busy} aria-label={`Eliminar ${template.name}`} onClick={() => void remove(template)}>Eliminar</Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {editing ? (
        <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void save(templates.some((item) => item.id === editing.id) ? templates.map((item) => (item.id === editing.id ? editing : item)) : [...templates, editing]); }}>
          <label className="block text-sm">Nombre
            <Input className="mt-1" required maxLength={60} value={editing.name} onChange={(event) => setEditing({ ...editing, name: event.target.value })} placeholder="Casa en venta" />
          </label>
          <label ref={field} className="block text-sm">Texto
            <Textarea className="mt-1" required rows={8} maxLength={SOCIAL_LIMITS.instagramText} value={editing.body} onChange={(event) => setEditing({ ...editing, body: event.target.value })} placeholder={"¡Nueva en {zona}!\n{nombre}\nPrecio: {precio}"} />
          </label>
          <div>
            <p className="text-sm">Agregar un dato de la propiedad</p>
            <div className="mt-1 flex flex-wrap gap-2">
              {Object.entries(TEMPLATE_FIELDS).map(([name, { label }]) => <Button key={name} type="button" variant="outline" size="sm" className="max-md:h-11" onClick={() => insert(name)}>{label}</Button>)}
            </div>
            <p className="mt-1 text-xs text-text-2">Si la propiedad no tiene ese dato, su renglón se quita.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy}>{busy ? "Guardando…" : "Guardar plantilla"}</Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => { setError(""); setEditing(null); }}>Cancelar</Button>
          </div>
        </form>
      ) : <Button variant="outline" onClick={() => { setError(""); setEditing({ id: `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, name: "", body: "" }); }}>Agregar plantilla</Button>}
    </section>
  );
}
