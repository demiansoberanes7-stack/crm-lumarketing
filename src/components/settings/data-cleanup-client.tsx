"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Database,
  Info,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { confirmAction } from "@/components/ui/confirm";

const TABLES = [
  { key: "contacts", label: "Clientes", count: 0 },
  { key: "contactNotes", label: "Notas de Clientes", count: 0 },
  { key: "messages", label: "Mensajes", count: 0 },
  { key: "conversations", label: "Conversaciones", count: 0 },
  { key: "leads", label: "Leads", count: 0 },
  { key: "leadStageEvents", label: "Historial de Etapas", count: 0 },
  { key: "projects", label: "Proyectos", count: 0 },
  { key: "projectStageEvents", label: "Historial de Proyectos", count: 0 },
  { key: "projectTasks", label: "Tareas de Proyecto", count: 0 },
  { key: "quotes", label: "Cotizaciones", count: 0 },
  { key: "quoteEvents", label: "Historial de Cotizaciones", count: 0 },
  { key: "charges", label: "Cargos", count: 0 },
  { key: "payments", label: "Pagos", count: 0 },
  { key: "expenses", label: "Gastos", count: 0 },
  { key: "financialGoals", label: "Metas Financieras", count: 0 },
  { key: "bookings", label: "Citas", count: 0 },
  { key: "offeredSlots", label: "Horarios Ofrecidos", count: 0 },
  { key: "caltodoTasks", label: "Tareas", count: 0 },
  { key: "outboundDeliveries", label: "Entregas Salientes", count: 0 },
  { key: "mediaAssets", label: "Archivos Multimedia", count: 0 },
  { key: "agentTestRuns", label: "Pruebas de Agente", count: 0 },
  { key: "agentTestCases", label: "Casos de Prueba", count: 0 },
  { key: "emailMessages", label: "Mensajes de Email", count: 0 },
  { key: "suppliers", label: "Proveedores / Alianzas", count: 0 },
  { key: "supplierServices", label: "Servicios de Proveedores", count: 0 },
  { key: "serviceCosts", label: "Costos de Servicios", count: 0 },
  { key: "expedientes", label: "Expedientes", count: 0 },
  { key: "expedienteDocuments", label: "Documentos de Expediente", count: 0 },
  { key: "expedienteFolders", label: "Carpetas de Expediente", count: 0 },
  { key: "serviceOrders", label: "Órdenes de Servicio", count: 0 },
  { key: "serviceOrderEvents", label: "Historial de Órdenes", count: 0 },
  { key: "rentalContracts", label: "Contratos de Renta", count: 0 },
  { key: "closings", label: "Cierres", count: 0 },
  { key: "advisorApplications", label: "Solicitudes para ser asesor", count: 0 },
  { key: "propertyOffers", label: "Ofertas de Propiedad", count: 0 },
  { key: "propertyOfferEvents", label: "Historial de Ofertas", count: 0 },
  { key: "contractDocuments", label: "Contratos Generados", count: 0 },
  { key: "marketplaceOrders", label: "Órdenes de Marketplace", count: 0 },
  { key: "automationExecutions", label: "Ejecuciones de Automatización", count: 0 },
  { key: "inboundWebhookEvents", label: "Webhooks Entrantes", count: 0 },
  { key: "conversionEvents", label: "Eventos de Conversión", count: 0 },
  { key: "adAttributions", label: "Atribuciones de Anuncios", count: 0 },
  { key: "catalogProducts", label: "Productos e Inmuebles", count: 0 },
  { key: "branches", label: "Sucursales", count: 0 },
  { key: "campaigns", label: "Campañas", count: 0 },
  { key: "adSets", label: "Conjuntos de Anuncios", count: 0 },
  { key: "adCreatives", label: "Creativos de Anuncios", count: 0 },
  { key: "attributionEvents", label: "Historial de Atribución", count: 0 },
  { key: "activityEvents", label: "Actividad Comercial", count: 0 },
  { key: "googleAdsMetrics", label: "Métricas de Google Ads", count: 0 },
  { key: "productImages", label: "Metadatos de Imágenes", count: 0 },
  { key: "productCostLines", label: "Costos de Productos", count: 0 },
  { key: "branchInventories", label: "Inventario por Sucursal", count: 0 },
];

const DELETE_CONFIRMATION_MARKERS = [
  "DELETE_DATABASE_RECORDS",
  "ACCEPT_CASCADE_DELETE",
  "ACCEPT_IRREVERSIBLE_DELETE",
] as const;

const CASCADE_LABELS: Record<string, string> = {
  conversation: "Conversaciones",
  message: "Mensajes",
  lead: "Leads",
  leadStageEvent: "Historial de Etapas",
  quoteItem: "Partidas de Cotización",
  projectItem: "Partidas de Proyecto",
  projectQuote: "Vínculos de Cotización y Proyecto",
  productImage: "Metadatos de Imagen (sin archivo) ",
  productCostLine: "Costos de Producto",
  branchInventory: "Inventario por Sucursal",
  outboundDelivery: "Entregas Salientes",
  experimentVariant: "Variantes de Experimento",
  experimentObservation: "Observaciones de Experimento",
  broadcastRecipient: "Destinatarios de Difusión",
  emailMessage: "Mensajes de Email",
};

type CleanupPreview = {
  counts: Record<string, number>;
  cascadeCounts: Record<string, number>;
  totalCount: number;
};

type CleanupResult = {
  ok: boolean;
  message: string;
  backupUrl?: string;
  filesUrl?: string;
};

export function DataCleanupClient() {
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [allDates, setAllDates] = useState(false);
  const [selectedTables, setSelectedTables] = useState<Set<string>>(new Set(TABLES.map((t) => t.key)));
  const [preview, setPreview] = useState<CleanupPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CleanupResult | null>(null);

  const invalidatePreview = () => {
    setPreview(null);
    setResult(null);
    setError(null);
  };

  const toggleTable = (key: string) => {
    setSelectedTables((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    invalidatePreview();
  };

  const selectAll = () => { setSelectedTables(new Set(TABLES.map((t) => t.key))); invalidatePreview(); };
  const deselectAll = () => { setSelectedTables(new Set()); invalidatePreview(); };

  const handlePreview = async () => {
    if ((!allDates && (!startDate || !endDate)) || selectedTables.size === 0) return;
    if (!allDates && startDate > endDate) {
      setError("La fecha de inicio debe ser anterior a la fecha fin");
      return;
    }
    setLoading(true);
    setResult(null);
    setError(null);
    try {
      const res = await fetch("/api/admin/data-cleanup/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          allDates,
          ...(allDates ? {} : { startDate, endDate }),
          tables: Array.from(selectedTables),
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as CleanupPreview;
        setPreview(data);
      } else {
        const data = await res.json().catch(() => null);
        setError(data?.error?.message ?? "Error al obtener vista previa");
      }
    } catch {
      setError("Error de conexion");
    }
    setLoading(false);
  };

  const handleDelete = async () => {
    if ((!allDates && (!startDate || !endDate)) || !preview || selectedTables.size === 0) return;
    const hasContacts = selectedTables.has("contacts");
    const impact = hasContacts
      ? " También se borrarán los registros vinculados a los clientes por cascada."
      : " También se borrarán los registros descendientes por cascada.";
    const deletionCount = totalRecords.toLocaleString();
    const warnings = [
      `Aviso 1 de 3 — ¿Estás seguro? Se eliminarán ${deletionCount} registros reales de la base de datos.${impact}`,
      `Aviso 2 de 3 — Se eliminarán las filas seleccionadas y sus relaciones por cascada. Primero se guardará un respaldo cifrado. ¿Quieres continuar?`,
      `Aviso 3 de 3 — Confirmación final: se borrarán ${deletionCount} registros de forma permanente. ¿Confirmas la limpieza?`,
    ];
    for (const [index, warning] of warnings.entries()) {
      if (!(await confirmAction({ title: `Aviso ${index + 1} de ${warnings.length}`, description: warning, confirmLabel: index === warnings.length - 1 ? "Borrar para siempre" : "Continuar", tone: "danger" }))) return;
    }
    setDeleting(true);
    setResult(null);
    setError(null);
    try {
      const res = await fetch("/api/admin/data-cleanup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          allDates,
          ...(allDates ? {} : { startDate, endDate }),
          tables: Array.from(selectedTables),
          confirmations: [...DELETE_CONFIRMATION_MARKERS],
        }),
      });
      const data = await res.json();
      if (res.ok) {
        const download = (url: string, filename: string) => {
          const link = document.createElement("a");
          link.href = url;
          link.download = filename;
          link.rel = "noopener";
          document.body.appendChild(link);
          link.click();
          link.remove();
        };
        if (data.backupUrl) download(data.backupUrl, "respaldo-limpieza.csv");
        if (data.filesUrl) download(data.filesUrl, "respaldo-adjuntos.zip");
        setResult({
          ok: true,
          message: `${data.message || "Datos eliminados"}. Respaldo cifrado listo para descargar${data.filesUrl ? " junto con el inventario de adjuntos (sin imágenes)" : ""}${data.fileCleanupFailures ? `; ${data.fileCleanupFailures} archivos locales requieren limpieza manual` : ""}.`,
          backupUrl: data.backupUrl,
          filesUrl: data.filesUrl,
        });
        setPreview(null);
      } else {
        const msg = data.error?.message ?? "Error al eliminar";
        setResult({ ok: false, message: msg });
      }
    } catch {
      setResult({ ok: false, message: "Error de conexion" });
    }
    setDeleting(false);
  };

  const totalRecords = preview?.totalCount ?? 0;
  const hasDateRange = allDates || Boolean(startDate && endDate);
  const canPreview = !loading && hasDateRange && selectedTables.size > 0;
  const canDelete = !deleting && hasDateRange && selectedTables.size > 0 && preview && !loading;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-bold">Limpieza de Datos</h2>
        <p className="text-sm text-muted-foreground">
          Elimina los datos seleccionados por rango de fechas o limpia todo su historial. Antes de borrar, se cifra un respaldo de todos los registros afectados, incluidas las cascadas; las imágenes se excluyen y los demás adjuntos se incluyen en un ZIP.
        </p>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Calendar className="h-4 w-4" />
            Rango de Fechas
          </CardTitle>
        </CardHeader>
        <CardContent>
          <label className="mb-4 flex cursor-pointer items-start gap-2 rounded-md border p-3 text-sm">
            <input
              type="checkbox"
              checked={allDates}
              onChange={(event) => {
                setAllDates(event.target.checked);
                setStartDate("");
                setEndDate("");
                invalidatePreview();
              }}
              className="mt-0.5 h-4 w-4"
            />
            <span>
              <span className="block font-medium">Todo el historial</span>
              <span className="block text-xs text-muted-foreground">Incluye todos los registros de las tablas seleccionadas, sin límite de fechas.</span>
            </span>
          </label>
          <div className="flex flex-wrap gap-3">
            <div className="flex-1 min-w-[200px]">
              <label className="mb-1 block text-xs font-medium text-muted-foreground">Desde</label>
              <Input
                type="date"
                value={startDate}
                disabled={allDates}
                aria-label="Fecha inicial de limpieza"
                onChange={(e) => { setStartDate(e.target.value); invalidatePreview(); }}
              />
            </div>
            <div className="flex-1 min-w-[200px]">
              <label className="mb-1 block text-xs font-medium text-muted-foreground">Hasta</label>
              <Input
                type="date"
                value={endDate}
                disabled={allDates}
                aria-label="Fecha final de limpieza"
                onChange={(e) => { setEndDate(e.target.value); invalidatePreview(); }}
              />
            </div>
          </div>
          <div className="mt-3 flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                const now = new Date();
                const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
                setAllDates(false);
                setStartDate(firstDay.toISOString().split("T")[0]!);
                setEndDate(now.toISOString().split("T")[0]!);
                invalidatePreview();
              }}
            >
              Este mes
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                const now = new Date();
                const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
                const lastDay = new Date(now.getFullYear(), now.getMonth(), 0);
                setAllDates(false);
                setStartDate(lastMonth.toISOString().split("T")[0]!);
                setEndDate(lastDay.toISOString().split("T")[0]!);
                invalidatePreview();
              }}
            >
              Mes anterior
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                const now = new Date();
                const threeMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 3, 1);
                setAllDates(false);
                setStartDate(threeMonthsAgo.toISOString().split("T")[0]!);
                setEndDate(now.toISOString().split("T")[0]!);
                invalidatePreview();
              }}
            >
              Ultimos 3 meses
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-2">
              <Database className="h-4 w-4" />
              Tablas a Limpiar
            </span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={selectAll}>Todas</Button>
              <Button variant="outline" size="sm" onClick={deselectAll}>Ninguna</Button>
            </div>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {TABLES.map((t) => (
              <label
                key={t.key}
                className="flex cursor-pointer items-center gap-2 rounded-md border p-2 text-sm hover:bg-accent"
              >
                <input
                  type="checkbox"
                  checked={selectedTables.has(t.key)}
                  onChange={() => toggleTable(t.key)}
                  className="h-3.5 w-3.5 rounded"
                />
                <span className="flex-1 truncate">{t.label}</span>
                {preview && preview.counts[t.key] !== undefined && (
                  <Badge variant="outline" className="text-[10px]">
                    {preview.counts[t.key]}
                  </Badge>
                )}
              </label>
            ))}
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
        <div className="flex gap-3">
          <Button onClick={handlePreview} disabled={!canPreview}>
            {loading ? "Consultando..." : "Vista Previa"}
          </Button>
          <Button variant="destructive" onClick={handleDelete} disabled={!canDelete}>
            <Trash2 className="mr-1.5 h-4 w-4" />
            {deleting ? "Eliminando..." : "Eliminar Datos"}
          </Button>
        </div>
        {!preview && !loading && selectedTables.size > 0 && hasDateRange && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Info className="h-3 w-3" />
            Ejecuta una vista previa antes de eliminar
          </p>
        )}
      </div>

      {preview && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Resultado de la Vista Previa</CardTitle>
          </CardHeader>
          <CardContent>
            {totalRecords === 0 ? (
              <p className="text-sm text-muted-foreground">
                {allDates ? "No hay registros en las tablas seleccionadas." : "No se encontraron registros en el rango seleccionado."}
              </p>
            ) : (
              <div className="space-y-2">
                {Object.entries(preview.counts)
                  .filter(([, count]) => count > 0)
                  .map(([key, count]) => {
                    const table = TABLES.find((t) => t.key === key);
                    return (
                      <div key={key} className="flex items-center justify-between rounded-md border px-3 py-2">
                        <span className="text-sm">{table?.label || key}</span>
                        <Badge variant="destructive">{count.toLocaleString()}</Badge>
                      </div>
                    );
                  })}
                {Object.entries(preview.cascadeCounts).filter(([, count]) => count > 0).map(([key, count]) => (
                  <div key={`cascade-${key}`} className="flex items-center justify-between rounded-md border border-warning-soft bg-warning-tint px-3 py-2">
                    <span className="text-sm text-muted-foreground">
                      {CASCADE_LABELS[key] ?? TABLES.find((table) => table.key === key)?.label ?? key} (por cascada)
                    </span>
                    <Badge variant="outline">{count.toLocaleString()}</Badge>
                  </div>
                ))}
                <div className="flex items-center justify-between rounded-md border border-primary bg-primary/5 px-3 py-2 font-medium">
                  <span className="text-sm">Total</span>
                  <Badge>{totalRecords.toLocaleString()}</Badge>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {result && (
        <div className={`flex items-center gap-2 rounded-md border p-3 text-sm ${
          result.ok ? "border-success-soft bg-success-tint text-success-text" : "border-danger-soft bg-danger-tint text-danger-text"
        }`}>
          {result.ok ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
          {result.message}
          {result.ok && result.backupUrl && (
            <a href={result.backupUrl} download className="ml-auto underline underline-offset-2">Descargar CSV</a>
          )}
          {result.ok && result.filesUrl && (
            <a href={result.filesUrl} download className="underline underline-offset-2">Descargar ZIP</a>
          )}
        </div>
      )}

      {error && !result && (
        <div className="flex items-center gap-2 rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">
          <AlertTriangle className="h-4 w-4" />
          {error}
        </div>
      )}
    </div>
  );
}
