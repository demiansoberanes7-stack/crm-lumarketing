"use client";

import { UploadQueue, useUploadQueue } from "@/components/ui/upload-queue";
import { uploadForm } from "@/lib/upload";
import { useRemembered } from "@/lib/remembered";
import { Loading } from "@/components/ui/loading";
import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Eye, FileText, Folder, FolderOpen, FolderPlus, Plus, Trash2, UploadCloud, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { AddButton } from "@/components/ui/add-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DataFields } from "@/components/ui/data-fields";
import { Input } from "@/components/ui/input";
import { MemberPicker, type CrmMember } from "@/components/member-picker";
import { ContactPicker } from "@/components/contact-picker";
import { ModuleSearch } from "@/components/module-search";
import { PageHeader } from "@/components/page-header";
import { matchesAllTerms } from "@/lib/search";
import { formatMoneyCents } from "@/lib/money";
import { BalanceCard } from "./balance-card";
import { confirmAction } from "@/components/ui/confirm";

type Documento = {
  id: string;
  scope: "contrato" | "cliente" | "expediente";
  ownerId: string;
  folder: string;
  name: string;
  bytes: number;
  createdAt: string;
  uploadedBy: string | null;
};
type ExpedienteFolder = { id: string; name: string; path: string; parentPath: string | null; scope: "contrato" | "cliente" | "expediente"; ownerId: string };
type Dossier = { id: string; title: string; status: string; createdAt: string; assignedUserId: string | null; assignedUserName?: string | null; contactId?: string | null; contactName?: string | null; utilidadCents?: number | null };
type Selected = { scope: "contrato" | "cliente" | "expediente"; ownerId: string; title: string; assignedUserId: string | null; assignedUserName: string | null };

/** Cuántos documentos del historial se ven antes de «Ver los N archivos»: el balance va después. */
const HISTORY_PREVIEW = 8;

function DriveFileCard({ doc, folder, uploader, onPreview, onDelete }: {
  doc: Documento;
  /** Carpeta en la que está; solo en el historial del expediente completo. */
  folder?: string;
  uploader: string;
  onPreview: () => void;
  onDelete: () => void;
}) {
  return (
    <div data-expediente-archivo={doc.id} className="group relative rounded-lg border bg-card p-2.5 text-sm hover:bg-accent">
      <div className="flex items-center gap-3">
        {/* El toque cubre todo el renglón; descargar y eliminar quedan encima. */}
        <button type="button" onClick={onPreview} className="flex min-w-0 flex-1 items-center gap-3 text-left after:absolute after:inset-0">
          <span className="shrink-0 rounded-lg bg-danger-tint p-2 text-danger-text"><FileText className="h-4 w-4" aria-hidden /></span>
          <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{doc.name}</span>
          <span className="hidden items-center gap-1 text-xs font-medium text-brand-text sm:inline-flex"><Eye className="h-3.5 w-3.5" /> Abrir</span>
        </button>
        <div className="relative z-10 flex shrink-0 items-center gap-1">
          <button type="button" onClick={onPreview} aria-label={`Previsualizar ${doc.name}`} title="Previsualizar" className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground sm:hidden"><Eye className="h-4 w-4" /></button>
          <a href={`/api/expedientes/documentos/${doc.id}?download=1`} download aria-label={`Descargar ${doc.name}`} title="Descargar" className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"><Download className="h-4 w-4" /></a>
          <button type="button" onClick={onDelete} aria-label={`Eliminar ${doc.name}`} title="Eliminar" className="rounded-md p-1.5 text-muted-foreground hover:bg-danger-tint hover:text-danger-text"><Trash2 className="h-4 w-4" /></button>
        </div>
      </div>
      <DataFields
        className="mt-2"
        columns={folder === undefined ? 3 : 4}
        items={[
          folder !== undefined && { label: "Carpeta", value: folder },
          { label: "Fecha", value: new Date(doc.createdAt).toLocaleString("es-MX", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) },
          { label: "Lo subió", value: uploader },
          { label: "Tamaño", value: `${Math.max(1, Math.round(doc.bytes / 1024))} KB` },
        ]}
      />
    </div>
  );
}

/** Carpetas en ámbar y PDF en rojo, igual que sus iconos; lo que está en cero se apaga. */
function Contents({ folders, files, className }: { folders: number; files: number; className?: string }) {
  const part = (count: number, one: string, many: string, color: string, Icon: typeof Folder) => (
    <span className={`inline-flex items-center gap-1 ${count ? `font-semibold ${color}` : "text-muted-foreground"}`}><Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />{count} {count === 1 ? one : many}</span>
  );
  return (
    <span className={`flex flex-wrap items-center gap-x-3 gap-y-0.5 ${className ?? ""}`}>
      {part(folders, "carpeta", "carpetas", "text-warning-text", Folder)}
      {part(files, "PDF", "PDF", "text-danger-text", FileText)}
    </span>
  );
}

export function ExpedientesClient() {
  const [dossiers, setDossiers, known] = useRemembered<Dossier[]>("expedientes", []);
  const [canSeeBalance, setCanSeeBalance] = useState(false);
  const [currency, setCurrency] = useState("MXN");
  const [query, setQuery] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newAssignedUserId, setNewAssignedUserId] = useState<string | null>(null);
  const [newContactId, setNewContactId] = useState<string | null>(null);
  const [members, setMembers] = useState<CrmMember[]>([]);
  const [selected, setSelected] = useState<Selected | null>(null);
  const [documents, setDocuments] = useState<Documento[]>([]);
  const [folders, setFolders] = useState<ExpedienteFolder[]>([]);
  const [activeFolder, setActiveFolder] = useState<string | null>(null);
  const [showAllFiles, setShowAllFiles] = useState(false);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [folderError, setFolderError] = useState("");
  const [assignmentError, setAssignmentError] = useState("");
  const uploads = useUploadQueue(2);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<Documento | null>(null);
  const [error, setError] = useState("");
  const [createError, setCreateError] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const loadDocuments = useCallback(async (scope: string, ownerId: string) => {
    const [res, folderRes] = await Promise.all([
      fetch(`/api/expedientes/documentos?scope=${scope}&ownerId=${encodeURIComponent(ownerId)}`).catch(() => null),
      fetch(`/api/expedientes/carpetas?scope=${scope}&ownerId=${encodeURIComponent(ownerId)}`).catch(() => null),
    ]);
    const data = res?.ok ? await res.json() as { documents: Documento[] } : null;
    setDocuments(data?.documents ?? []);
    const folderData = folderRes?.ok ? await folderRes.json() as { folders: ExpedienteFolder[] } : null;
    setFolders(folderData?.folders ?? []);
  }, []);

  const loadDossiers = useCallback(async () => {
    const res = await fetch("/api/expedientes").catch(() => null);
    if (!res?.ok) {
      setError("No se pudo leer la lista de expedientes.");
      return;
    }
    const data = await res.json() as { dossiers: Dossier[]; canSeeBalance?: boolean; currency?: string };
    setDossiers((data.dossiers ?? []).sort((a, b) => a.title.localeCompare(b.title)));
    setCanSeeBalance(data.canSeeBalance === true);
    if (data.currency) setCurrency(data.currency);
    setError("");
  }, [setDossiers]);

  useEffect(() => {
    void (async () => {
      const [, membersRes] = await Promise.all([
        loadDossiers(),
        fetch("/api/members").catch(() => null),
      ]);
      if (membersRes?.ok) {
        const data = await membersRes.json() as { members: CrmMember[] };
        setMembers(data.members ?? []);
      }
    })();
  }, [loadDossiers]);

  useEffect(() => {
    if (creatingFolder) folderInputRef.current?.focus();
  }, [creatingFolder]);

  async function openExpediente(next: Selected) {
    setSelected(next);
    setAssignmentError("");
    setUploadError("");
    setFolderError("");
    setActiveFolder(null);
    setShowAllFiles(false);
    setCreatingFolder(false);
    setNewFolderName("");
    scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    await loadDocuments(next.scope, next.ownerId);
  }

  function irACarpeta(path: string | null) {
    setActiveFolder(path);
    setCreatingFolder(false);
    setNewFolderName("");
    scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  }

  function subirNivel() {
    if (!activeFolder) return;
    const partes = activeFolder.split("/");
    irACarpeta(partes.length > 1 ? partes.slice(0, -1).join("/") : null);
  }

  async function cambiarResponsable(assignedUserId: string | null) {
    if (!selected) return;
    setAssignmentError("");
    const endpoint = selected.scope === "expediente"
      ? `/api/expedientes/${selected.ownerId}`
      : selected.scope === "cliente"
        ? `/api/contacts/${selected.ownerId}`
        : `/api/rentas/contratos/${selected.ownerId}`;
    const response = await fetch(endpoint, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ assignedUserId }),
    }).catch(() => null);
    if (!response?.ok) {
      const data = await response?.json().catch(() => null) as { error?: { message?: string } } | null;
      setAssignmentError(data?.error?.message ?? "No se pudo actualizar el responsable.");
      return;
    }
    const assignedUserName = members.find((member) => member.userId === assignedUserId)?.name ?? null;
    setSelected((current) => current ? { ...current, assignedUserId, assignedUserName } : current);
    if (selected.scope === "expediente") {
      setDossiers((current) => current.map((dossier) => dossier.id === selected.ownerId ? { ...dossier, assignedUserId, assignedUserName } : dossier));
    }
  }

  async function cambiarCliente(contactId: string | null, contactName: string | null) {
    if (!selected) return;
    setAssignmentError("");
    const response = await fetch(`/api/expedientes/${selected.ownerId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ contactId }) }).catch(() => null);
    if (!response?.ok) {
      const data = await response?.json().catch(() => null) as { error?: { message?: string } } | null;
      setAssignmentError(data?.error?.message ?? "No se pudo cambiar el cliente.");
      return;
    }
    setDossiers((current) => current.map((dossier) => dossier.id === selected.ownerId ? { ...dossier, contactId, contactName } : dossier));
  }

  function upload(files: File[], folder: string) {
    if (!selected) return;
    setUploadError("");
    // Donde se eligieron: cambiar de expediente a media carga no los mueve.
    const { scope, ownerId } = selected;
    const rejected: string[] = [];
    for (const file of files) {
      if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) { rejected.push(`«${file.name}» no es PDF.`); continue; }
      if (file.size > 10 * 1024 * 1024) { rejected.push(`«${file.name}» supera los 10 MiB.`); continue; }
      uploads.add(file.name, async (options) => {
        const form = new FormData();
        form.append("file", file);
        form.append("scope", scope);
        form.append("ownerId", ownerId);
        form.append("folder", folder);
        await uploadForm("/api/expedientes/documentos", form, options);
        if (selectedRef.current?.scope === scope && selectedRef.current.ownerId === ownerId) await loadDocuments(scope, ownerId);
      });
    }
    if (rejected.length) setUploadError(rejected.join(" "));
  }

  async function crearCarpeta() {
    if (!selected || !newFolderName.trim()) return;
    setFolderError("");
    const response = await fetch("/api/expedientes/carpetas", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        scope: selected.scope,
        ownerId: selected.ownerId,
        name: newFolderName.trim(),
        parentPath: activeFolder || null,
      }),
    }).catch(() => null);
    const data = await response?.json().catch(() => null) as { folder?: ExpedienteFolder; error?: { message?: string } } | null;
    if (!response?.ok || !data?.folder) {
      setFolderError(data?.error?.message ?? "No se pudo crear la carpeta.");
      return;
    }
    setFolders((current) => current.some((folder) => folder.path === data.folder!.path) ? current : [...current, data.folder!].sort((a, b) => a.path.localeCompare(b.path)));
    setCreatingFolder(false);
    setNewFolderName("");
  }

  async function eliminarDocumento(doc: Documento) {
    if (!(await confirmAction({ title: `¿Eliminar «${doc.name}»?`, description: "Esta acción no se puede deshacer.", confirmLabel: "Eliminar documento", tone: "danger" }))) return;
    const response = await fetch(`/api/expedientes/documentos/${doc.id}`, { method: "DELETE" }).catch(() => null);
    if (!response?.ok) {
      setUploadError("No se pudo eliminar el documento.");
      return;
    }
    setDocuments((current) => current.filter((item) => item.id !== doc.id));
  }

  async function eliminarCarpeta(folder: ExpedienteFolder) {
    if (!selected || !(await confirmAction({ title: `¿Eliminar la carpeta «${folder.name}»?`, description: "Sus documentos se moverán a la carpeta que la contiene.", confirmLabel: "Eliminar carpeta", tone: "danger" }))) return;
    const params = new URLSearchParams({ scope: selected.scope, ownerId: selected.ownerId, folderId: folder.id });
    const response = await fetch(`/api/expedientes/carpetas?${params}`, { method: "DELETE" }).catch(() => null);
    if (!response?.ok) {
      setFolderError("No se pudo eliminar la carpeta.");
      return;
    }
    if (activeFolder === folder.path || activeFolder?.startsWith(`${folder.path}/`)) irACarpeta(folder.parentPath);
    await loadDocuments(selected.scope, selected.ownerId);
  }

  async function crearExpediente() {
    const title = newTitle.trim();
    if (!title) return;
    setCreateError("");
    const res = await fetch("/api/expedientes", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title, assignedUserId: newAssignedUserId, contactId: newContactId }),
    }).catch(() => null);
    if (!res?.ok) {
      const data = await res?.json().catch(() => null) as { error?: { message?: string } } | null;
      setCreateError(data?.error?.message ?? "No se pudo crear el expediente.");
      return;
    }
    const data = (await res.json()) as { id: string };
    setNewTitle("");
    setNewAssignedUserId(null);
    setNewContactId(null);
    setShowNew(false);
    await loadDossiers();
    await openExpediente({ scope: "expediente", ownerId: data.id, title, assignedUserId: newAssignedUserId, assignedUserName: members.find((member) => member.userId === newAssignedUserId)?.name ?? null });
  }

  async function eliminarExpediente(id: string) {
    if (!(await confirmAction({ title: "¿Eliminar este expediente y sus documentos?", description: "Esta acción no se puede deshacer.", confirmLabel: "Eliminar expediente", tone: "danger", slide: true }))) return;
    const res = await fetch(`/api/expedientes/${id}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) {
      const data = await res?.json().catch(() => null) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "No se pudo eliminar el expediente.");
      return;
    }
    if (selected?.ownerId === id) setSelected(null);
    setDossiers((current) => current.filter((item) => item.id !== id));
  }

  const dossiersVisibles = dossiers.filter((dossier) => matchesAllTerms(query, {
    text: [dossier.title, dossier.contactName, dossier.status, dossier.id, dossier.createdAt, dossier.assignedUserName],
  }));
  const abierto = dossiers.find((dossier) => dossier.id === selected?.ownerId);
  const folderPaths = folders.map((folder) => folder.path).sort((a, b) => a.localeCompare(b, "es-MX", { numeric: true }));
  const childFolders = folderPaths.filter((path) => {
    const parent = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
    return parent === (activeFolder ?? "");
  });
  const childFolderRows = childFolders.map((path) => folders.find((folder) => folder.path === path)).filter((folder): folder is ExpedienteFolder => Boolean(folder));
  // Fuera de las carpetas se ve el historial de todo el expediente, así ningún
  // PDF queda oculto; dentro de una, solo lo que guarda.
  const archivos = documents
    .filter((doc) => !activeFolder || doc.folder === activeFolder)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const archivosVisibles = activeFolder || showAllFiles ? archivos : archivos.slice(0, HISTORY_PREVIEW);
  const documentosEnSubcarpetas = activeFolder ? documents.filter((doc) => doc.folder.startsWith(`${activeFolder}/`)).length : 0;

  function quienSubio(doc: Documento) {
    if (!doc.uploadedBy) return "Sin registro";
    return members.find((member) => member.userId === doc.uploadedBy)?.name ?? "Ya no está en el equipo";
  }

  function documentosEnCarpeta(path: string) {
    return documents.filter((doc) => doc.folder === path || doc.folder.startsWith(`${path}/`)).length;
  }

  function subcarpetasEnCarpeta(path: string) {
    return folderPaths.filter((folder) => folder.startsWith(`${path}/`) && !folder.slice(path.length + 1).includes("/")).length;
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        module="Trabajo · Documentos"
        title="Expedientes"
        actions={showNew ? null : <AddButton className={selected ? "max-lg:hidden" : undefined} onClick={() => setShowNew(true)}>Agregar expediente</AddButton>}
        description="Organiza documentos por cliente, contrato y proyecto."
        className="px-3 py-3 sm:px-5 lg:px-6"
      />
      <div className="flex min-h-0 flex-1 flex-col gap-3 p-3 sm:gap-4 sm:p-4 lg:flex-row lg:p-6">
      <aside className={cn("flex min-h-0 w-full flex-col gap-3 lg:w-64 lg:shrink-0 lg:border-r lg:pr-4", selected ? "hidden lg:flex" : "flex")}>
        {showNew && (
          <Card data-expediente-nuevo>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Agregar expediente</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <div className="space-y-1">
                <label className="text-xs text-muted-foreground" htmlFor="expediente-titulo">Título</label>
                <Input id="expediente-titulo" value={newTitle} onChange={(event) => setNewTitle(event.target.value)} placeholder="Ej. Cliente Lumark" />
              </div>
              <ContactPicker label="Cliente (opcional)" kinds={["prospecto", "cliente"]} value={newContactId} onChange={setNewContactId} />
              <MemberPicker members={members} value={newAssignedUserId} onChange={setNewAssignedUserId} label="Responsable" emptyLabel="Sin asignar" />
              <Button size="sm" className="w-full" disabled={!newTitle.trim()} onClick={() => void crearExpediente()}>Guardar expediente</Button>
              <Button size="sm" variant="outline" className="w-full" onClick={() => setShowNew(false)}>Cancelar</Button>
              {createError && <p role="alert" className="text-xs text-danger-text">{createError}</p>}
            </CardContent>
          </Card>
        )}

        <ModuleSearch
          value={query}
          onChange={setQuery}
          placeholder="Buscar expediente, estado o responsable…"
          resultCount={dossiersVisibles.length}
        />

        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto">
          <p className="kicker px-2">Expedientes</p>
          {dossiersVisibles.map((dossier) => (
            <div key={dossier.id} className={cn("group flex items-center gap-1 rounded-lg px-2 py-2 text-sm hover:bg-accent", selected?.ownerId === dossier.id && "bg-accent font-medium")}>
              <button
                type="button"
                onClick={() => void openExpediente({ scope: "expediente", ownerId: dossier.id, title: dossier.title, assignedUserId: dossier.assignedUserId, assignedUserName: dossier.assignedUserName ?? null })}
                className="flex min-w-0 flex-1 items-center gap-2 text-left"
              >
                <FolderOpen className="h-4 w-4 shrink-0 text-brand-text" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{dossier.title}</span>
                  {typeof dossier.utilidadCents === "number" && (
                    <span className={cn("block truncate text-[11px] font-medium", dossier.utilidadCents < 0 ? "text-danger-text" : "text-success-text")}>
                      Utilidad {formatMoneyCents(dossier.utilidadCents, currency)}
                    </span>
                  )}
                </span>
                <span className="text-[10px] text-muted-foreground">{dossier.status}</span>
              </button>
              <button type="button" onClick={() => void eliminarExpediente(dossier.id)} aria-label={`Eliminar expediente ${dossier.title}`} title="Eliminar expediente" className="shrink-0 rounded p-1 text-muted-foreground opacity-60 hover:bg-danger-tint hover:text-danger-text group-hover:opacity-100"><Trash2 className="h-3.5 w-3.5" /></button>
            </div>
          ))}
          {!known && !error && <Loading rows={4} label="Cargando expedientes…" />}
          {(known || error) && dossiersVisibles.length === 0 && (
            <p className="px-2 text-xs text-muted-foreground">
              {dossiers.length === 0 ? "Todavía no hay expedientes. Crea el primero con «Agregar expediente»." : "Ningún expediente coincide con la búsqueda."}
            </p>
          )}
        </div>
      </aside>

      <div
        ref={scrollRef}
        className={cn(
          "min-w-0 flex-1 space-y-4 overflow-y-auto pr-1",
          selected ? "flex flex-col" : "hidden lg:block",
          dragging && "rounded-xl ring-2 ring-brand"
        )}
        onDragOver={(event) => { if (selected) { event.preventDefault(); setDragging(true); } }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          if (!selected) return;
          const files = Array.from(event.dataTransfer.files ?? []);
          if (files.length) upload(files, activeFolder ?? "");
        }}
      >
        {error && <p role="alert" className="rounded-lg border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">{error}</p>}

        {!selected ? (
          <section data-expedientes-vacio className="flex h-full flex-col items-center justify-center gap-4 text-center">
            <span className="rounded-2xl bg-brand-soft p-4"><FolderOpen className="h-10 w-10 text-brand-text" /></span>
            <div>
              <h1 className="text-xl font-semibold">Abre un expediente</h1>
              <p className="mt-1 text-sm text-muted-foreground">Selecciona uno en la izquierda o crea el primero.</p>
            </div>
            <Button size="sm" onClick={() => setShowNew(true)}><Plus className="mr-2 h-4 w-4" /> Agregar expediente</Button>
          </section>
        ) : (
          <section data-expediente-abierto className="space-y-4">
            <nav aria-label="Ruta del expediente" className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <button type="button" className="font-medium text-brand-text hover:underline" onClick={() => setSelected(null)}>Expedientes</button>
              <span aria-hidden>/</span><span>{selected.title}</span>
              {activeFolder && activeFolder.split("/").map((parte, indice, partes) => (
                <span key={`${parte}-${indice}`} className="flex items-center gap-1.5">
                  <span aria-hidden>/</span>
                  <button type="button" className={cn(indice === partes.length - 1 ? "font-medium text-foreground" : "hover:underline")} onClick={() => irACarpeta(partes.slice(0, indice + 1).join("/"))}>{parte}</button>
                </span>
              ))}
            </nav>

            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-2xl font-semibold tracking-tight">{selected.title}</h2>
                  <Badge variant="success">{dossiers.find((dossier) => dossier.id === selected.ownerId)?.status ?? "abierto"}</Badge>
                </div>
                <Contents className="mt-1 text-sm" folders={folders.length} files={documents.length} />
              </div>
              <div className="flex items-center gap-2">
                {activeFolder && <Button size="sm" variant="outline" onClick={subirNivel}>Regresar</Button>}
                <Button size="sm" variant="ghost" onClick={() => setSelected(null)}>Cerrar</Button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3">
              <div className="w-full max-w-xs">
                <MemberPicker members={members} value={selected.assignedUserId} onChange={(userId) => void cambiarResponsable(userId)} label="Responsable" emptyLabel="Sin asignar" />
              </div>
              {selected.scope === "expediente" && (
                <div className="w-full max-w-xs" data-expediente-cliente>
                  <ContactPicker key={selected.ownerId} label="Cliente" kinds={["prospecto", "cliente"]} value={abierto?.contactId ?? null} selectedContact={abierto?.contactId ? { id: abierto.contactId, name: abierto.contactName ?? null } : null} onChange={(contactId, contact) => void cambiarCliente(contactId, contact?.name ?? null)} />
                </div>
              )}
              {assignmentError && <p role="alert" className="text-xs text-danger-text">{assignmentError}</p>}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" data-expediente-subir onClick={() => fileInputRef.current?.click()}>
                <UploadCloud className="mr-2 h-4 w-4" /> Subir PDF
              </Button>
              <Button size="sm" variant="outline" data-expediente-nueva-carpeta onClick={() => setCreatingFolder(true)}>
                <FolderPlus className="mr-2 h-4 w-4" /> Agregar carpeta
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,.pdf"
                multiple
                className="hidden"
                onChange={(event) => {
                  const files = Array.from(event.target.files ?? []);
                  event.target.value = "";
                  if (files.length) upload(files, activeFolder ?? "");
                }}
              />
              <span className="text-xs text-muted-foreground">
                {activeFolder ? `Se guardará en ${activeFolder}` : "Se guardará en el expediente, sin carpeta"}
              </span>
            </div>

            <UploadQueue items={uploads.items} onCancel={uploads.cancel} onRetry={uploads.retry} />
            {uploadError && <p role="alert" className="rounded-lg border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">{uploadError}</p>}
            {folderError && <p role="alert" className="rounded-lg border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">{folderError}</p>}

            {creatingFolder && (
              <div className="flex flex-wrap items-end gap-2 rounded-xl border bg-card p-3">
                <div className="min-w-56 flex-1 space-y-1">
                  <label className="text-xs text-muted-foreground" htmlFor="expediente-nombre-carpeta">Nombre de la carpeta</label>
                  <Input
                    ref={folderInputRef}
                    id="expediente-nombre-carpeta"
                    value={newFolderName}
                    onChange={(event) => setNewFolderName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") { event.preventDefault(); void crearCarpeta(); }
                      if (event.key === "Escape") { setCreatingFolder(false); setNewFolderName(""); }
                    }}
                    placeholder="Ej. Identificaciones"
                  />
                </div>
                <Button size="sm" disabled={!newFolderName.trim()} onClick={() => void crearCarpeta()}>Crear</Button>
                <Button size="sm" variant="ghost" onClick={() => { setCreatingFolder(false); setNewFolderName(""); }}>Cancelar</Button>
              </div>
            )}

            <div className="rounded-xl border bg-card p-4">
              <div className="mb-3 flex items-end justify-between gap-2">
                <h3 className="text-sm font-semibold">Carpetas {activeFolder ? `en ${activeFolder.split("/").at(-1)}` : ""}</h3>
                <span className="text-xs text-muted-foreground">{childFolders.length}</span>
              </div>
              {childFolders.length > 0 ? (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {childFolderRows.map((folder) => (
                    <div key={folder.id} className="flex min-w-0 items-center gap-2 rounded-lg border p-2.5 hover:bg-accent">
                      <button type="button" data-expediente-carpeta={folder.path} onClick={() => irACarpeta(folder.path)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                        <span className="shrink-0 rounded-lg bg-warning-tint p-2 text-warning-text"><Folder className="h-5 w-5" aria-hidden /></span>
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium">{folder.name}</span>
                          <Contents className="text-xs" folders={subcarpetasEnCarpeta(folder.path)} files={documentosEnCarpeta(folder.path)} />
                        </span>
                      </button>
                      <button type="button" onClick={() => void eliminarCarpeta(folder)} aria-label={`Eliminar carpeta ${folder.name}`} title="Eliminar carpeta" className="shrink-0 rounded-md p-1.5 text-muted-foreground hover:bg-danger-tint hover:text-danger-text"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">Sin carpetas aquí. Usa «Agregar carpeta».</p>
              )}
            </div>

            <div className="rounded-xl border bg-card p-4">
              <div className="mb-3 flex items-end justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold">{activeFolder ? `Archivos en ${activeFolder.split("/").at(-1)}` : "Archivos"}</h3>
                  {!activeFolder && archivos.length > 0 && <p className="text-xs text-muted-foreground">Historial con y sin carpeta, del más reciente al más antiguo.</p>}
                </div>
                <span className="text-xs text-muted-foreground">{archivos.length}</span>
              </div>
              <div className="space-y-2">
                {archivosVisibles.map((doc) => (
                  <DriveFileCard
                    key={doc.id}
                    doc={doc}
                    folder={activeFolder ? undefined : doc.folder.split("/").join(" / ") || "Sin carpeta"}
                    uploader={quienSubio(doc)}
                    onPreview={() => setPreview(doc)}
                    onDelete={() => void eliminarDocumento(doc)}
                  />
                ))}
              </div>
              {!activeFolder && archivos.length > HISTORY_PREVIEW && (
                <Button size="sm" variant="outline" className="mt-3 w-full" onClick={() => setShowAllFiles((current) => !current)}>
                  {showAllFiles ? "Ver menos" : `Ver los ${archivos.length} archivos`}
                </Button>
              )}
              {archivos.length === 0 && (
                <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                  {documentosEnSubcarpetas > 0
                    ? `Sin archivos aquí. Hay ${documentosEnSubcarpetas} PDF en subcarpetas.`
                    : "Sin archivos aquí. Arrastra un PDF o usa «Subir PDF»."}
                </p>
              )}
            </div>

            {canSeeBalance && selected.scope === "expediente" && !activeFolder && (
              <BalanceCard key={selected.ownerId} expedienteId={selected.ownerId} title={selected.title} onChanged={() => void loadDossiers()} />
            )}
          </section>
        )}

        {preview && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label={`Previsualización de ${preview.name}`}>
            <div className="flex h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-xl bg-card shadow-2xl">
              <div className="flex items-center gap-3 border-b px-4 py-3">
                <FileText className="h-4 w-4 text-danger-text" aria-hidden />
                <p className="min-w-0 flex-1 truncate text-sm font-semibold">{preview.name}</p>
                <a href={`/api/expedientes/documentos/${preview.id}?download=1`} download className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-medium hover:bg-accent"><Download className="h-3.5 w-3.5" /> Descargar</a>
                <button type="button" onClick={() => setPreview(null)} aria-label="Cerrar previsualización" className="rounded-md p-1.5 hover:bg-accent"><X className="h-4 w-4" /></button>
              </div>
              <iframe title={`Previsualización de ${preview.name}`} src={`/api/expedientes/documentos/${preview.id}`} className="min-h-0 flex-1 bg-white" />
            </div>
          </div>
        )}
      </div>
      </div>
    </div>
  );
}
