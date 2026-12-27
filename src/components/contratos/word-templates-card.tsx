"use client";

import { useRef, useState } from "react";
import { FileText, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { confirmAction } from "@/components/ui/confirm";
import { KNOWN_FIELDS, WORD_TEMPLATE_MAX, type WordTemplate } from "@/lib/contract-word";

const API = "/api/contratos/plantillas";

/** Contratos propios en Word: se cargan una vez y después se llenan solos. */
export function WordTemplatesCard({ templates, canManage, active, collapsed = false, onChange, onUse }: {
  templates: WordTemplate[];
  canManage: boolean;
  active: string;
  /** La guía empieza cerrada. */
  collapsed?: boolean;
  onChange: (templates: WordTemplate[]) => void;
  onUse: (id: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  if (!canManage && templates.length === 0) return null;

  async function call(url: string, init: RequestInit): Promise<boolean> {
    const response = await fetch(url, init).catch(() => null);
    const data = await response?.json().catch(() => null) as { templates?: WordTemplate[]; error?: { message?: string } } | null;
    if (!response?.ok || !data?.templates) {
      setError(data?.error?.message ?? "No se completó. Revisa tu conexión.");
      return false;
    }
    onChange(data.templates);
    return true;
  }

  async function upload(files: File[]) {
    setBusy(true);
    setError("");
    for (const file of files) {
      const form = new FormData();
      form.set("file", file);
      if (!(await call(API, { method: "POST", body: form }))) break;
    }
    setBusy(false);
  }

  async function remove(template: WordTemplate) {
    if (!(await confirmAction({
      title: `¿Eliminar «${template.name}»?`,
      description: "Ya no se podrán descargar los contratos guardados con esta plantilla.",
      confirmLabel: "Eliminar",
      tone: "danger",
    }))) return;
    setBusy(true);
    setError("");
    await call(`${API}?id=${encodeURIComponent(template.id)}`, { method: "DELETE" });
    setBusy(false);
  }

  async function copy(key: string) {
    const done = await navigator.clipboard?.writeText(`{{${key}}}`).then(() => true, () => false);
    setCopied(done ? key : "");
  }

  return (
    <Card data-word-templates>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0 pb-2">
        <CardTitle className="text-base font-bold">Mis contratos en Word <span className="font-normal text-text-2">{templates.length} de {WORD_TEMPLATE_MAX}</span></CardTitle>
        {canManage && (
          <>
            <input ref={picker} type="file" accept=".docx" multiple className="sr-only" aria-label="Elegir contratos en Word" onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ""; if (files.length) void upload(files); }} />
            <Button className="min-h-11" variant="outline" disabled={busy || templates.length >= WORD_TEMPLATE_MAX} onClick={() => picker.current?.click()}>
              <Upload className="mr-2 h-4 w-4" />{busy ? "Un momento…" : "Cargar Word"}
            </Button>
          </>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        {error && <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">{error}</p>}
        {templates.length > 0 && (
          <ul className="divide-y rounded-lg border">
            {templates.map((template) => (
              <li key={template.id} className="flex items-center gap-3 px-3 py-2">
                <FileText className="h-4 w-4 shrink-0 text-text-3" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-sm font-semibold">{template.name}</span>
                  <span className="block text-sm text-text-2">{template.fields.length === 1 ? "1 dato se llena" : `${template.fields.length} datos se llenan`}</span>
                </span>
                <Button size="sm" className="min-h-11" variant={active === template.id ? "default" : "outline"} aria-pressed={active === template.id} onClick={() => onUse(template.id)}>
                  {active === template.id ? "En uso" : "Usar"}
                </Button>
                {canManage && <Button size="icon" variant="ghost" className="h-11 w-11 text-danger-text" disabled={busy} aria-label={`Eliminar ${template.name}`} onClick={() => void remove(template)}><Trash2 className="h-4 w-4" /></Button>}
              </li>
            ))}
          </ul>
        )}
        {canManage && (
          <details className="text-sm" open={templates.length === 0 && !collapsed}>
            <summary className="w-fit cursor-pointer rounded font-semibold underline-offset-4 hover:underline">Cómo preparar el documento</summary>
            <p className="mt-2 text-text-2">En Word, escribe la clave entre llaves dobles donde va cada dato: <strong className="text-foreground">{"{{COMPRADOR}}"}</strong>. El CRM la cambia por el dato del cliente y respeta la letra y el formato. Toca una clave para copiarla:</p>
            <ul className="mt-2 grid gap-x-4 sm:grid-cols-2">
              {KNOWN_FIELDS.map((field) => (
                <li key={field.key}>
                  <button type="button" className="flex min-h-11 w-full flex-wrap items-center gap-x-2 rounded px-1 text-left hover:bg-accent" onClick={() => void copy(field.key)}>
                    <code className="break-all text-xs font-semibold">{`{{${field.key}}}`}</code>
                    <span className="text-text-2">{copied === field.key ? "Copiada" : field.label}</span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-text-2">También puedes inventar claves, por ejemplo {"{{NUMERO DE LOTE}}"}: el CRM te las pedirá al hacer el contrato.</p>
          </details>
        )}
      </CardContent>
    </Card>
  );
}
