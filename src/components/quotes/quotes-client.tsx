"use client";

import { useRemembered } from "@/lib/remembered";
import { Loading } from "@/components/ui/loading";
import { EmptyState } from "@/components/ui/empty-state";
import { useCallback, useEffect, useState } from "react";
import { FileText, Package, Archive, Trash2, RotateCcw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { AddButton } from "@/components/ui/add-button";
import { Button } from "@/components/ui/button";
import { NewQuoteDialog } from "./new-quote-dialog";
import { QuoteDetail } from "./quote-detail";
import { CatalogClient } from "@/components/catalog/catalog-client";
import { LoadError } from "@/components/load-error";
import { ModuleSearch } from "@/components/module-search";
import { PageHeader } from "@/components/page-header";
import { matchesAllTerms } from "@/lib/search";
import { QuoteItem, STATUS_LABELS, STATUS_VARIANT, formatQuoteCents, formatDate } from "./shared";
import { confirmAction, showProblem } from "@/components/ui/confirm";

interface Quote {
  id: string;
  quoteNumber: string;
  contactId: string | null;
  contactName: string | null;
  status: string;
  total: number;
  currency: string;
  items?: QuoteItem[];
  discountType: string | null;
  discountValue: string | null;
  taxRate: number;
  validDays: number;
  notes: string | null;
  createdAt: string;
  archivedAt: string | null;
}

type Tab = "active" | "archived";

export function QuotesClient({ chargeTax }: { chargeTax: boolean }) {
    const [listFailed, setListFailed] = useState(false);
  const [showNewQuote, setShowNewQuote] = useState(false);
  const [showCatalog, setShowCatalog] = useState(false);
  const [selectedQuoteId, setSelectedQuoteId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>("active");
  const [quotes, setQuotes, known] = useRemembered<Quote[]>("cotizaciones", [], activeTab === "active");
  const [query, setQuery] = useState("");

  const refetch = useCallback(async () => {
    const archived = activeTab === "archived" ? "&archived=1" : "";
    const res = await fetch(`/api/quotes?${archived}`).catch(() => null);
    if (!res?.ok) {
      setListFailed(true);
      return;
    }
    const data = (await res.json().catch(() => null)) as { quotes?: Quote[] } | null;
    if (!Array.isArray(data?.quotes)) {
      setListFailed(true);
      return;
    }
    setQuotes(data.quotes);
    setListFailed(false);
  }, [activeTab, setQuotes]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("q");
    if (q) setQuery(q);
  }, []);

  async function archiveQuote(id: string) {
    await fetch(`/api/quotes/${id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "archive" }),
    }).catch(() => null);
    void refetch();
  }

  async function unarchiveQuote(id: string) {
    await fetch(`/api/quotes/${id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "unarchive" }),
    }).catch(() => null);
    void refetch();
  }

  async function deleteQuote(id: string) {
    if (!(await confirmAction({ title: "¿Eliminar esta cotización permanentemente?", description: "Esta acción no se puede deshacer.", confirmLabel: "Eliminar cotización", tone: "danger" }))) return;
    const response = await fetch(`/api/quotes/${id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "delete" }),
    }).catch(() => null);
    if (!response?.ok) await showProblem("No se pudo eliminar la cotización", "Sigue en tu lista. Revisa tu conexión e intenta de nuevo.");
    void refetch();
  }

  const visibleQuotes = quotes.filter((quote) => matchesAllTerms(query, {
    text: [
      quote.quoteNumber,
      quote.contactName,
      quote.status,
      STATUS_LABELS[quote.status] ?? quote.status,
      quote.currency,
      formatQuoteCents(quote.total, quote.currency),
      String(Math.round(quote.total / 100)),
      quote.createdAt,
      formatDate(quote.createdAt),
      quote.notes,
       ...(Array.isArray(quote.items) ? quote.items : []).flatMap((item) => [item.name, item.description, String(item.quantity)]),
    ],
  }));

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        module="Comercial · Cotizador"
        title="Cotizador"
        phoneActive={activeTab === "archived"}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => setShowCatalog(true)}>
              <Package className="h-4 w-4" strokeWidth={1.8} />
              Inventario
            </Button>
            <AddButton onClick={() => setShowNewQuote(true)}>Crear cotización</AddButton>
          </>
        }
      />

      <div data-phone-extra className="flex gap-1 border-b px-4 sm:px-6">
        <button
          onClick={() => setActiveTab("active")}
          className={`px-3 py-2 text-sm font-medium transition-colors ${
            activeTab === "active"
              ? "border-b-2 border-foreground text-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          Cotizaciones
        </button>
        <button
          onClick={() => setActiveTab("archived")}
          className={`px-3 py-2 text-sm font-medium transition-colors ${
            activeTab === "archived"
              ? "border-b-2 border-foreground text-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Archive className="mr-1.5 inline h-4 w-4" />
          Archivados
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <ModuleSearch
          className="mb-4"
          value={query}
          onChange={setQuery}
          placeholder="Buscar folio, cliente, producto, estado o monto…"
          resultCount={visibleQuotes.length}
        />
        {listFailed && quotes.length === 0 ? (
          <LoadError
            message="No se pudo leer la lista de cotizaciones."
            detail="No es que no existan: la lista no llegó. Reintenta y, si sigue, avisa."
            onRetry={() => void refetch()}
          />
        ) : !known ? <Loading label="Cargando cotizaciones…" /> : visibleQuotes.length === 0 ? (
          query.trim() ? (
            <EmptyState icon={FileText} title={`Ninguna cotización coincide con «${query.trim()}»`} action={<Button size="sm" variant="outline" onClick={() => setQuery("")}>Quitar búsqueda</Button>} />
          ) : activeTab === "archived" ? (
            <EmptyState icon={Archive} title="Sin cotizaciones archivadas" description="Las que archives aparecerán aquí y podrás recuperarlas." />
          ) : (
            <EmptyState icon={FileText} title="Sin cotizaciones" description="Crea una y envíala a tu cliente por WhatsApp, Instagram o Messenger." action={<AddButton onClick={() => setShowNewQuote(true)}>Crear cotización</AddButton>} />
          )
        ) : (
          <ul className="space-y-2">
            {visibleQuotes.map((q) => (
              <li key={q.id}>
                {selectedQuoteId === q.id ? (
                  <QuoteDetail
                    quoteId={q.id}
                    onClose={() => setSelectedQuoteId(null)}
                    onUpdated={refetch}
                  />
                ) : (
                  <div className="flex items-center gap-2 rounded-lg border bg-card px-4 py-3 transition-colors hover:bg-accent">
                    <button
                      onClick={() => setSelectedQuoteId(q.id)}
                      className="flex min-w-0 flex-1 items-center gap-x-4 text-left max-md:flex-wrap max-md:gap-y-1"
                    >
                      <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium">{q.quoteNumber}</span>
                          <Badge variant={STATUS_VARIANT[q.status] ?? "secondary"}>
                            {STATUS_LABELS[q.status] ?? q.status}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {q.contactName ?? "Sin contacto"} · {formatDate(q.createdAt)}
                        </p>
                      </div>
                      <span className="shrink-0 text-sm font-semibold tabular-nums max-md:basis-full max-md:pl-9">{formatQuoteCents(q.total, q.currency)}</span>
                    </button>
                    <div className="flex shrink-0 gap-1">
                      {activeTab === "active" ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          title="Archivar"
                          onClick={() => void archiveQuote(q.id)}
                        >
                          <Archive className="h-4 w-4 text-muted-foreground" />
                        </Button>
                      ) : (
                        <>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            title="Restaurar"
                            onClick={() => void unarchiveQuote(q.id)}
                          >
                            <RotateCcw className="h-4 w-4 text-muted-foreground" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            title="Eliminar"
                            onClick={() => void deleteQuote(q.id)}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {showNewQuote && (
        <NewQuoteDialog
          chargeTax={chargeTax}
          onClose={() => setShowNewQuote(false)}
          onCreated={() => {
            setShowNewQuote(false);
            void refetch();
          }}
        />
      )}

      {showCatalog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-overlay p-4"
          onClick={() => setShowCatalog(false)}
        >
          <div
            className="max-h-[90dvh] w-full max-w-5xl overflow-y-auto rounded-lg border bg-card shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <CatalogClient compact onClose={() => setShowCatalog(false)} />
          </div>
        </div>
      )}
    </div>
  );
}
