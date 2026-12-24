"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { COLUMN_TYPE_LABELS, COLUMN_TYPES, SHEET_LIMITS, type ColumnType } from "@/lib/spreadsheet/model";
import type { SelectionInfo } from "./workbook";

export function Dialog({ title, onClose, onSubmit, submit, children }: { title: string; onClose: () => void; onSubmit?: () => void; submit?: string; children: ReactNode }) {
  const send = (event: FormEvent) => { event.preventDefault(); onSubmit?.(); };
  return <div className="sheet-overlay fixed inset-0 z-50 flex items-center justify-center bg-overlay p-4" onClick={onClose} onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}>
    <form role="dialog" aria-modal="true" aria-label={title} onSubmit={send} onClick={(event) => event.stopPropagation()} className="sheet w-full max-w-md rounded-xl border bg-card p-5 shadow-xl">
      <div className="sheet-head mb-4 flex items-center justify-between"><h2 className="font-semibold">{title}</h2><Button type="button" variant="ghost" size="icon" aria-label="Cerrar" onClick={onClose}><X className="h-4 w-4" /></Button></div>
      <div className="space-y-4">{children}</div>
      {submit && <div className="sheet-foot mt-5 flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancelar</Button><Button type="submit">{submit}</Button></div>}
    </form>
  </div>;
}

export function CommentDialog({ info, onSave, onClose }: { info: SelectionInfo; onSave: (text: string) => void; onClose: () => void }) {
  const [text, setText] = useState(info.comment);
  return <Dialog title={`Comentario en ${info.name}`} submit="Guardar comentario" onClose={onClose} onSubmit={() => onSave(text)}>
    <Textarea autoFocus aria-label="Comentario" value={text} maxLength={SHEET_LIMITS.comment} rows={4} onChange={(event) => setText(event.target.value)} placeholder="Déjalo vacío para quitarlo" />
  </Dialog>;
}

export function ColumnDialog({ info, onSave, onClose }: { info: SelectionInfo; onSave: (column: SelectionInfo["column"]) => void; onClose: () => void }) {
  const [title, setTitle] = useState(info.column.title);
  const [type, setType] = useState<ColumnType>(info.column.type);
  const [options, setOptions] = useState(info.column.options.join("\n"));
  const list = [...new Set(options.split("\n").map((option) => option.trim().slice(0, 80)).filter(Boolean))].slice(0, SHEET_LIMITS.options);
  const [error, setError] = useState("");
  const save = () => type === "dropdown" && !list.length ? setError("Escribe al menos una opción.") : onSave({ title, type, options: list });
  return <Dialog title="Título y tipo de columna" submit="Aplicar" onClose={onClose} onSubmit={save}>
    <div className="space-y-1.5"><Label htmlFor="columna-titulo">Título</Label><Input id="columna-titulo" autoFocus value={title} maxLength={SHEET_LIMITS.title} onChange={(event) => setTitle(event.target.value)} placeholder="Si lo dejas vacío se ve la letra" /></div>
    <div className="space-y-1.5"><Label htmlFor="columna-tipo">Tipo</Label>
      <select id="columna-tipo" value={type} onChange={(event) => setType(event.target.value as ColumnType)} className="h-9 w-full rounded-lg border bg-background px-3 text-sm">{COLUMN_TYPES.map((item) => <option key={item} value={item}>{COLUMN_TYPE_LABELS[item]}</option>)}</select></div>
    {type === "dropdown" && <div className="space-y-1.5"><Label htmlFor="columna-opciones">Opciones, una por renglón</Label><Textarea id="columna-opciones" rows={6} value={options} onChange={(event) => { setOptions(event.target.value); setError(""); }} /></div>}
    {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
    <p className="text-xs text-text-2">Al aplicar se reinicia el historial de Deshacer de esta hoja.</p>
  </Dialog>;
}
