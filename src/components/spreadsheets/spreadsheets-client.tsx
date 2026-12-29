"use client";

import { useRemembered } from "@/lib/remembered";
import { Loading } from "@/components/ui/loading";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Copy, Eye, Lock, Pencil, Sheet, Trash2, Upload, Users } from "lucide-react";
import { LoadError } from "@/components/load-error";
import { ModuleSearch } from "@/components/module-search";
import { PhoneList, PhoneRow } from "@/components/phone-list";
import { useIsPhone } from "@/components/use-is-phone";
import { PageHeader } from "@/components/page-header";
import { AddButton } from "@/components/ui/add-button";
import { Button } from "@/components/ui/button";
import { matchesAllTerms } from "@/lib/search";
import { SHEET_LIMITS, VISIBILITY_LABELS, type SpreadsheetContent, type SpreadsheetFile, type SpreadsheetSummary } from "@/lib/spreadsheet/model";
import { TEMPLATES, type Template } from "@/lib/spreadsheet/templates";
import { call } from "./api";
import { Dialog } from "./dialogs";

const IMPORT_MAX_MB = 5;
const when = (iso: string) => new Date(iso).toLocaleString("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function SpreadsheetsClient() {
  const router = useRouter();
  const upload = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useRemembered<SpreadsheetSummary[] | null>("hojas", null);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [choosing, setChoosing] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const phone = useIsPhone();
  const [busy, setBusy] = useState(false);
  const [imported, setImported] = useState<string | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    const result = await call<{ files: SpreadsheetSummary[] }>("/api/hojas");
    if (result.data) setFiles(result.data.files); else setFailed(true);
  }, [setFiles]);
  useEffect(() => { void load(); }, [load]);

  const filtered = useMemo(() => (files ?? []).filter((file) => matchesAllTerms(query, { text: [file.name, file.ownerName, ...file.sheets] })), [files, query]);

  async function act(action: () => Promise<void>) {
    setBusy(true); setError("");
    try { await action(); } catch (cause) { setError((cause as Error).message); } finally { setBusy(false); }
  }
  async function create(name: string, content: SpreadsheetContent): Promise<string> {
    const result = await call<{ id: string }>("/api/hojas", "POST", { name: name.trim().slice(0, SHEET_LIMITS.name) || "Sin nombre", content });
    if (!result.data) throw new Error(result.message);
    return result.data.id;
  }
  const start = (template: Template) => act(async () => { router.push(`/hojas/${await create(template.name, template.build())}`); });

  const importFile = (file: File) => act(async () => {
    if (file.size > IMPORT_MAX_MB * 1024 * 1024) throw new Error(`El archivo pesa más de ${IMPORT_MAX_MB} MB.`);
    const { parseCsvTable, workbookFromTables } = await import("@/lib/spreadsheet/import");
    const name = file.name.replace(/\.[^.]+$/, "");
    let tables: { name: string; rows: readonly (readonly unknown[])[] }[];
    if (/\.xlsx$/i.test(file.name)) {
      const { default: readXlsxFile } = await import("read-excel-file/browser");
      const sheets = await readXlsxFile(file).catch(() => { throw new Error("No se pudo leer el archivo. Ábrelo en Excel, guárdalo como .xlsx y vuelve a intentarlo."); });
      tables = sheets.map(({ sheet, data }) => ({ name: sheet, rows: data }));
    } else if (/\.(csv|tsv|txt)$/i.test(file.name)) {
      const bytes = await file.arrayBuffer();
      // Excel en Windows guarda los CSV en ANSI: leídos como UTF-8 pierden los acentos.
      let text: string;
      try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { text = new TextDecoder("windows-1252").decode(bytes); }
      tables = [{ name: "Hoja 1", rows: parseCsvTable(text) }];
    } else throw new Error("Elige un archivo .xlsx o .csv.");
    const { content, cut } = workbookFromTables(tables);
    const id = await create(name, content);
    if (!cut) return router.push(`/hojas/${id}`);
    setImported(id);
    await load();
  });

  const duplicate = (file: SpreadsheetSummary) => act(async () => {
    const source = await call<{ file: SpreadsheetFile }>(`/api/hojas/${file.id}`);
    if (!source.data) throw new Error(source.message);
    await create(`${file.name.slice(0, SHEET_LIMITS.name - 8)} (copia)`, source.data.file.content);
    await load();
  });
  const remove = (id: string) => act(async () => {
    const result = await call(`/api/hojas/${id}`, "DELETE");
    if (!result.data) throw new Error(result.message);
    setFiles((previous) => previous?.filter((file) => file.id !== id) ?? null);
    setDeleting(null);
  });

  const importButton = <Button size="icon" variant="outline" className="h-11 w-11 shrink-0 md:h-10 md:w-10" disabled={busy} aria-label="Importar Excel o CSV" title="Importar Excel o CSV" onClick={() => upload.current?.click()}><Upload className="h-5 w-5" /></Button>;

  return <div className="flex h-full flex-col">
    <PageHeader module="Trabajo · Estrategia" title="Hojas de cálculo" description="Planes, metas, presupuestos y comparativos con fórmulas, sin salir del CRM."
      actions={<AddButton full disabled={busy} onClick={() => setChoosing(true)}>Crear hoja</AddButton>}>
      {files && files.length > 0 && <ModuleSearch className="mt-3" value={query} onChange={setQuery} placeholder="Buscar por nombre, hoja o persona…" resultCount={filtered.length} action={importButton} />}
    </PageHeader>
    <input ref={upload} type="file" accept=".xlsx,.csv,.tsv,.txt" aria-label="Archivo a importar" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void importFile(file); }} />
    <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
      {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
      {imported && <p role="status" className="rounded-lg border border-warning-soft bg-warning-tint px-3 py-2 text-sm text-warning-text">El archivo era más grande de lo que admite una hoja ({SHEET_LIMITS.rows.toLocaleString("en-US")} filas, {SHEET_LIMITS.cols} columnas) y entró recortado. <Link href={`/hojas/${imported}`} className="font-semibold underline">Abrirlo</Link></p>}
      {failed ? <LoadError message="No se pudieron cargar las hojas." detail="Reintenta para ver tus archivos." onRetry={() => void load()} />
        : files === null ? <Loading rows={4} label="Cargando hojas…" />
        : files.length === 0 ? <section className="space-y-3"><div className="flex items-center justify-between gap-3"><div><h2 className="text-sm font-semibold">Empieza con una plantilla</h2><p className="text-xs text-text-2">Traen las columnas y fórmulas listas, sin datos.</p></div>{importButton}</div><TemplateGrid busy={busy} onPick={(template) => void start(template)} /></section>
        : phone ? <>
          {filtered.length === 0 ? <p className="text-sm text-text-2">Ninguna hoja coincide con «{query.trim()}».</p> : <PhoneList data-hojas-list="">{filtered.map((file) => <PhoneRow
            key={file.id} icon={Sheet} href={`/hojas/${file.id}`} title={file.name}
            sub={[when(file.updatedAt), file.updatedByName, file.canManage ? null : `de ${file.ownerName ?? "alguien que ya no está"}`].filter(Boolean).join(" · ")}
            action={<Button size="icon" variant="ghost" className="h-11 w-11" aria-label={`Opciones de ${file.name}`} aria-expanded={menu === file.id} onClick={() => { setDeleting(null); setMenu(menu === file.id ? null : file.id); }}><Pencil className="h-5 w-5 text-text-2" /></Button>}
          >{menu === file.id && <div className="flex flex-wrap items-center gap-2 border-t px-3.5 py-2.5">{deleting === file.id
              ? <><span className="mr-auto text-sm">¿Eliminar?</span><Button className="h-11" variant="outline" disabled={busy} onClick={() => setDeleting(null)}>No</Button><Button className="h-11" variant="destructive" disabled={busy} onClick={() => void remove(file.id)}>Sí, eliminar</Button></>
              : <><Link href={`/hojas/${file.id}`} className="inline-flex h-11 items-center rounded-lg border border-border-strong px-3 text-sm font-semibold">{file.canEdit ? "Editar" : "Ver"}</Link>
                <Button className="h-11" variant="outline" disabled={busy} aria-label={`Duplicar ${file.name}`} onClick={() => void duplicate(file)}>Duplicar</Button>
                {file.canManage && <Button className="h-11 border-danger-soft text-danger-text" variant="outline" disabled={busy} aria-label={`Eliminar ${file.name}`} onClick={() => setDeleting(file.id)}>Eliminar</Button>}
                <span className="basis-full text-[13px] text-text-2">{file.sheets.join(" · ")} · {VISIBILITY_LABELS[file.visibility]}</span></>}</div>}
          </PhoneRow>)}</PhoneList>}
          {!query.trim() && <section className="space-y-2 pt-1"><h2 className="text-base font-bold">Empieza con una plantilla</h2>
            <PhoneList>{TEMPLATES.map((template) => <PhoneRow key={template.id} icon={Plus} title={template.name} sub={template.description} onOpen={() => { if (!busy) void start(template); }} />)}</PhoneList></section>}
        </>
        : <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{filtered.map((file) => <article key={file.id} data-hoja-id={file.id} className="flex flex-col rounded-xl border bg-card">
            <Link href={`/hojas/${file.id}`} className="block flex-1 space-y-2 rounded-t-xl p-4 hover:bg-subtle">
              <div className="flex items-start gap-2.5"><span className="rounded-lg bg-brand-soft p-2 text-brand-text"><Sheet className="h-4 w-4" /></span><h2 className="min-w-0 flex-1 break-words pt-1 text-sm font-semibold">{file.name}</h2></div>
              <p className="truncate text-xs text-text-2">{file.sheets.join(" · ")}</p>
              <p className="text-xs text-text-2">{when(file.updatedAt)}{file.updatedByName ? `, ${file.updatedByName}` : ""}</p>
              <p className="inline-flex items-center gap-1.5 text-xs text-text-2">{file.visibility === "private" ? <Lock className="h-3 w-3" /> : file.visibility === "team_view" ? <Eye className="h-3 w-3" /> : <Users className="h-3 w-3" />}{file.canManage ? VISIBILITY_LABELS[file.visibility] : `De ${file.ownerName ?? "alguien que ya no está"}${file.canEdit ? "" : ", solo lectura"}`}</p>
            </Link>
            <div className="flex items-center gap-1 border-t p-2">{deleting === file.id
              ? <><span className="mr-auto pl-2 text-xs">¿Eliminar?</span><Button size="sm" variant="ghost" disabled={busy} onClick={() => setDeleting(null)}>No</Button><Button size="sm" variant="destructive" disabled={busy} onClick={() => void remove(file.id)}>Sí, eliminar</Button></>
              : <><Link href={`/hojas/${file.id}`} className="mr-auto inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold hover:bg-accent">{file.canEdit ? <Pencil className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}{file.canEdit ? "Editar" : "Ver"}</Link>
                <Button size="sm" variant="ghost" title="Duplicar" aria-label={`Duplicar ${file.name}`} disabled={busy} onClick={() => void duplicate(file)}><Copy className="h-4 w-4" /></Button>
                {file.canManage && <Button size="sm" variant="ghost" title="Eliminar" aria-label={`Eliminar ${file.name}`} disabled={busy} onClick={() => setDeleting(file.id)}><Trash2 className="h-4 w-4" /></Button>}</>}</div>
          </article>)}</div>
        </>}
    </div>
    {choosing && <Dialog title="Crear hoja" onClose={() => setChoosing(false)}><TemplateGrid busy={busy} onPick={(template) => void start(template)} compact />{error && <p role="alert" className="text-sm text-danger-text">{error}</p>}</Dialog>}
  </div>;
}

function TemplateGrid({ busy, onPick, compact }: { busy: boolean; onPick: (template: Template) => void; compact?: boolean }) {
  return <div className={compact ? "grid gap-2" : "grid gap-3 sm:grid-cols-2 lg:grid-cols-3"}>{TEMPLATES.map((template) => <button key={template.id} type="button" disabled={busy} onClick={() => onPick(template)}
    className="rounded-xl border bg-card p-3 text-left hover:border-primary disabled:opacity-50"><span className="block text-sm font-semibold">{template.name}</span><span className="mt-0.5 block text-xs text-text-2">{template.description}</span></button>)}</div>;
}
