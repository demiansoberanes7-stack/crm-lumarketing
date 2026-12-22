/* eslint-disable @next/next/no-img-element */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  FolderOpen,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  UploadCloud,
  XCircle,
} from 'lucide-react';
import type {
  Advisor,
  Dossier,
  DossierDocument,
  DossierScope,
  DocumentStatus,
  Lead,
  Property,
  RentalContract,
  RoleId,
} from '@/types/crm';
import { calculateDossierCompleteness, scopeDossiersByRole } from '@/lib/crm/crmLogic';
import { loadDossierDocumentBlob, type CreateDossierInput } from '@/lib/crm/dossier-api';
import {
  canPreviewDocument,
  formatBytes,
  validateDocumentSelection,
} from '@/lib/expedientes-documentos';
import { StatusBadge } from '@/components/inmobiliaria/ui/StatusBadge';
import { Button } from '@/components/ui/button';
import {
  EmptyState,
  LoadingState,
  Modal,
  SearchInput,
  Tabs,
} from '@/components/inmobiliaria/ui/Primitives';

export interface DossiersViewProps {
  dossiers: Dossier[];
  dossiersLoading: boolean;
  dossiersError: string | null;
  refreshDossiers: () => Promise<void>;
  properties: Property[];
  contracts: RentalContract[];
  leads: Lead[];
  advisors: Advisor[];
  activeRole: RoleId;
  activeAdvisorId: string;
  onCreateDossier: (input: CreateDossierInput) => Promise<void>;
  onUpdateDocumentStatus: (
    dossierId: string,
    docId: string,
    status: DocumentStatus,
    notes?: string | null,
  ) => Promise<void>;
  onAddDocument: (
    dossierId: string,
    file: File,
    category: 'contrato' | 'identificacion' | 'comprobante' | 'escritura' | 'adicional',
  ) => Promise<void>;
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Fecha no disponible';
  return new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

export const DossiersView: React.FC<DossiersViewProps> = ({
  dossiers,
  dossiersLoading,
  dossiersError,
  refreshDossiers,
  properties,
  contracts,
  leads,
  advisors,
  activeRole,
  activeAdvisorId,
  onCreateDossier,
  onUpdateDocumentStatus,
  onAddDocument,
}) => {
  const [scopeTab, setScopeTab] = useState<'Todos' | DossierScope>('Todos');
  const [search, setSearch] = useState('');
  const [previewDoc, setPreviewDoc] = useState<DossierDocument | null>(null);
  const [reviewDoc, setReviewDoc] = useState<{ dossierId: string; doc: DossierDocument } | null>(null);
  const [uploadTarget, setUploadTarget] = useState<Dossier | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const roleDossiers = useMemo(
    () => scopeDossiersByRole(dossiers, activeRole, activeAdvisorId),
    [dossiers, activeRole, activeAdvisorId],
  );
  const filteredDossiers = useMemo(() => {
    const term = search.trim().toLowerCase();
    return roleDossiers.filter((dossier) => {
      if (scopeTab !== 'Todos' && dossier.scope !== scopeTab) return false;
      if (!term) return true;
      return [dossier.title, dossier.relatedName, dossier.advisorName, ...dossier.documents.map((doc) => doc.name)]
        .some((value) => value?.toLowerCase().includes(term));
    });
  }, [roleDossiers, scopeTab, search]);

  const summary = useMemo(() => {
    const documents = roleDossiers.flatMap((dossier) => dossier.documents);
    return {
      total: roleDossiers.length,
      pending: documents.filter((doc) => doc.status === 'Pendiente' || doc.status === 'En revisión').length,
      approved: documents.filter((doc) => doc.status === 'Aprobado').length,
      rejected: documents.filter((doc) => doc.status === 'Rechazado').length,
    };
  }, [roleDossiers]);

  const handleDownload = async (doc: DossierDocument) => {
    setDownloadingId(doc.id);
    setDownloadError(null);
    try {
      const blob = await loadDossierDocumentBlob(doc.id, true);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = doc.name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setDownloadError(error instanceof Error ? error.message : 'No se pudo descargar el documento.');
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-card p-4 shadow-xs sm:flex-row sm:items-center">
        <div>
          <h2 className="text-base font-bold text-foreground">Expedientes y documentos</h2>
          <p className="mt-0.5 text-xs text-text-3">
            Archivos privados, revisados y relacionados con propiedades, contratos o clientes.
          </p>
        </div>
        <Button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="h-11 w-full px-4 text-xs sm:w-auto"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Nuevo expediente
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: 'Expedientes', value: summary.total, tone: 'text-brand-text' },
          { label: 'Por revisar', value: summary.pending, tone: 'text-warning-text' },
          { label: 'Aprobados', value: summary.approved, tone: 'text-success-text' },
          { label: 'Rechazados', value: summary.rejected, tone: 'text-danger-text' },
        ].map((item) => (
          <div key={item.label} className="rounded-xl border border-border bg-card p-4 shadow-xs">
            <p className="text-[11px] font-medium text-text-3">{item.label}</p>
            <p className={`mt-1 text-2xl font-bold tabular-nums ${item.tone}`}>{item.value}</p>
          </div>
        ))}
      </div>

      <div className="flex min-w-0 flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <Tabs
          activeTab={scopeTab}
          onChange={setScopeTab}
          tabs={[
            { id: 'Todos', label: 'Todos', count: roleDossiers.length },
            { id: 'Propiedad', label: 'Propiedades', count: roleDossiers.filter((item) => item.scope === 'Propiedad').length },
            { id: 'Contrato', label: 'Contratos', count: roleDossiers.filter((item) => item.scope === 'Contrato').length },
            { id: 'Cliente', label: 'Clientes', count: roleDossiers.filter((item) => item.scope === 'Cliente').length },
          ]}
          className="max-w-full [&_button]:min-h-11"
        />
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Buscar expediente o documento..."
          ariaLabel="Buscar expedientes y documentos"
          className="w-full lg:w-72 [&_input]:h-11 [&_input]:pr-12 [&_button]:h-11 [&_button]:w-11"
        />
      </div>

      {downloadError && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-danger-soft bg-danger-tint px-3 py-2 text-xs text-danger-text sm:items-center">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 sm:mt-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 break-words">{downloadError}</span>
          <Button
            type="button"
            variant="ghost"
            className="ml-auto h-11 shrink-0 px-2 text-xs font-semibold text-danger-text hover:bg-danger-tint hover:text-danger-text"
            onClick={() => setDownloadError(null)}
          >
            Cerrar
          </Button>
        </div>
      )}

      {dossiersLoading ? (
        <LoadingState rows={4} />
      ) : dossiersError ? (
        <div className="rounded-xl border border-danger-soft bg-card p-6 text-center shadow-xs">
          <AlertCircle className="mx-auto h-6 w-6 text-danger-text" aria-hidden="true" />
          <p className="mt-2 text-sm font-semibold text-foreground">No se pudieron cargar los expedientes</p>
          <p className="mt-1 break-words text-xs text-text-3">{dossiersError}</p>
          <Button type="button" onClick={() => void refreshDossiers()} className="mt-4 h-11 px-4 text-xs">
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Reintentar
          </Button>
        </div>
      ) : filteredDossiers.length === 0 ? (
        <EmptyState
          icon={<FolderOpen className="h-6 w-6" aria-hidden="true" />}
          title={search || scopeTab !== 'Todos' ? 'Sin coincidencias' : 'Aún no hay expedientes'}
          description={search || scopeTab !== 'Todos' ? 'Prueba otro término o cambia el filtro seleccionado.' : 'Crea el primer expediente para organizar la documentación privada.'}
          actionLabel={!search && scopeTab === 'Todos' ? 'Crear expediente' : undefined}
          onAction={!search && scopeTab === 'Todos' ? () => setCreateOpen(true) : undefined}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {filteredDossiers.map((dossier) => {
            const stats = calculateDossierCompleteness(dossier);
            return (
              <section key={dossier.id} className="flex flex-col rounded-xl border border-border bg-card p-4 shadow-xs sm:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brand-tint text-brand-text">
                      <FolderOpen className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-brand-text">
                        Expediente de {dossier.scope.toLowerCase()}
                      </span>
                      <h3 className="truncate text-sm font-bold text-foreground">{dossier.title}</h3>
                      <p className="truncate text-xs text-text-3">{dossier.relatedName}</p>
                      <p className="mt-0.5 text-[11px] text-text-3">
                        {dossier.advisorName ?? 'Sin asesor'} · Actualizado {formatDate(dossier.updatedAt)}
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setUploadTarget(dossier)}
                    aria-label={`Agregar documento a ${dossier.title}`}
                    className="h-11 w-full shrink-0 gap-1.5 px-3 text-xs sm:w-auto"
                  >
                    <UploadCloud className="h-3.5 w-3.5" aria-hidden="true" /> Agregar
                  </Button>
                </div>

                <div className="mt-4">
                  <div className="mb-1.5 flex items-center justify-between gap-3 text-xs">
                    <span className="font-medium text-text-2">Documentos aprobados</span>
                    <span className="shrink-0 font-bold tabular-nums text-foreground">
                      {stats.approved}/{stats.total} ({stats.percentage}%)
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label={`Documentos aprobados de ${dossier.title}`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={stats.percentage}
                    className="h-2 overflow-hidden rounded-full bg-panel"
                  >
                    <div className={`h-full rounded-full ${stats.percentage === 100 ? 'bg-success' : 'bg-brand'}`} style={{ width: `${stats.percentage}%` }} />
                  </div>
                </div>

                {dossier.documents.length === 0 ? (
                  <div className="mt-4 rounded-lg border border-dashed border-border bg-subtle px-3 py-5 text-center text-xs text-text-3">
                    Este expediente aún no tiene documentos.
                  </div>
                ) : (
                  <ul className="mt-3 divide-y divide-border">
                    {dossier.documents.map((doc) => (
                      <li key={doc.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <FileText className="h-3.5 w-3.5 shrink-0 text-text-3" aria-hidden="true" />
                            <span className="truncate text-xs font-medium text-text-2">{doc.name}</span>
                          </div>
                          <p className="mt-0.5 pl-5 text-[11px] tabular-nums text-text-3">
                            {doc.category} · {doc.fileSize} · {formatDate(doc.uploadedAt)}
                          </p>
                          <p className="mt-0.5 pl-5 text-[11px] text-text-3">Cargado por {doc.responsible}</p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 sm:w-auto sm:justify-end">
                          <StatusBadge status={doc.status} />
                          {canPreviewDocument(doc.mimeType) && (
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              onClick={() => setPreviewDoc(doc)}
                              aria-label={`Vista previa de ${doc.name}`}
                              className="h-11 w-11 rounded-md"
                            >
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            onClick={() => void handleDownload(doc)}
                            disabled={downloadingId === doc.id}
                            aria-label={`Descargar ${doc.name}`}
                            aria-busy={downloadingId === doc.id}
                            className="h-11 w-11 rounded-md"
                          >
                            {downloadingId === doc.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Download className="h-3.5 w-3.5" aria-hidden="true" />}
                          </Button>
                          {activeRole === 'administrador' && (
                            <Button
                              type="button"
                              variant="outline"
                              onClick={() => setReviewDoc({ dossierId: dossier.id, doc })}
                              className="h-11 border-brand-soft px-3 text-[11px] font-semibold text-brand-text hover:border-brand hover:bg-brand-tint hover:text-brand-text"
                            >
                              Revisar
                            </Button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}

      {previewDoc && <DocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />}
      {uploadTarget && (
        <UploadDocumentModal
          dossier={uploadTarget}
          onClose={() => setUploadTarget(null)}
          onSubmit={async (file, category) => {
            await onAddDocument(uploadTarget.id, file, category);
            setUploadTarget(null);
          }}
        />
      )}
      {reviewDoc && (
        <ReviewDocumentModal
          doc={reviewDoc.doc}
          onClose={() => setReviewDoc(null)}
          onSubmit={async (status, notes) => {
            await onUpdateDocumentStatus(reviewDoc.dossierId, reviewDoc.doc.id, status, notes);
            setReviewDoc(null);
          }}
        />
      )}
      {createOpen && (
        <CreateDossierModal
          properties={properties}
          contracts={contracts}
          leads={leads}
          advisors={advisors}
          activeRole={activeRole}
          activeAdvisorId={activeAdvisorId}
          onClose={() => setCreateOpen(false)}
          onSubmit={async (input) => {
            await onCreateDossier(input);
            setCreateOpen(false);
            setScopeTab('Todos');
          }}
        />
      )}
    </div>
  );
};

const DocumentPreviewModal: React.FC<{ doc: DossierDocument; onClose: () => void }> = ({ doc, onClose }) => {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setLoading(true);
    setError(null);
    void loadDossierDocumentBlob(doc.id).then((blob) => {
      if (!active) return;
      if (blob.type && blob.type !== doc.mimeType) throw new Error('El contenido no coincide con el tipo registrado.');
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : 'No se pudo cargar la vista previa.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [doc.id, doc.mimeType]);

  return (
    <Modal open onClose={onClose} title={doc.name} subtitle={`${doc.category} · ${doc.fileSize} · ${doc.status}`} size="lg">
      <div className="space-y-3">
        <div className="flex min-h-64 items-center justify-center overflow-hidden rounded-xl border border-border bg-subtle p-3">
          {loading ? (
            <div role="status" className="flex items-center gap-2 text-xs text-text-3"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Cargando archivo privado...</div>
          ) : error ? (
            <div role="alert" className="max-w-sm break-words text-center text-xs text-danger-text">{error}</div>
          ) : url ? (
            canPreviewDocument(doc.mimeType) ? (
              <img src={url} alt={`Vista previa de ${doc.name}`} className="max-h-[62vh] max-w-full object-contain" />
            ) : (
              <div className="max-w-sm text-center">
                <FileText className="mx-auto h-10 w-10 text-brand-text" aria-hidden="true" />
                <p className="mt-3 text-xs font-semibold text-foreground">Vista previa no disponible para este formato.</p>
                <p className="mt-1 text-[11px] text-text-3">Descarga el archivo para abrirlo con una aplicación compatible.</p>
              </div>
            )
          ) : null}
        </div>
        <p className="text-[11px] text-text-3">Vista previa autenticada. El archivo no se expone mediante una URL pública.</p>
      </div>
    </Modal>
  );
};

const UploadDocumentModal: React.FC<{
  dossier: Dossier;
  onClose: () => void;
  onSubmit: (file: File, category: 'contrato' | 'identificacion' | 'comprobante' | 'escritura' | 'adicional') => Promise<void>;
}> = ({ dossier, onClose, onSubmit }) => {
  const [file, setFile] = useState<File | null>(null);
  const [category, setCategory] = useState<'contrato' | 'identificacion' | 'comprobante' | 'escritura' | 'adicional'>('adicional');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <Modal open onClose={() => { if (!busy) onClose(); }} title="Cargar documento privado" subtitle={dossier.title} size="md">
      <form className="space-y-4" onSubmit={(event) => {
        event.preventDefault();
        if (!file) { setError('Selecciona un archivo.'); return; }
        const checked = validateDocumentSelection(file);
        if (!checked.ok) { setError(checked.message); return; }
        setBusy(true);
        setError(null);
        void onSubmit(file, category).catch((reason: unknown) => {
          setError(reason instanceof Error ? reason.message : 'No se pudo cargar el documento.');
          setBusy(false);
        });
      }}>
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium text-text-2">Archivo *</span>
          <input
            ref={inputRef}
            type="file"
            required
            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
            onChange={(event) => {
              const selected = event.target.files?.[0] ?? null;
              setFile(selected);
              setError(null);
              if (selected) {
                const checked = validateDocumentSelection(selected);
                if (!checked.ok) {
                  setError(checked.message);
                  setFile(null);
                  if (inputRef.current) inputRef.current.value = '';
                }
              }
            }}
            className="ui-control h-11 cursor-pointer text-xs file:mr-3 file:rounded-lg file:border-0 file:bg-brand-tint file:px-3 file:py-2 file:text-xs file:font-semibold file:text-brand-text"
          />
          <span className="mt-1.5 block text-[11px] text-text-3">PDF, JPG o PNG. Tamaño máximo: 15 MiB. Se valida el contenido real del archivo.</span>
        </label>
        {file && (
          <div className="rounded-lg border border-border bg-subtle px-3 py-2 text-xs">
            <p className="truncate font-medium text-text-2">{file.name}</p>
            <p className="mt-0.5 text-[11px] text-text-3">{formatBytes(file.size)}</p>
          </div>
        )}
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium text-text-2">Categoría</span>
          <select value={category} onChange={(event) => setCategory(event.target.value as typeof category)} className="ui-control h-11 text-xs">
            <option value="adicional">Adicional</option>
            <option value="contrato">Contrato</option>
            <option value="identificacion">Identificación</option>
            <option value="comprobante">Comprobante</option>
            <option value="escritura">Escritura</option>
          </select>
        </label>
        {error && <p role="alert" className="break-words rounded-lg border border-danger-soft bg-danger-tint px-3 py-2 text-xs text-danger-text">{error}</p>}
        <div className="flex flex-col-reverse gap-2 border-t border-border pt-3 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy} className="h-11 w-full px-4 text-xs sm:w-auto">Cancelar</Button>
          <Button type="submit" disabled={busy || !file} className="h-11 w-full px-4 text-xs sm:w-auto">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <UploadCloud className="h-3.5 w-3.5" aria-hidden="true" />}
            {busy ? 'Cargando...' : 'Cargar documento'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};

const ReviewDocumentModal: React.FC<{
  doc: DossierDocument;
  onClose: () => void;
  onSubmit: (status: DocumentStatus, notes: string | null) => Promise<void>;
}> = ({ doc, onClose, onSubmit }) => {
  const [status, setStatus] = useState<DocumentStatus>('En revisión');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <Modal open onClose={() => { if (!busy) onClose(); }} title="Revisar documento" subtitle={doc.name} size="lg">
      <form className="space-y-4" onSubmit={(event) => {
        event.preventDefault();
        if (status === 'Rechazado' && !notes.trim()) { setError('Explica el motivo del rechazo.'); return; }
        setBusy(true);
        setError(null);
        void onSubmit(status, notes.trim() || null).catch((reason: unknown) => {
          setError(reason instanceof Error ? reason.message : 'No se pudo registrar la revisión.');
          setBusy(false);
        });
      }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-text-2">Resultado de revisión</span>
            <select value={status} onChange={(event) => { setStatus(event.target.value as DocumentStatus); setError(null); }} className="ui-control h-11 text-xs">
              <option value="En revisión">En revisión</option>
              <option value="Aprobado">Aprobado</option>
              <option value="Rechazado">Rechazado</option>
              <option value="Pendiente">Pendiente</option>
            </select>
          </label>
          <div className="flex items-end"><div className="w-full pb-1"><StatusBadge status={status} size="md" /></div></div>
        </div>
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium text-text-2">
            Comentarios de revisión {status === 'Rechazado' ? '*' : '(opcional)'}
          </span>
          <textarea value={notes} onChange={(event) => { setNotes(event.target.value); setError(null); }} rows={3} maxLength={1000} placeholder="Observaciones o motivo del rechazo" className="ui-control h-auto min-h-24 py-2 text-xs" />
        </label>
        {error && <p role="alert" className="break-words rounded-lg border border-danger-soft bg-danger-tint px-3 py-2 text-xs text-danger-text">{error}</p>}

        <section>
          <h3 className="flex items-center gap-2 text-xs font-bold text-foreground"><ShieldCheck className="h-4 w-4 text-brand-text" aria-hidden="true" /> Historial de modificaciones</h3>
          {doc.events.length === 0 ? (
            <p className="mt-2 text-xs text-text-3">Aún no hay eventos registrados.</p>
          ) : (
            <ol className="mt-3 space-y-3 border-l border-border pl-4">
              {doc.events.map((event) => (
                <li key={event.id} className="relative">
                  <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full border-2 border-card bg-brand" />
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-text-2">
                      {event.eventType === 'documento_subido' ? 'Documento cargado' : `${event.fromStatus ?? 'Sin estado'} → ${event.toStatus}`}
                    </span>
                    <span className="text-[11px] text-text-3">{formatDate(event.createdAt)}</span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-text-3">{event.actorName ?? 'Usuario no disponible'}</p>
                  {event.notes && <p className="mt-1 break-words rounded bg-subtle px-2 py-1 text-[11px] text-text-2">{event.notes}</p>}
                </li>
              ))}
            </ol>
          )}
        </section>
        <div className="flex flex-col-reverse gap-2 border-t border-border pt-3 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy} className="h-11 w-full px-4 text-xs sm:w-auto">Cancelar</Button>
          <Button
            type="submit"
            variant={status === 'Rechazado' ? 'destructive' : 'default'}
            disabled={busy}
            className="h-11 w-full px-4 text-xs sm:w-auto"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : status === 'Rechazado' ? <XCircle className="h-3.5 w-3.5" aria-hidden="true" /> : <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
            {busy ? 'Guardando...' : 'Registrar revisión'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};

const CreateDossierModal: React.FC<{
  properties: Property[];
  contracts: RentalContract[];
  leads: Lead[];
  advisors: Advisor[];
  activeRole: RoleId;
  activeAdvisorId: string;
  onClose: () => void;
  onSubmit: (input: CreateDossierInput) => Promise<void>;
}> = ({ properties, contracts, leads, advisors, activeRole, activeAdvisorId, onClose, onSubmit }) => {
  const [scope, setScope] = useState<'propiedad' | 'cliente' | 'contrato'>('propiedad');
  const [title, setTitle] = useState('');
  const [propertyId, setPropertyId] = useState(properties[0]?.id ?? '');
  const [contractId, setContractId] = useState(contracts[0]?.id ?? '');
  const [contactId, setContactId] = useState('');
  const [advisorUserId, setAdvisorUserId] = useState(activeAdvisorId || advisors.find((advisor) => advisor.active)?.id || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const contactOptions = useMemo(() => {
    const unique = new Map<string, { id: string; name: string }>();
    for (const lead of leads) {
      if (lead.contactId && !unique.has(lead.contactId)) unique.set(lead.contactId, { id: lead.contactId, name: lead.name });
    }
    return [...unique.values()];
  }, [leads]);
  const selectedContact = contactOptions.find((contact) => contact.id === contactId) ?? contactOptions[0];
  const relatedName = scope === 'propiedad'
    ? properties.find((property) => property.id === propertyId)?.address ?? 'Selecciona una propiedad'
    : scope === 'contrato'
      ? contracts.find((contract) => contract.id === contractId)?.tenantName ?? 'Selecciona un contrato'
      : selectedContact?.name ?? 'Selecciona un cliente';

  const changeScope = (next: typeof scope) => {
    setScope(next);
    setPropertyId(properties[0]?.id ?? '');
    setContractId(contracts[0]?.id ?? '');
    setContactId(contactOptions[0]?.id ?? '');
    setError(null);
  };
  const noOptions = scope === 'propiedad' ? properties.length === 0 : scope === 'contrato' ? contracts.length === 0 : contactOptions.length === 0;

  return (
    <Modal open onClose={() => { if (!busy) onClose(); }} title="Nuevo expediente" subtitle="Separa la documentación de propiedad, contrato y cliente." size="md">
      <form className="space-y-4" onSubmit={(event) => {
        event.preventDefault();
        if (noOptions) { setError('No hay registros disponibles para este tipo de expediente.'); return; }
        if (scope === 'propiedad' && !propertyId) { setError('Selecciona una propiedad.'); return; }
        if (scope === 'contrato' && !contractId) { setError('Selecciona un contrato.'); return; }
        if (scope === 'cliente' && !selectedContact) { setError('Selecciona un cliente.'); return; }
        setBusy(true);
        setError(null);
        const input: CreateDossierInput = {
          scope,
          title: title.trim() || `Expediente de ${relatedName}`,
          advisorUserId: activeRole === 'asesor' ? activeAdvisorId : advisorUserId,
          ...(scope === 'propiedad' ? { propertyId } : {}),
          ...(scope === 'contrato' ? { contractId } : {}),
          ...(scope === 'cliente' ? { contactId: selectedContact?.id } : {}),
        };
        void onSubmit(input).catch((reason: unknown) => {
          setError(reason instanceof Error ? reason.message : 'No se pudo crear el expediente.');
          setBusy(false);
        });
      }}>
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium text-text-2">Tipo de expediente</span>
          <select value={scope} onChange={(event) => changeScope(event.target.value as typeof scope)} className="ui-control h-11 text-xs">
            <option value="propiedad">Propiedad</option>
            <option value="contrato">Contrato</option>
            <option value="cliente">Cliente</option>
          </select>
        </label>
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium text-text-2">
            {scope === 'propiedad' ? 'Propiedad' : scope === 'contrato' ? 'Contrato' : 'Cliente con oportunidad'} *
          </span>
          <select value={scope === 'propiedad' ? propertyId : scope === 'contrato' ? contractId : selectedContact?.id ?? ''} onChange={(event) => {
            if (scope === 'propiedad') setPropertyId(event.target.value);
            else if (scope === 'contrato') setContractId(event.target.value);
            else setContactId(event.target.value);
          }} disabled={noOptions} className="ui-control h-11 text-xs disabled:bg-panel">
            {scope === 'propiedad' && properties.map((property) => <option key={property.id} value={property.id}>{property.code} · {property.address}</option>)}
            {scope === 'contrato' && contracts.map((contract) => <option key={contract.id} value={contract.id}>{contract.tenantName} · {contract.status}</option>)}
            {scope === 'cliente' && contactOptions.map((contact) => <option key={contact.id} value={contact.id}>{contact.name}</option>)}
          </select>
          {noOptions && <span className="mt-1.5 block text-[11px] text-warning-text">No hay registros disponibles. Crea primero el registro relacionado.</span>}
        </label>
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium text-text-2">Título del expediente</span>
          <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={255} placeholder={`Expediente de ${relatedName}`} className="ui-control h-11 text-xs" />
        </label>
        {activeRole === 'administrador' && (
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-text-2">Asesor responsable *</span>
            <select value={advisorUserId} onChange={(event) => setAdvisorUserId(event.target.value)} required className="ui-control h-11 text-xs">
              {advisors.filter((advisor) => advisor.active).map((advisor) => <option key={advisor.id} value={advisor.id}>{advisor.name} · {advisor.role}</option>)}
            </select>
          </label>
        )}
        {error && <p role="alert" className="break-words rounded-lg border border-danger-soft bg-danger-tint px-3 py-2 text-xs text-danger-text">{error}</p>}
        <div className="flex flex-col-reverse gap-2 border-t border-border pt-3 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy} className="h-11 w-full px-4 text-xs sm:w-auto">Cancelar</Button>
          <Button type="submit" disabled={busy || noOptions} className="h-11 w-full px-4 text-xs sm:w-auto">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />}
            {busy ? 'Creando...' : 'Crear expediente'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
