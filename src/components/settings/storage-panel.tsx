"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { confirmAction } from "@/components/ui/confirm";
import type { StorageReport } from "@/server/files/report";

const size = (value: number) => {
  let [amount, unit] = [value, 0];
  while (amount >= 1024 && unit < 4) { amount /= 1024; unit += 1; }
  return `${amount.toFixed(unit === 0 ? 0 : 1)} ${["B", "KB", "MB", "GB", "TB"][unit]}`;
};
const CATEGORIES: Record<string, string> = { chat: "Conversaciones", catalogo: "Inventario", expedientes: "Expedientes", notas: "Notas de clientes", asesores: "Fotos de asesores", publicaciones: "Publicaciones", conocimiento: "Conocimiento de la IA", contratos: "Plantillas de contratos", marca: "Logotipos", sistema: "Sistema", otros: "Otros" };
const TRANSFERS: Record<string, string> = { original: "Originales", vista: "Vistas ligeras", miniatura: "Miniaturas", error: "No encontrados" };

/** Almacenamiento de toda la instancia. Informa y une copias; nunca borra originales. */
export function StoragePanel() {
  const [report, setReport] = useState<StorageReport | null>(null);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<"revisar" | "unir" | null>(null);

  const load = useCallback(async () => {
    const response = await fetch("/api/admin/storage", { cache: "no-store" }).catch(() => null);
    setFailed(!response?.ok);
    if (response?.ok) setReport(await response.json() as StorageReport);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function run(action: "revisar" | "unir") {
    if (action === "unir" && !(await confirmAction({ title: "¿Unir los archivos repetidos?", description: "Las copias idénticas de un mismo negocio ocuparán espacio una sola vez. Cada registro conserva su archivo y no se mezcla nada entre negocios.", confirmLabel: "Unir copias" }))) return;
    setBusy(action);
    setMessage("");
    const response = await fetch("/api/admin/storage", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) }).catch(() => null);
    setBusy(null);
    if (!response?.ok) { setMessage("No se pudo completar. Inténtalo de nuevo."); return; }
    const result = await response.json() as { shared: number; bytes: number; report: StorageReport };
    setReport(result.report);
    setMessage(action === "revisar" ? "Archivos revisados." : result.shared ? `Se unieron ${result.shared} copias y se liberaron ${size(result.bytes)}.` : "No había copias por unir.");
  }

  const sum = (key: "files" | "bytes" | "derivedFiles" | "derivedBytes" | "savedBytes" | "duplicates" | "duplicateBytes" | "orphans" | "orphanBytes" | "errors") => report?.organizations.reduce((total, row) => total + row[key], 0) ?? 0;
  const tiles: [string, string, string][] = [
    ["Almacenamiento total", size(sum("bytes") - sum("savedBytes") + sum("derivedBytes")), "Originales y versiones ligeras"],
    ["Originales", size(sum("bytes")), `${sum("files").toLocaleString("es-MX")} archivos`],
    ["Versiones ligeras", size(sum("derivedBytes")), `de ${sum("derivedFiles").toLocaleString("es-MX")} originales`],
    ["Espacio ahorrado", size(sum("savedBytes")), "Copias ya unidas"],
    ["Repetidos por unir", sum("duplicates").toLocaleString("es-MX"), size(sum("duplicateBytes"))],
    ["Sin registro que los use", sum("orphans").toLocaleString("es-MX"), size(sum("orphanBytes"))],
    ["Subidos", (report?.uploads ?? 0).toLocaleString("es-MX"), `en ${report?.days ?? 30} días`],
    ["Con error al leerse", sum("errors").toLocaleString("es-MX"), "Revisa el disco si no es cero"],
  ];

  return (
    <Card data-almacenamiento>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0">
        <CardTitle>Almacenamiento</CardTitle>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={busy !== null} onClick={() => void run("revisar")}>{busy === "revisar" ? "Revisando…" : "Revisar ahora"}</Button>
          {sum("duplicates") > 0 && <Button variant="outline" disabled={busy !== null} onClick={() => void run("unir")}>{busy === "unir" ? "Uniendo…" : "Unir repetidos"}</Button>}
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        <p aria-live="polite" className="text-sm text-muted-foreground">
          {message || (failed ? "No se pudo leer el almacenamiento." : !report ? "Cargando…" : report.indexedAt ? `Último cambio registrado: ${new Date(report.indexedAt).toLocaleString("es-MX")}. Se revisa cada 6 horas.` : "Todavía no se revisan los archivos. Pulsa «Revisar ahora».")}
        </p>
        {report && (
          <>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-4">
              {tiles.map(([name, value, note]) => <div key={name}><dt className="text-xs text-muted-foreground">{name}</dt><dd className="text-lg font-semibold tabular-nums">{value}</dd><dd className="text-xs text-muted-foreground">{note}</dd></div>)}
            </dl>
            <div className="grid gap-5 lg:grid-cols-2 [&>*]:min-w-0">
              <Table head={["Negocio", "Archivos", "Espacio"]} rows={report.organizations.map((row) => [row.name, row.files.toLocaleString("es-MX"), size(row.bytes + row.derivedBytes - row.savedBytes)])} />
              <Table head={["Tipo", "Archivos", "Espacio"]} rows={report.categories.map((row) => [CATEGORIES[row.category] ?? row.category, row.files.toLocaleString("es-MX"), size(row.bytes)])} />
              <Table head={[`Descargas, ${report.days} días`, "Veces", "Tráfico"]} rows={report.transfers.map((row) => [TRANSFERS[row.kind] ?? row.kind, row.requests.toLocaleString("es-MX"), size(row.bytes)])} />
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function Table({ head, rows }: { head: string[]; rows: string[][] }) {
  if (rows.length === 0) return null;
  return (
    <table className="w-full text-left text-sm">
      <thead><tr className="border-b text-xs text-muted-foreground">{head.map((name, at) => <th key={name} className={`py-2 ${at ? "text-right" : ""}`}>{name}</th>)}</tr></thead>
      <tbody>{rows.map((row) => <tr key={row[0]} className="border-b last:border-0">{row.map((cell, at) => <td key={at} className={`py-2 ${at ? "whitespace-nowrap pl-3 text-right tabular-nums" : "break-words"}`}>{cell}</td>)}</tr>)}</tbody>
    </table>
  );
}
