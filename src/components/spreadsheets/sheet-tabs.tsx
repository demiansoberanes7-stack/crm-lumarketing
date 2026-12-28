"use client";

import { useState } from "react";
import { ChevronDown, Plus } from "lucide-react";
import { SHEET_LIMITS } from "@/lib/spreadsheet/model";
import { cn } from "@/lib/utils";
import { Menu, MenuItem } from "./menu";
import type { SelectionInfo, Workbook } from "./workbook";

const number = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 2 });

export function SheetTabs({ workbook, tabs, active, info, editable }: { workbook: Workbook; tabs: { id: string; name: string }[]; active: string; info: SelectionInfo | null; editable: boolean }) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const finish = (id: string, name: string | null) => { setRenaming(null); if (name !== null) workbook.renameSheet(id, name); };

  return <div className="flex shrink-0 items-center gap-2 border-t group-data-[keyboard=true]/shell:hidden bg-background pb-[env(safe-area-inset-bottom)] pl-2 pr-3">
    <div data-no-swipe role="tablist" aria-label="Hojas del archivo" className="flex min-w-0 flex-1 items-center no-scrollbar gap-0.5 overflow-x-auto overscroll-x-contain py-1">
      {tabs.map((tab, index) => renaming === tab.id
        ? <input key={tab.id} autoFocus aria-label="Nombre de la hoja" defaultValue={tab.name} maxLength={SHEET_LIMITS.sheetName} onFocus={(event) => event.target.select()} onBlur={(event) => finish(tab.id, event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") finish(tab.id, null); }} className="h-8 w-36 shrink-0 rounded-md border bg-background px-2 text-[13px] [@media(pointer:coarse)]:text-base" />
        : <div key={tab.id} className={cn("flex shrink-0 items-center rounded-md", tab.id === active ? "bg-brand-soft text-brand-text" : "text-text-2 hover:bg-accent")}>
          <button type="button" role="tab" aria-selected={tab.id === active} onClick={() => workbook.open(tab.id)} onDoubleClick={() => { if (editable) setRenaming(tab.id); }} className="h-8 max-w-[200px] truncate px-3 text-[13px] font-medium">{tab.name}</button>
          {editable && tab.id === active && <Menu label={`Opciones de ${tab.name}`} icon={<ChevronDown className="h-3.5 w-3.5" />} className="px-1" width={200}>{(close) => deleting === tab.id
            ? <div className="p-1.5"><p className="px-1 pb-2 text-[13px]">¿Eliminar «{tab.name}» con todo su contenido? No se puede deshacer.</p>
              <MenuItem danger onClick={() => { close(); setDeleting(null); workbook.deleteSheet(tab.id); }}>Sí, eliminar hoja</MenuItem><MenuItem onClick={() => { setDeleting(null); close(); }}>No, conservarla</MenuItem></div>
            : <>
              <MenuItem onClick={() => { close(); setRenaming(tab.id); }}>Cambiar nombre</MenuItem>
              <MenuItem onClick={() => { close(); workbook.duplicateSheet(tab.id); }}>Duplicar</MenuItem>
              <MenuItem disabled={index === 0} onClick={() => { close(); workbook.moveSheet(tab.id, -1); }}>Mover a la izquierda</MenuItem>
              <MenuItem disabled={index === tabs.length - 1} onClick={() => { close(); workbook.moveSheet(tab.id, 1); }}>Mover a la derecha</MenuItem>
              <MenuItem danger disabled={tabs.length === 1} onClick={() => setDeleting(tab.id)}>Eliminar</MenuItem>
            </>}</Menu>}
        </div>)}
      {editable && <button type="button" title="Agregar hoja" aria-label="Agregar hoja" onClick={() => workbook.addSheet()} className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:bg-accent"><Plus className="h-4 w-4" /></button>}
    </div>
    {info?.summary && <p aria-live="polite" data-sheet-summary className="shrink-0 text-xs text-text-2 max-sm:hidden">Suma <b className="text-foreground">{number(info.summary.sum)}</b> · Promedio <b className="text-foreground">{number(info.summary.average)}</b> · Números <b className="text-foreground">{info.summary.count}</b></p>}
  </div>;
}
