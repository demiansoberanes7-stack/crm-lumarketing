"use client";

import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { CheckCircle2, Clock3, Link2, Send, Trash2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { STATUS_LABELS } from "@/components/quotes/shared";
import { taskRequest } from "@/components/tasks/api";

/**
 * Cotizaciones anidadas en un proyecto que ya existe.
 *
 * El vínculo cotización → proyecto solo se podía hacer al CREAR el proyecto; si
 * la cotización llegaba después (una ampliación, una segunda etapa) no había
 * dónde anidarla y el expediente quedaba sin su respaldo comercial. Aquí se
 * anida y se desanida sin tocar los importes de ninguno de los dos lados.
 */

type NestedQuote = {
  quoteId: string;
  quoteNumber: string;
  status: string;
  total: number;
  currency: string;
  contactName: string | null;
  linkedAt: string;
};

type Candidate = {
  id: string;
  quoteNumber: string;
  status: string;
  total: number;
  currency: string;
  contactName: string | null;
};

function quoteTone(status: string): { card: string; badge: string; icon: ReactNode } {
  if (status === "accepted") return { card: "border-success-soft bg-success-tint/50", badge: "bg-success-tint text-success-text", icon: <CheckCircle2 className="h-4 w-4 text-success-text" /> };
  if (status === "rejected") return { card: "border-danger-soft bg-danger-tint/50", badge: "bg-danger-tint text-danger-text", icon: <XCircle className="h-4 w-4 text-danger-text" /> };
  if (status === "sent") return { card: "border-info-soft bg-info-tint/50", badge: "bg-info-tint text-info", icon: <Send className="h-4 w-4 text-info" /> };
  return { card: "border-warning-soft bg-warning-tint/50", badge: "bg-warning-tint text-warning-text", icon: <Clock3 className="h-4 w-4 text-warning-text" /> };
}

function formatAmount(amount: number, currency: string): string {
  return new Intl.NumberFormat("es-MX", { style: "currency", currency }).format(amount / 100);
}

export function ProjectQuotesCard({ projectId, canLink = true }: { projectId: string; canLink?: boolean }) {
  const [quotes, setQuotes] = useState<NestedQuote[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await taskRequest<{ quotes: NestedQuote[] }>(
        `/api/projects/${projectId}/quotes`
      );
      setQuotes(res.quotes);
    } catch {
      // Sin vínculo no hay sección: el proyecto sigue legible.
    }
  }, [projectId]);

  useEffect(() => { void load(); }, [load]);

  async function openPicker() {
    if (!canLink) return;
    setPicking(true); setError("");
    try {
      const res = await taskRequest<{ quotes: Candidate[] }>("/api/quotes?forProject=1&limit=100");
      setCandidates(res.quotes);
      setPicked(res.quotes[0]?.id ?? "");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron listar las cotizaciones");
    }
  }

  async function link() {
    if (!picked || !canLink) return;
    setBusy(true); setError("");
    try {
      await taskRequest(`/api/projects/${projectId}/quotes`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ quoteId: picked }),
      });
      setPicking(false);
      setPicked("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo anidar la cotización");
    } finally {
      setBusy(false);
    }
  }

  async function unlink(quoteId: string) {
    setBusy(true); setError("");
    try {
      await taskRequest(`/api/projects/${projectId}/quotes/${quoteId}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo desanidar la cotización");
    } finally {
      setBusy(false);
    }
  }

  const totals = [...quotes.reduce((sum, quote) => sum.set(quote.currency, (sum.get(quote.currency) ?? 0) + quote.total), new Map<string, number>())];

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-3">
        <div>
          <CardTitle className="text-sm">Cotizaciones anidadas</CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            Una cotización pertenece a un solo proyecto; anidar no duplica ni modifica importes.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {!!quotes.length && <span className="flex flex-wrap justify-end gap-1.5">{totals.map(([currency, amount]) => <span key={currency} className="rounded-full bg-success-tint px-2.5 py-1 text-xs font-bold text-success-text">{formatAmount(amount, currency)}</span>)}</span>}
          {!picking && canLink && <Button variant="outline" size="sm" disabled={busy} onClick={() => void openPicker()}><Link2 className="mr-1.5 h-4 w-4" /> Anidar cotización</Button>}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {!canLink && <p className="rounded-md border border-info-soft bg-info-tint px-3 py-2 text-xs text-info">Crea la primera tarea del proyecto para habilitar nuevas cotizaciones. Las cotizaciones ya vinculadas siguen visibles.</p>}

        {quotes.length ? (
          <ul className="space-y-2">
            {quotes.map((q) => (
              <li key={q.quoteId} className={`flex items-center gap-3 rounded-lg border px-3 py-2 text-sm ${quoteTone(q.status).card}`}>
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-background">{quoteTone(q.status).icon}</span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-foreground">
                    {q.quoteNumber}
                    {q.contactName ? <span className="text-muted-foreground"> — {q.contactName}</span> : null}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Anidada {new Date(q.linkedAt).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" })}
                  </p>
                </div>
                <Badge className={quoteTone(q.status).badge}>
                  {STATUS_LABELS[q.status] ?? q.status}
                </Badge>
                <span className="whitespace-nowrap font-bold text-success-text">{formatAmount(q.total, q.currency)}</span>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Desanidar ${q.quoteNumber}`}
                  disabled={busy}
                  onClick={() => void unlink(q.quoteId)}
                >
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Sin cotizaciones anidadas</p>
        )}

        {picking && (
          <div className="flex flex-col gap-2 rounded-md border border-dashed p-3 sm:flex-row sm:flex-wrap sm:items-end">
            <div className="w-full min-w-0 sm:flex-1">
              <label className="text-xs text-muted-foreground" htmlFor="quote-picker">
                Cotización disponible (sin proyecto)
              </label>
              <select
                id="quote-picker"
                className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm"
                value={picked}
                onChange={(e) => setPicked(e.target.value)}
              >
                {candidates.length === 0 && <option value="">No hay cotizaciones libres</option>}
                {candidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.quoteNumber} · {STATUS_LABELS[c.status] ?? c.status}
                    {c.contactName ? ` — ${c.contactName}` : ""} · {formatAmount(c.total, c.currency)}
                  </option>
                ))}
              </select>
            </div>
            <Button variant="outline" size="sm" disabled={busy || !picked || !canLink} onClick={() => void link()}>
              Anidar
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => { setPicking(false); setError(""); }}
            >
              Cancelar
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
