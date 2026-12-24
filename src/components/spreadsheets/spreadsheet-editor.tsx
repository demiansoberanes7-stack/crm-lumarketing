"use client";

import "jsuites/dist/jsuites.css";
import "jspreadsheet-ce/dist/jspreadsheet.css";
import "./sheet-grid.css";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Download, Eye, FileSpreadsheet, Loader2, MoreVertical, Redo2, Search, Table2, Type, Undo2, Users } from "lucide-react";
import { LoadError } from "@/components/load-error";
import { Button } from "@/components/ui/button";
import { csvBlob, escapeCsvCell } from "@/lib/csv";
import type { FunctionTable } from "@/lib/spreadsheet/engine";
import { SHEET_LIMITS, VISIBILITIES, VISIBILITY_LABELS, type SpreadsheetContent, type SpreadsheetFile, type SpreadsheetVisibility } from "@/lib/spreadsheet/model";
import { cn } from "@/lib/utils";
import { call, download } from "./api";
import { CellBar } from "./cell-bar";
import { ColumnDialog, CommentDialog } from "./dialogs";
import type { Jss } from "./jss";
import { Menu, MenuItem } from "./menu";
import { SheetTabs } from "./sheet-tabs";
import { Toolbar } from "./toolbar";
import { usePhone } from "./use-phone";
import { Workbook, type SelectionInfo } from "./workbook";

type SaveState = "saved" | "dirty" | "saving" | "error";
type Conflict = { message: string; missing: boolean };
const SAVE_DELAY = 1500;
const RETRY_DELAY = 10_000;

export function SpreadsheetEditor({ id }: { id: string }) {
  const router = useRouter();
  const host = useRef<HTMLDivElement>(null);
  const workbook = useRef<Workbook | null>(null);
  const cellField = useRef<HTMLTextAreaElement>(null);
  const phone = usePhone();
  const functions = useRef<FunctionTable>({});
  const [file, setFile] = useState<SpreadsheetFile | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [name, setName] = useState("");
  const [visibility, setVisibility] = useState<SpreadsheetVisibility>("private");
  const [view, setView] = useState<{ tabs: { id: string; name: string }[]; active: string; freeze: number; filters: boolean }>({ tabs: [], active: "", freeze: 0, filters: false });
  const [info, setInfo] = useState<SelectionInfo | null>(null);
  const [notice, setNotice] = useState("");
  const [dialog, setDialog] = useState<"comment" | "column" | null>(null);
  const [formatting, setFormatting] = useState(false);
  const [searching, setSearching] = useState(false);
  const [state, setState] = useState<SaveState>("saved");
  const [saveError, setSaveError] = useState("");
  const [conflict, setConflict] = useState<Conflict | null>(null);

  // El guardado vive en una referencia: lo llaman temporizadores y la salida de la página.
  const saving = useRef({ version: 0, name: "", editable: false, edits: 0, savedEdits: 0, timer: 0, running: null as Promise<void> | null, blocked: false, last: null as SpreadsheetContent | null });

  const lastLoad = useRef(0);
  const load = useCallback(async () => {
    const turn = ++lastLoad.current;
    setFailed(null); setReady(false); setFile(null); setConflict(null); setInfo(null); setState("saved");
    const result = await call<{ file: SpreadsheetFile }>(`/api/hojas/${id}`);
    // Una carga repetida volvería a montar la hoja encima de lo que ya se está escribiendo.
    if (turn !== lastLoad.current) return;
    if (!result.data) return setFailed(result.message);
    const { file: loaded } = result.data;
    Object.assign(saving.current, { version: loaded.version, name: loaded.name, editable: loaded.canEdit, edits: 0, savedEdits: 0, blocked: false, last: null });
    setName(loaded.name); setVisibility(loaded.visibility); setFile(loaded);
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  const save = useCallback(async (): Promise<void> => {
    const job = saving.current;
    window.clearTimeout(job.timer);
    if (job.running) { await job.running; return job.edits > job.savedEdits ? save() : undefined; }
    if (!job.editable || job.blocked || job.edits === job.savedEdits) return;
    const content = workbook.current?.content() ?? job.last;
    if (!content) return;
    const edits = job.edits;
    const body = { version: job.version, name: job.name.trim() || "Sin nombre", content };
    setState("saving");
    job.running = call<{ version: number }>(`/api/hojas/${id}`, "PUT", body).then((result) => {
      job.running = null;
      if (result.data) {
        job.version = result.data.version;
        job.savedEdits = edits;
        setSaveError("");
        setState(job.edits > edits ? "dirty" : "saved");
        return;
      }
      setState("error"); setSaveError(result.message);
      if ([403, 404, 409].includes(result.status)) { job.blocked = true; setConflict({ message: result.message, missing: result.status === 404 }); }
      else if (result.status === 0 || result.status >= 500) job.timer = window.setTimeout(() => void save(), RETRY_DELAY);
    });
    return job.running;
  }, [id]);

  const touched = useCallback(() => {
    const job = saving.current;
    if (!job.editable) return;
    job.edits++;
    setState("dirty");
    window.clearTimeout(job.timer);
    job.timer = window.setTimeout(() => void save(), SAVE_DELAY);
  }, [save]);

  useEffect(() => {
    if (!file || !host.current) return;
    const job = saving.current;
    let cancelled = false;
    let opened: Workbook | null = null;
    const container = host.current;
    void Promise.all([import("jspreadsheet-ce"), import("@formulajs/formulajs")]).then(([jss, formulajs]) => {
      if (cancelled) return;
      functions.current = formulajs as unknown as FunctionTable;
      const refresh = () => { if (opened) setView({ tabs: opened.tabs, active: opened.active, freeze: opened.freeze, filters: opened.filters }); };
      opened = new Workbook(container, structuredClone(file.content), jss.default as unknown as Jss, functions.current, file.canEdit, {
        change: touched, sheets: refresh, select: setInfo, notice: setNotice, save: () => void save(),
        editComment: () => setDialog("comment"), editColumn: () => setDialog("column"), editCell: () => cellField.current?.focus({ preventScroll: true }),
      });
      workbook.current = opened;
      refresh();
      setReady(true);
    }).catch((cause) => { console.error("hojas: no se pudo abrir la rejilla", cause); if (!cancelled) setFailed("No se pudo abrir la hoja en este navegador."); });
    return () => {
      cancelled = true;
      // Al cambiar de pantalla se guarda lo último, aunque haya otro guardado en camino.
      job.last = opened?.content() ?? null;
      void save();
      opened?.destroy();
      workbook.current = null;
    };
  }, [file, save, touched]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (saving.current.edits > saving.current.savedEdits) { void save(); event.preventDefault(); } };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [save]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 7000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  async function share(next: SpreadsheetVisibility) {
    const before = visibility;
    setVisibility(next);
    const result = await call(`/api/hojas/${id}`, "PATCH", { visibility: next });
    if (!result.data) { setVisibility(before); setNotice(result.message); }
  }

  async function saveCopy() {
    if (!workbook.current) return;
    const result = await call<{ id: string }>("/api/hojas", "POST", { name: `${name.slice(0, SHEET_LIMITS.name - 11)} (mi copia)`, content: workbook.current.content() });
    if (!result.data) return setSaveError(result.message);
    saving.current.savedEdits = saving.current.edits;
    router.push(`/hojas/${result.data.id}`);
  }

  async function exportXlsx() {
    if (!workbook.current) return;
    const { writeXlsx } = await import("@/lib/spreadsheet/xlsx");
    download(new Blob([writeXlsx(workbook.current.content(), functions.current) as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${name}.xlsx`);
  }
  function exportCsv() {
    if (!workbook.current) return;
    const sheet = view.tabs.find((tab) => tab.id === view.active)?.name ?? "";
    download(csvBlob(workbook.current.shown().map((row) => row.map(escapeCsvCell).join(",")).join("\n")), `${name} - ${sheet}.csv`);
  }

  if (failed) return <div className="p-6"><LoadError message={failed} detail="Puedes reintentar o volver a la lista de archivos." onRetry={() => void load()} /><Button variant="outline" className="mt-3" onClick={() => router.push("/hojas")}>Ver mis hojas</Button></div>;

  const editable = !!file?.canEdit;
  const book = ready ? workbook.current : null;
  const bar = book && <CellBar info={info} editable={editable} phone={phone} field={cellField} onCommit={(cell, value) => book.setValue(cell, value)} onNext={() => book.selectNext()}
    onDone={() => { if (phone) cellField.current?.blur(); else book.focus(); }} />;
  const visibilityItems = (close: () => void) => VISIBILITIES.map((option) =>
    <MenuItem key={option} checked={option === visibility} onClick={() => { close(); void share(option); }}>{VISIBILITY_LABELS[option]}</MenuItem>);
  const downloadItems = (close: () => void) => <>
    <MenuItem onClick={() => { close(); void exportXlsx(); }}><FileSpreadsheet className="h-4 w-4" />Excel, con fórmulas (.xlsx)</MenuItem>
    <MenuItem onClick={() => { close(); exportCsv(); }}><Table2 className="h-4 w-4" />Solo esta hoja (.csv)</MenuItem>
  </>;
  const toggleSearch = () => { if (searching) workbook.current?.search(""); setSearching(!searching); };
  const status = !editable ? "Solo lectura" : state === "saving" ? "Guardando…" : state === "dirty" ? "Cambios sin guardar" : state === "error" ? `No se guardó. ${conflict ? "" : saveError}` : "Guardado";
  return <div data-no-guide className="flex h-full flex-col overflow-hidden">
    <header className="flex shrink-0 items-center gap-1 border-b bg-background px-2 py-1.5 group-data-[keyboard=true]/shell:hidden sm:gap-2 sm:px-4 sm:py-2">
      <Button variant="ghost" size="icon" className="shrink-0" title="Volver a Hojas de cálculo" aria-label="Volver a Hojas de cálculo" onClick={() => void save().finally(() => router.push("/hojas"))}><ArrowLeft className="h-4 w-4" /></Button>
      <div className="flex min-w-0 flex-1 flex-col sm:flex-row sm:items-center sm:gap-2">
        <input aria-label="Nombre del archivo" value={name} maxLength={SHEET_LIMITS.name} readOnly={!editable} onChange={(event) => { setName(event.target.value); saving.current.name = event.target.value; touched(); }}
          className="h-7 min-w-0 truncate rounded-lg border border-transparent bg-transparent px-1.5 text-base font-semibold hover:border-border focus:border-border-strong focus:outline-none sm:h-9 sm:max-w-md sm:flex-1 sm:px-2" />
        {file && <span role="status" className={cn("truncate pl-2 text-xs", state === "error" ? "text-danger-text" : "text-text-2")}>
          {!editable && <Eye className="mr-1 inline h-3.5 w-3.5" />}{status}
          {state === "error" && !conflict && <button type="button" className="ml-1 underline" onClick={() => void save()}>Reintentar</button>}
        </span>}
      </div>
      <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
        {phone ? <>
          {book && editable && <>
            <PhoneButton label="Deshacer" onClick={() => book.undo()}><Undo2 className="h-5 w-5" /></PhoneButton>
            <PhoneButton label="Rehacer" onClick={() => book.redo()}><Redo2 className="h-5 w-5" /></PhoneButton>
            <PhoneButton label="Formato" pressed={formatting} onClick={() => setFormatting(!formatting)}><Type className="h-5 w-5" /></PhoneButton>
          </>}
          <Menu label="Más opciones" disabled={!ready} width={270} className="h-10 w-10 justify-center px-0" icon={<MoreVertical className="h-5 w-5" />}>{(close) => <>
            <MenuItem onClick={() => { close(); toggleSearch(); }}><Search className="h-4 w-4" />{searching ? "Quitar búsqueda" : "Buscar en la hoja"}</MenuItem>
            <p className="px-2.5 pb-1 pt-3 text-xs font-semibold text-text-2">Descargar</p>{downloadItems(close)}
            {file?.canManage && <><p className="px-2.5 pb-1 pt-3 text-xs font-semibold text-text-2">Quién puede abrirla</p>{visibilityItems(close)}</>}
          </>}</Menu>
        </> : <>
          <Button variant="ghost" size="icon" aria-label="Buscar en la hoja" title="Buscar en la hoja" aria-pressed={searching} onClick={toggleSearch}><Search className="h-4 w-4" /></Button>
          {file?.canManage && <Menu label="Compartir" width={260} icon={<><Users className="h-4 w-4" /><span>{visibility === "private" ? "Compartir" : "Compartido"}</span></>}>{visibilityItems}</Menu>}
          <Menu label="Descargar" disabled={!ready} width={250} icon={<><Download className="h-4 w-4" /><span>Descargar</span></>}>{downloadItems}</Menu>
        </>}
      </div>
    </header>
    {conflict && <div role="alert" className="flex shrink-0 flex-wrap items-center gap-2 border-b border-warning-soft bg-warning-tint px-4 py-2 text-sm text-warning-text">
      <span className="mr-auto">{conflict.message} Tus últimos cambios siguen en esta pantalla.</span>
      <Button size="sm" variant="outline" onClick={() => void saveCopy()}>Guardar mis cambios en una copia</Button>
      {!conflict.missing && <Button size="sm" variant="outline" onClick={() => { saving.current.savedEdits = saving.current.edits; void load(); }}>Abrir la versión actual</Button>}
    </div>}
    {book && editable && (!phone || formatting) && <Toolbar phone={phone} workbook={book} info={info} freeze={view.freeze} filters={view.filters} onColumn={() => setDialog("column")} onComment={() => setDialog("comment")} />}
    {searching && <div className="shrink-0 border-b bg-background px-2 py-1.5 sm:px-4"><input autoFocus aria-label="Texto a buscar" placeholder="Mostrar solo las filas que contienen…" onChange={(event) => workbook.current?.search(event.target.value)} className="h-9 w-full rounded-lg border bg-background px-3 text-sm [@media(pointer:coarse)]:text-base" /></div>}
    {!phone && bar}
    {notice && <p role="status" className="shrink-0 border-b border-info-soft bg-info-tint px-4 py-1.5 text-xs text-info-text">{notice}</p>}
    <div ref={host} className="sheet-host">{!ready && <p className="flex items-center gap-2 p-6 text-sm text-text-2"><Loader2 className="h-4 w-4 animate-spin" />Abriendo la hoja…</p>}</div>
    {phone && bar}
    {book && <SheetTabs workbook={book} tabs={view.tabs} active={view.active} info={info} editable={editable} />}
    {dialog === "comment" && info && <CommentDialog info={info} onClose={() => setDialog(null)} onSave={(text) => { setDialog(null); book?.setComment(text); }} />}
    {dialog === "column" && info && <ColumnDialog info={info} onClose={() => setDialog(null)} onSave={(column) => { setDialog(null); book?.setColumn(column); }} />}
  </div>;
}

function PhoneButton({ label, pressed, onClick, children }: { label: string; pressed?: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" title={label} aria-label={label} aria-pressed={pressed} onClick={onClick}
    className={cn("inline-flex h-10 w-10 items-center justify-center rounded-md", pressed && "bg-brand-soft text-brand-text")}>{children}</button>;
}
