"use client";

import {
  AlignCenter, AlignLeft, AlignRight, AlignVerticalJustifyCenter, ArrowDownAZ, ArrowUpAZ, Baseline, Bold, Columns3, Eraser, Filter, Italic, MessageSquare,
  PaintBucket, PanelLeft, Redo2, Rows3, Sigma, Square, Strikethrough, TableCellsMerge, Underline, Undo2, WrapText, type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { NUMBER_FORMAT_LABELS, NUMBER_FORMATS } from "@/lib/spreadsheet/format";
import { FORMULA_HELP } from "@/lib/spreadsheet/functions";
import { FONTS, FORMAT_PROPERTY, styleFormat } from "@/lib/spreadsheet/model";
import { cn } from "@/lib/utils";
import { Menu, MenuItem } from "./menu";
import type { SelectionInfo, Workbook } from "./workbook";

/** Colores que la persona pone a sus celdas: son datos del archivo, no de la interfaz. */
const TEXT_COLORS = ["#171717", "#737373", "#b91c1c", "#b45309", "#15803d", "#0d9488", "#1d4ed8", "#7c3aed", "#be185d", "#ffffff"];
const FILL_COLORS = ["#fef3c7", "#fed7aa", "#fecaca", "#fbcfe8", "#e9d5ff", "#bfdbfe", "#99f6e4", "#bbf7d0", "#e5e5e5", "#ffffff", "#f59e0b", "#ef4444", "#8b5cf6", "#3b82f6", "#22c55e"];
const SIZES = [10, 11, 12, 13, 14, 16, 18, 20, 24, 28, 32];
const QUICK = [["SUMA", "Suma"], ["PROMEDIO", "Promedio"], ["CONTAR", "Contar números"], ["MAX", "Máximo"], ["MIN", "Mínimo"]] as const;

export function Toolbar({ workbook, info, freeze, filters, phone, onColumn, onComment }: {
  phone: boolean; workbook: Workbook; info: SelectionInfo | null; freeze: number; filters: boolean; onColumn: () => void; onComment: () => void;
}) {
  const style = info?.style ?? {};
  /** El foco vuelve a la rejilla para seguir con el teclado. */
  const run = (action: () => void) => () => { action(); if (!phone) workbook.focus(); };
  const icon = (Icon: LucideIcon, label: string, action: () => void, pressed?: boolean) =>
    <button type="button" title={label} aria-label={label} aria-pressed={pressed} onClick={run(action)}
      className={cn("inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:bg-accent", pressed && "bg-brand-soft text-brand-text")}><Icon className="h-4 w-4" /></button>;
  const palette = (colors: string[], choose: (color: string) => void, clear: string, close: () => void): ReactNode => <>
    <div className="grid grid-cols-5 gap-1.5 p-1.5">{colors.map((color) => <button key={color} type="button" aria-label={`Color ${color}`} style={{ background: color }}
      onClick={run(() => { choose(color); close(); })} className="h-8 rounded-md border border-border-strong" />)}</div>
    <MenuItem onClick={run(() => { choose(""); close(); })}>{clear}</MenuItem>
  </>;
  const select = "h-8 shrink-0 rounded-md border bg-background px-1.5 text-xs";

  return <div role="toolbar" aria-label="Formato de la hoja" className="no-scrollbar flex shrink-0 items-center gap-0.5 overflow-x-auto overscroll-x-contain border-b max-sm:flex-wrap bg-background px-2 py-1.5 sm:px-4">
    {!phone && <>
      {icon(Undo2, "Deshacer (Ctrl + Z)", () => workbook.undo())}
      {icon(Redo2, "Rehacer (Ctrl + Y)", () => workbook.redo())}
      <Divider />
    </>}
    <select aria-label="Formato de número" className={cn(select, "w-32")} value={styleFormat(style[FORMAT_PROPERTY])}
      onChange={(event) => run(() => workbook.setStyle({ [FORMAT_PROPERTY]: event.target.value === "auto" ? "" : event.target.value }))()}>
      {NUMBER_FORMATS.map((format) => <option key={format} value={format}>{NUMBER_FORMAT_LABELS[format]}</option>)}
    </select>
    <select aria-label="Letra" className={cn(select, "ml-1 w-[88px]")} value={style["font-family"]?.replaceAll('"', "") ?? ""}
      onChange={(event) => run(() => workbook.setStyle({ "font-family": event.target.value }))()}>
      <option value="">Normal</option>{FONTS.map((font) => <option key={font} value={font}>{font}</option>)}
    </select>
    <select aria-label="Tamaño de letra" className={cn(select, "ml-1 w-[68px]")} value={parseInt(style["font-size"] ?? "13", 10)}
      onChange={(event) => run(() => workbook.setStyle({ "font-size": event.target.value === "13" ? "" : `${event.target.value}px` }))()}>
      {SIZES.map((size) => <option key={size}>{size}</option>)}
    </select>
    <Divider />
    {icon(Bold, "Negrita (Ctrl + B)", () => workbook.toggleStyle("font-weight", "bold"), !!style["font-weight"])}
    {icon(Italic, "Cursiva (Ctrl + I)", () => workbook.toggleStyle("font-style", "italic"), !!style["font-style"])}
    {icon(Underline, "Subrayado (Ctrl + U)", () => workbook.toggleStyle("text-decoration", "underline"), style["text-decoration"] === "underline")}
    {icon(Strikethrough, "Tachado", () => workbook.toggleStyle("text-decoration", "line-through"), style["text-decoration"] === "line-through")}
    <Menu label="Color del texto" icon={<Baseline className="h-4 w-4" />} width={210}>{(close) => palette(TEXT_COLORS, (color) => workbook.setStyle({ color }), "Color automático", close)}</Menu>
    <Menu label="Color de relleno" icon={<PaintBucket className="h-4 w-4" />} width={210}>{(close) => palette(FILL_COLORS,
      // Los rellenos son claros: sin color de letra propio, en tema oscuro el texto sería blanco sobre pastel.
      (color) => workbook.setStyle({ "background-color": color, ...(color && !style.color ? { color: "#171717" } : {}), ...(!color && style.color === "rgb(23, 23, 23)" ? { color: "" } : {}) }), "Sin relleno", close)}</Menu>
    <Menu label="Bordes" icon={<Square className="h-4 w-4" />} width={190}>{(close) => ([["all", "Todos los bordes"], ["outer", "Solo el contorno"], ["none", "Sin bordes"]] as const).map(([kind, label]) =>
      <MenuItem key={kind} onClick={run(() => { workbook.setBorders(kind); close(); })}>{label}</MenuItem>)}</Menu>
    <Divider />
    {icon(AlignLeft, "Alinear a la izquierda", () => workbook.setStyle({ "text-align": "left" }), style["text-align"] === "left")}
    {icon(AlignCenter, "Centrar", () => workbook.setStyle({ "text-align": "center" }), style["text-align"] === "center")}
    {icon(AlignRight, "Alinear a la derecha", () => workbook.setStyle({ "text-align": "right" }), style["text-align"] === "right")}
    <Menu label="Alineación vertical" icon={<AlignVerticalJustifyCenter className="h-4 w-4" />} width={150}>{(close) => ([["top", "Arriba"], ["middle", "En medio"], ["bottom", "Abajo"]] as const).map(([value, label]) =>
      <MenuItem key={value} checked={style["vertical-align"] === value} onClick={run(() => { workbook.setStyle({ "vertical-align": value }); close(); })}>{label}</MenuItem>)}</Menu>
    {icon(WrapText, "Ajustar el texto a la celda", () => workbook.toggleStyle("white-space", "pre-wrap"), !!style["white-space"])}
    {icon(TableCellsMerge, info?.merged ? "Separar celdas" : "Combinar celdas", () => workbook.toggleMerge(), !!info?.merged)}
    {icon(Eraser, "Quitar formato", () => workbook.clearFormat())}
    <Divider />
    <Menu label="Filas" icon={<><Rows3 className="h-4 w-4" /><span className="max-2xl:hidden">Filas</span></>} width={190}>{(close) => <>
      <MenuItem onClick={run(() => { workbook.insert("row"); close(); })}>Insertar arriba</MenuItem>
      <MenuItem danger onClick={run(() => { close(); workbook.remove("row"); })}>Eliminar seleccionadas</MenuItem>
    </>}</Menu>
    <Menu label="Columnas" icon={<><Columns3 className="h-4 w-4" /><span className="max-2xl:hidden">Columnas</span></>} width={230}>{(close) => <>
      <MenuItem disabled={!info} onClick={() => { close(); onColumn(); }}>Título y tipo de columna…</MenuItem>
      <MenuItem onClick={run(() => { workbook.insert("col"); close(); })}>Insertar a la izquierda</MenuItem>
      <MenuItem danger onClick={run(() => { close(); workbook.remove("col"); })}>Eliminar seleccionadas</MenuItem>
    </>}</Menu>
    {icon(ArrowDownAZ, "Ordenar de menor a mayor", () => workbook.sort(false))}
    {icon(ArrowUpAZ, "Ordenar de mayor a menor", () => workbook.sort(true))}
    {icon(Filter, filters ? "Quitar filtros" : "Poner filtros", () => workbook.toggleFilters(), filters)}
    {icon(PanelLeft, freeze ? "Soltar columnas fijas" : "Fijar columnas hasta aquí", () => workbook.toggleFreeze(), freeze > 0)}
    <button type="button" title="Comentario" aria-label="Comentario" disabled={!info} onClick={onComment} className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:bg-accent disabled:opacity-40"><MessageSquare className="h-4 w-4" /></button>
    <Divider />
    <Menu label="Fórmulas" icon={<><Sigma className="h-4 w-4" /><span className="max-2xl:hidden">Fórmulas</span></>} width={320}>{(close) => <>
      <div className="grid grid-cols-2 gap-0.5">{QUICK.map(([name, label]) => <MenuItem key={name} onClick={run(() => { workbook.insertFunction(name); close(); })}>{label}</MenuItem>)}</div>
      <p className="px-2.5 pb-1 pt-3 text-xs font-semibold text-text-2">Escríbelas en una celda, empezando con =</p>
      <ul className="space-y-1.5 px-2.5 pb-2">{FORMULA_HELP.map((item) => <li key={item.name} className="text-xs"><code className="select-all font-mono text-brand-text">{item.example}</code><br /><span className="text-text-2">{item.what}</span></li>)}</ul>
    </>}</Menu>
  </div>;
}

const Divider = () => <span aria-hidden className="mx-0.5 h-5 w-px max-sm:hidden shrink-0 bg-border" />;
