"use client";

import { useCallback, useMemo, useState, type ReactNode } from "react";
import { Download, Printer, RotateCcw, Save } from "lucide-react";
import { FlyerPreview } from "@/components/catalog/flyer-preview";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { layoutFlyer, type FlyerArt } from "@/lib/flyer/layout";
import { formatNumberText, isNumericText } from "@/lib/number-input";

const OFFLINE = "No se pudo conectar. Revisa tu conexión e inténtalo de nuevo.";

export async function request<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    ...(body === undefined ? {} : body instanceof FormData ? { body } : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  }).catch(() => null);
  const data = await response?.json().catch(() => null) as (T & { error?: { message?: string } }) | null;
  if (!response?.ok || !data) throw new Error(data?.error?.message ?? OFFLINE);
  return data;
}

/** Pide la hoja al servidor y devuelve la URL local del PDF. */
async function sheetPdf(url: string, body: unknown): Promise<string> {
  const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  if (!response?.ok || !response.headers.get("content-type")?.includes("application/pdf")) {
    const data = await response?.json().catch(() => null) as { error?: { message?: string } } | null;
    throw new Error(data?.error?.message ?? OFFLINE);
  }
  const href = URL.createObjectURL(await response.blob());
  window.setTimeout(() => URL.revokeObjectURL(href), 300_000);
  return href;
}

export function useFlyerActions() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const run = useCallback(async (action: () => Promise<string>) => {
    setBusy(true); setError(""); setNotice("");
    try { setNotice(await action()); return true; }
    catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo completar la acción."); return false; }
    finally { setBusy(false); }
  }, []);
  return { busy, error, notice, run, setError, setNotice };
}

export function FlyerField({ id, label, value, max, onChange, onReset, rows, hint, inputMode, ...input }: {
  id: string;
  label: string;
  value: string;
  max: number;
  onChange: (value: string) => void;
  /** Presente cuando el valor se escribió a mano y puede volver al automático. */
  onReset?: () => void;
  rows?: number;
  hint?: string;
  placeholder?: string;
  inputMode?: "decimal" | "tel" | "email" | "url";
  disabled?: boolean;
}) {
  return <div className={`min-w-0 space-y-1 ${rows ? "col-span-full" : ""}`}>
    <div className="flex min-h-5 items-center justify-between gap-2">
      <Label htmlFor={id} className="text-xs">{label}</Label>
      <span className="flex shrink-0 items-center gap-1 text-[11px] tabular-nums text-muted-foreground">
        {onReset && <button type="button" title="Volver al valor automático" aria-label={`Volver al valor automático de ${label}`} onClick={onReset} disabled={input.disabled} className="rounded p-0.5 hover:bg-accent"><RotateCcw className="h-3 w-3" /></button>}
        {value.length}/{max}
      </span>
    </div>
    {rows
      ? <Textarea {...input} inputMode={inputMode} id={id} value={value} maxLength={max} rows={rows} onChange={(event) => onChange(event.target.value)} />
      : inputMode === "decimal"
        ? <NumberInput {...input} allowText id={id} value={value} maxLength={max} onValueChange={(next) => onChange(isNumericText(next) ? formatNumberText(next, { pad: true }) : next)} />
        : <Input {...input} inputMode={inputMode} id={id} value={value} maxLength={max} onChange={(event) => onChange(event.target.value)} />}
    {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
  </div>;
}

const CLIPPED = { title: "el título", feat: "la lista de características", info: "la descripción" };

/** Ventana común de los editores de volantes: formulario, vista previa, guardar e imprimir. */
export function FlyerEditorShell({ title, subtitle, loading, onRetry, arts, selected, onSelect, photoUrl, actions, dirty, onSave, pdf, onClose, children }: {
  title: string;
  subtitle: string;
  loading?: string;
  onRetry?: () => void;
  /** Vacío mientras carga. */
  arts: FlyerArt[];
  selected: number;
  onSelect: (index: number) => void;
  photoUrl: (id: string) => string | undefined;
  actions: ReturnType<typeof useFlyerActions>;
  dirty: boolean;
  onSave: () => Promise<string>;
  pdf: { url: string; body: () => unknown };
  onClose: () => void;
  children: ReactNode;
}) {
  const { busy, error, notice, run } = actions;
  const [pane, setPane] = useState<"edit" | "preview">("edit");
  const [single, setSingle] = useState(false);
  const [closing, setClosing] = useState(false);
  const art = arts[selected];
  const clipped = useMemo(() => art ? layoutFlyer(art).clipped : [], [art]);
  const confirming = closing && dirty;

  function download() {
    return run(async () => {
      const link = document.createElement("a");
      link.href = await sheetPdf(pdf.url, pdf.body()); link.download = "volantes.pdf"; link.click();
      return dirty ? `PDF descargado. ${await onSave()}` : "PDF descargado.";
    });
  }

  function print() {
    // La pestaña se abre antes de esperar al servidor; después, el navegador la bloquearía.
    const tab = window.open("", "_blank");
    if (!tab) return download();
    return run(async () => {
      try { tab.location.href = await sheetPdf(pdf.url, pdf.body()); } catch (cause) { tab.close(); throw cause; }
      return "El PDF se abrió en otra pestaña. Imprímelo en tamaño Carta, al 100 %.";
    });
  }

  return <div className="fixed inset-0 z-[90] flex items-center justify-center bg-overlay p-2 sm:p-4">
    <div role="dialog" aria-modal="true" aria-labelledby="flyer-dialog-title" className="form-dialog-shell !h-[96dvh] !max-h-none !w-full !max-w-[1240px]">
      <div className="form-dialog-header !px-4 !py-3 sm:!px-6">
        <div className="min-w-0"><h2 id="flyer-dialog-title" className="form-dialog-title !text-lg">{title}</h2><p className="truncate text-xs text-muted-foreground">{subtitle}</p></div>
        <Button variant="ghost" onClick={() => dirty ? setClosing(true) : onClose()} disabled={busy}>Cerrar</Button>
      </div>

      {!art ? <div className="flex min-h-0 flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
        {error ? <div className="space-y-3 text-center"><p role="alert" className="text-danger-text">{error}</p>{onRetry && <Button variant="outline" onClick={onRetry}>Reintentar</Button>}</div> : loading}
      </div> : <>
        <div className="flex shrink-0 gap-1 border-b p-2 lg:hidden">
          {(["edit", "preview"] as const).map((value) => <Button key={value} size="sm" className="flex-1" variant={pane === value ? "default" : "ghost"} aria-pressed={pane === value} onClick={() => setPane(value)}>{value === "edit" ? "Editar" : "Vista previa"}</Button>)}
        </div>
        <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,460px)_minmax(0,1fr)]">
          <div className={`min-h-0 space-y-6 overflow-y-auto p-4 lg:border-r ${pane === "edit" ? "" : "hidden lg:block"}`}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold">Editando volante</span>
              {arts.map((_, index) => <Button key={index} size="sm" className="w-8 px-0" variant={index === selected ? "default" : "outline"} aria-label={`Volante ${index + 1}`} aria-pressed={index === selected} onClick={() => onSelect(index)}>{index + 1}</Button>)}
            </div>
            {children}
          </div>
          <div className={`min-h-0 flex-col gap-2 bg-subtle p-3 ${pane === "preview" ? "flex" : "hidden lg:flex"}`}>
            <div className="flex shrink-0 items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">{single ? `Volante ${selected + 1}` : "Toca un volante para editarlo."}</p>
              <Button size="sm" variant="outline" onClick={() => setSingle((value) => !value)}>{single ? "Ver hoja completa" : "Ver en grande"}</Button>
            </div>
            <div className="flex min-h-0 flex-1 items-start justify-center overflow-auto">
              <FlyerPreview arts={arts} selected={selected} only={single} onSelect={onSelect} photoUrl={photoUrl} className="h-auto max-h-full w-full" />
            </div>
          </div>
        </div>
        {clipped.length > 0 && <p role="status" className="shrink-0 px-4 pt-2 text-xs text-danger-text">No cabe todo: se recorta {clipped.map((key) => CLIPPED[key]).join(" y ")}. Acorta el texto para que salga completo.</p>}
        {(error || notice) && <p role={error ? "alert" : "status"} className={`shrink-0 px-4 pt-2 text-sm ${error ? "text-danger-text" : "text-muted-foreground"}`}>{error || notice}</p>}
        <div className="form-dialog-footer flex-wrap !px-4">
          {confirming ? <>
            <p className="mr-auto self-center text-sm">Tienes cambios sin guardar.</p>
            <Button variant="ghost" onClick={() => setClosing(false)} disabled={busy}>Seguir editando</Button>
            <Button variant="outline" onClick={onClose} disabled={busy}>Descartar</Button>
            <Button onClick={() => void run(onSave).then((ok) => { if (ok) onClose(); })} disabled={busy}>Guardar y cerrar</Button>
          </> : <>
            <Button variant="outline" onClick={() => void run(onSave)} disabled={busy || !dirty}><Save className="h-4 w-4" /> Guardar</Button>
            <Button variant="outline" onClick={() => void print()} disabled={busy}><Printer className="h-4 w-4" /> Imprimir</Button>
            <Button onClick={() => void download()} disabled={busy}><Download className="h-4 w-4" /> {busy ? "Un momento…" : "Descargar PDF"}</Button>
          </>}
        </div>
      </>}
    </div>
  </div>;
}
