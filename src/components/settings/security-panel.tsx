"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DataFields } from "@/components/ui/data-fields";
import { CheckCircle2, ExternalLink, RefreshCw, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LEGAL_LINKS } from "@/lib/legal";
import { SEVERITY_LABEL, solutionFor, type SecurityFinding, type SecurityOverview, type Severity } from "@/lib/security-report";

const API = "/api/admin/security";
const DAY_MS = 24 * 3_600_000;
const TONE: Record<Severity, string> = {
  critica: "border-danger-soft bg-danger-tint text-danger-text",
  alta: "border-danger-soft bg-danger-tint text-danger-text",
  media: "border-warning-soft bg-warning-tint text-warning-text",
  baja: "border-border bg-subtle text-text-2",
};
const when = (iso: string) => new Date(iso).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" });
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function Finding({ finding }: { finding: SecurityFinding }) {
  return (
    <li className="space-y-2 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="break-all font-bold">{finding.package}</span>
        <Badge variant="outline" className={finding.resolvedAt ? "border-success-soft bg-success-tint text-success-text" : TONE[finding.severity]}>
          {finding.resolvedAt ? "Resuelta" : SEVERITY_LABEL[finding.severity]}
        </Badge>
      </div>
      <p className="break-words text-sm" lang="en">{finding.summary}</p>
      {!finding.resolvedAt && <p className="text-sm"><strong>Cómo se soluciona:</strong> {solutionFor(finding)}</p>}
      <p className="text-sm text-text-2">
        Detectada el {when(finding.firstSeen)}{finding.resolvedAt && ` · resuelta el ${when(finding.resolvedAt)}`}
      </p>
      <a href={finding.url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold underline underline-offset-4">
        {finding.id}<ExternalLink className="h-3.5 w-3.5" aria-label="Se abre en otra pestaña" />
      </a>
    </li>
  );
}

/** Vulnerabilidades conocidas, ajustes de la instalación e historial. Solo para quien opera la instancia. */
export function SecurityPanel() {
  const [data, setData] = useState<SecurityOverview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const automatic = useRef(false);

  const load = useCallback(async (method: "GET" | "POST") => {
    const response = await fetch(API, { method, cache: "no-store" }).catch(() => null);
    const json = await response?.json().catch(() => null) as (SecurityOverview & { error?: { message?: string } }) | null;
    if (!response?.ok || !json) { setError(json?.error?.message ?? "No se completó. Revisa tu conexión."); return null; }
    setError("");
    setData(json);
    return json;
  }, []);
  const scan = useCallback(async () => {
    setBusy(true);
    await load("POST");
    setBusy(false);
  }, [load]);

  // Al abrir se revisa sola si la última revisión tiene más de un día.
  useEffect(() => {
    void load("GET").then((current) => {
      const last = current?.scans[0];
      if (!current || automatic.current || (last && Date.now() - Date.parse(last.at) < DAY_MS)) return;
      automatic.current = true;
      void scan();
    });
  }, [load, scan]);

  const last = data?.scans[0];
  const open = data?.findings.filter((item) => !item.resolvedAt) ?? [];
  const resolved = data?.findings.filter((item) => item.resolvedAt) ?? [];
  const pending = data?.checks.filter((item) => !item.ok) ?? [];

  return (
    <div className="space-y-4" data-security-panel>
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0">
          <div>
            <CardTitle className="text-lg font-bold">Seguridad</CardTitle>
            <p className="text-sm text-text-2">{last ? `Última revisión: ${when(last.at)} · ${last.packages} librerías` : busy ? "Revisando por primera vez…" : "Todavía no se ha revisado."}</p>
          </div>
          <Button className="min-h-11" variant="outline" disabled={busy} onClick={() => void scan()}>
            <RefreshCw className={`mr-2 h-4 w-4 ${busy ? "animate-spin" : ""}`} />{busy ? "Revisando…" : "Revisar ahora"}
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {error && <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">{error}</p>}
          {last && (
            <p role="status" className={`flex items-start gap-2 rounded-lg border p-3 font-semibold ${open.length ? "border-warning-soft bg-warning-tint text-warning-text" : "border-success-soft bg-success-tint text-success-text"}`}>
              {open.length ? <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden /> : <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />}
              {open.length ? `${plural(open.length, "vulnerabilidad conocida", "vulnerabilidades conocidas")} por resolver` : "Sin avisos en osv.dev"}
            </p>
          )}
          {open.length > 0 && <ul className="divide-y rounded-lg border">{open.map((item) => <Finding key={`${item.id}${item.package}`} finding={item} />)}</ul>}
          <p className="text-sm text-text-2">Compara las librerías con osv.dev, una base abierta que puede tardar días en incluir un aviso nuevo. Revisa también la lista de Hostinger: hPanel → tu sitio → Vulnerabilidades. Si allá aparece algo, vale aunque aquí no salga.</p>
        </CardContent>
      </Card>

      {data && (
        <Card>
          <CardHeader><CardTitle className="text-base font-bold">Ajustes de la instalación <span className="font-normal text-text-2">{pending.length ? `${pending.length} por atender` : "todo bien"}</span></CardTitle></CardHeader>
          <CardContent>
            <ul className="divide-y rounded-lg border">
              {[...data.checks].sort((a, b) => Number(a.ok) - Number(b.ok)).map((item) => (
                <li key={item.key} className="flex gap-3 p-3">
                  {item.ok ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success-text" aria-label="Bien" /> : <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-warning-text" aria-label="Por atender" />}
                  <div className="min-w-0 text-sm">
                    <p className="font-bold">{item.title}</p>
                    <p className="text-text-2">{item.detail}</p>
                    {!item.ok && <ol className="mt-2 list-decimal space-y-1 pl-5">{item.steps.map((step) => <li key={step}>{step}</li>)}</ol>}
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle className="text-base font-bold">Documentos legales</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p className="text-text-2">Borradores para comercializar el CRM. Solo tú los ves hasta que un abogado los revise y se publiquen.</p>
          <ul>{LEGAL_LINKS.map((item) => <li key={item.slug}><a href={`/legal/${item.slug}`} target="_blank" className="inline-flex min-h-11 items-center gap-1 font-semibold underline underline-offset-4">{item.label}<ExternalLink className="h-3.5 w-3.5" aria-label="Se abre en otra pestaña" /></a></li>)}</ul>
        </CardContent>
      </Card>

      {data && data.scans.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="text-base font-bold">Historial</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <ul className="divide-y rounded-lg border text-sm">
              {data.scans.slice(0, 10).map((item) => (
                <li key={item.at} className="p-3">
                  <span className="font-semibold">{when(item.at)}</span>
                  <DataFields className="mt-1.5" columns={3} items={[
                    { label: "Abiertas", value: item.open },
                    { label: "Nuevas", value: item.added },
                    { label: "Resueltas", value: item.resolved },
                  ]} />
                </li>
              ))}
            </ul>
            {resolved.length > 0 && (
              <details>
                <summary className="w-fit cursor-pointer text-sm font-semibold">Ver {plural(resolved.length, "resuelta", "resueltas")}</summary>
                <ul className="mt-2 divide-y rounded-lg border">{resolved.map((item) => <Finding key={`${item.id}${item.package}`} finding={item} />)}</ul>
              </details>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
