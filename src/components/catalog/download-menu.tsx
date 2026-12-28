"use client";

import { ChevronDown, Download, FileText, Megaphone } from "lucide-react";
import { Menu, MenuItem } from "@/components/spreadsheets/menu";

export function DownloadMenu({
  onFicha,
  onFlyer,
  disabled = false,
  label = "Descargar",
  compact = false,
}: {
  onFicha: () => void;
  onFlyer: () => void;
  disabled?: boolean;
  label?: string;
  compact?: boolean;
}) {
  return <div className="inline-flex" onClick={(event) => event.stopPropagation()}>
    <Menu
      label={`${label}: elegir archivo`}
      disabled={disabled}
      icon={<>{compact ? <Download className="h-4 w-4" /> : label}<ChevronDown className="h-3.5 w-3.5" /></>}
      className={compact ? "max-md:h-11" : "border bg-card text-sm"}
    >
      {(close) => <>
        <MenuItem onClick={() => { close(); onFicha(); }}><FileText className="h-4 w-4 shrink-0" /> Ficha técnica PDF</MenuItem>
        <MenuItem onClick={() => { close(); onFlyer(); }}><Megaphone className="h-4 w-4 shrink-0" /> Volante publicitario</MenuItem>
      </>}
    </Menu>
  </div>;
}
