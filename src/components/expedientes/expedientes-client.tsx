"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Eye, FileText, Folder, FolderOpen, FolderPlus, Home, Plus, Trash2, UploadCloud, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { MemberPicker, type CrmMember } from "@/components/member-picker";

type Documento = {
  id: string;
  scope: "contrato" | "cliente" | "expediente";
  ownerId: string;
  folder: string;
  name: string;
  bytes: number;
  createdAt: string;
};
type ExpedienteFolder = { id: string; name: string; path: string; parentPath: string | null; scope: "contrato" | "cliente" | "expediente"; ownerId: string };

type Dossier = { id: string; title: string; status: string; createdAt: string; assignedUserId: string | null; assignedUserName?: string | null };

type Selected = { scope: "contrato" | "cliente" | "expediente"; ownerId: string; title: string; assignedUserId: string | null; assignedUserName: string | null };

type Tab = "todos" | "expedientes";
type RecentDocument = { id: string; name: string; openedAt: number; owner: string };

const RECENT_KEY = "crm-expedientes-documentos-recientes";

function DriveFileCard({ doc, onPreview, onDownload, onDelete }: { doc: Documento; onPreview: () => void; onDownload: () => void; onDelete: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border bg-card p-2 text-sm hover:bg-accent">
      <button type="button" onClick={onPreview} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <div className="rounded-md bg-secondary p-2"><FileText className="h-4 w-4 text-muted-foreground" /></div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-medium">{doc.name}</p>
          <p className="text-[11px] text-muted-foreground">PDF · {Math.max(1, Math.round(doc.bytes / 1024))} KB</p>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-brand-text"><Eye className="h-3 w-3" /> Previsualizar</span>
      </button>
      <a href={`/api/expedientes/documentos/${doc.id}?download=1`} download onClick={onDownload} aria-label={`Descargar ${doc.name}`} title="Descargar" className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"><Download className="h-4 w-4" /></a>
      <button type="button" aria-label={`Eliminar ${doc.name}`} title="Eliminar documento" onClick={onDelete} className="rounded-md p-1.5 text-muted-foreground hover:bg-danger-tint hover:text-danger-text">
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  );
}

export function ExpedientesClient() {
  const [tab, setTab] = useState<Tab>("todos");
  const [query, setQuery] = useState("");
  const [recentDocs, setRecentDocs] = useState<RecentDocument[]>([]);
  const [dossiers, setDossiers] = useState<Dossier[]>([]);
  const [showNew, setShowNew] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newAssignedUserId, setNewAssignedUserId] = useState<string | null>(null);
  const [members, setMembers] = useState<CrmMember[]>([]);
  const [selected, setSelected] = useState<Selected | null>(null);
  const [documents, setDocuments] = useState<Documento[]>([]);
  const [folders, setFolders] = useState<ExpedienteFolder[]>([]);
  const [libraryDocuments, setLibraryDocuments] = useState<Documento[]>([]);
  const [libraryFolders, setLibraryFolders] = useState<ExpedienteFolder[]>([]);
  const [libraryFolder, setLibraryFolder] = useState<string | null>(null);
  const [activeFolder, setActiveFolder] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState("");
  const [folderError, setFolderError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const subfolderRef = useRef<HTMLInputElement>(null);
  const [folderName, setFolderName] = useState("");
  const [folderParent, setFolderParent] = useState("");
  const [subfolderName, setSubfolderName] = useState("");
  const [docName, setDocName] = useState("");
  const [error, setError] = useState("");
  const [createError, setCreateError] = useState("");
  const [assignmentError, setAssignmentError] = useState("");
  const [preview, setPreview] = useState<Documento | null>(null);

  const loadDocuments = useCallback(async (scope: string, ownerId: string) => {
    const [res, folderRes] = await Promise.all([
      fetch(`/api/expedientes/documentos?scope=${scope}&ownerId=${encodeURIComponent(ownerId)}`).catch(() => null),
      fetch(`/api/expedientes/carpetas?scope=${scope}&ownerId=${encodeURIComponent(ownerId)}`).catch(() => null),
    ]);
    if (!res?.ok) {
      setDocuments([]);
    } else {
      const data = (await res.json()) as { documents: Documento[] };
      setDocuments(data.documents ?? []);
    }
    if (folderRes?.ok) {
      const data = await folderRes.json() as { folders: ExpedienteFolder[] };
      setFolders(data.folders ?? []);
    } else setFolders([]);
  }, []);

  useEffect(() => {
    void (async () => {
      const [dossiersRes, membersRes] = await Promise.all([
        fetch("/api/expedientes").catch(() => null),
        fetch("/api/members").catch(() => null),
      ]);
      const [libraryDocumentsRes, libraryFoldersRes] = await Promise.all([
        fetch("/api/expedientes/documentos?all=true").catch(() => null),
        fetch("/api/expedientes/carpetas?all=true").catch(() => null),
      ]);
      if (dossiersRes?.ok) {
        const dossiersData = (await dossiersRes.json()) as { dossiers: Dossier[] };
        setDossiers((dossiersData.dossiers ?? []).sort((a, b) => a.title.localeCompare(b.title)));
        setError("");
      } else {
        setDossiers([]);
        setError("No se pudo leer la lista de expedientes.");
      }
      if (membersRes?.ok) {
        const data = await membersRes.json() as { members: CrmMember[] };
        setMembers(data.members ?? []);
      }
      if (libraryDocumentsRes?.ok) {
        const data = await libraryDocumentsRes.json() as { documents: Documento[] };
        setLibraryDocuments(data.documents ?? []);
      }
      if (libraryFoldersRes?.ok) {
        const data = await libraryFoldersRes.json() as { folders: ExpedienteFolder[] };
        setLibraryFolders(data.folders ?? []);
      }
    })();
    try {
      const raw = window.localStorage.getItem(RECENT_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        setRecentDocs((parsed as RecentDocument[])
          .filter((item) => item && typeof item.id === "string" && typeof item.openedAt === "number")
          .sort((a, b) => a.openedAt - b.openedAt));
      }
    } catch {
      setRecentDocs([]);
    }
  }, []);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("q");
    if (q) setQuery(q);
  }, []);

  async function openExpediente(next: Selected) {
    setSelected(next);
    setAssignmentError("");
    setUploadError("");
    setFolderError("");
    setFolderParent("");
    setFolderName("");
    setActiveFolder(null);
    scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    await loadDocuments(next.scope, next.ownerId);
  }

  function recordOpen(doc: Pick<Documento, "id" | "name">) {
    setRecentDocs((current) => {
      const next = [
        ...current.filter((item) => item.id !== doc.id),
        { id: doc.id, name: doc.name, openedAt: Date.now(), owner: selected?.title ?? "" },
      ].sort((a, b) => a.openedAt - b.openedAt);
      try { window.localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  }

  function irACarpeta(path: string | null) {
    setActiveFolder(path);
    setFolderName(path ?? "");
    setFolderParent(path ?? "");
    scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  }

  function subirNivel() {
    if (!activeFolder) return;
    const partes = activeFolder.split("/");
    irACarpeta(partes.length > 1 ? partes.slice(0, -1).join("/") : null);
  }

  function nuevaCarpetaAqui() {
    setFolderParent(activeFolder ?? "");
    subfolderRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    subfolderRef.current?.focus();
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

  async function crearSubcarpeta() {
    if (!selected || !subfolderName.trim()) return;
    setFolderError("");
    const response = await fetch("/api/expedientes/carpetas", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        scope: selected.scope,
        ownerId: selected.ownerId,
        name: subfolderName.trim(),
        parentPath: folderParent || null,
      }),
    }).catch(() => null);
    const data = await response?.json().catch(() => null) as { folder?: ExpedienteFolder; error?: { message?: string } } | null;
    if (!response?.ok || !data?.folder) {
      setFolderError(data?.error?.message ?? "No se pudo crear la subcarpeta.");
      return;
    }
    setFolders((current) => current.some((folder) => folder.path === data.folder!.path) ? current : [...current, data.folder!].sort((a, b) => a.path.localeCompare(b.path)));
    setFolderName(data.folder.path);
    setFolderParent(data.folder.path);
    setActiveFolder(data.folder.path);
    setSubfolderName("");
  }

  async function eliminarDocumento(doc: Documento) {
    if (!confirm(`¿Eliminar «${doc.name}»?`)) return;
    const response = await fetch(`/api/expedientes/documentos/${doc.id}`, { method: "DELETE" }).catch(() => null);
    if (!response?.ok) {
      setUploadError("No se pudo eliminar el documento.");
      return;
    }
    setDocuments((current) => current.filter((item) => item.id !== doc.id));
    setLibraryDocuments((current) => current.filter((item) => item.id !== doc.id));
  }

  async function eliminarCarpeta(folder: ExpedienteFolder) {
    if (!selected || !confirm(`¿Eliminar la carpeta «${folder.name}»? Sus documentos se moverán a la carpeta padre o a la raíz.`)) return;
    const params = new URLSearchParams({ scope: selected.scope, ownerId: selected.ownerId, folderId: folder.id });
    const response = await fetch(`/api/expedientes/carpetas?${params}`, { method: "DELETE" }).catch(() => null);
    if (!response?.ok) {
      setFolderError("No se pudo eliminar la carpeta.");
      return;
    }
    const parent = folder.parentPath;
    if (activeFolder === folder.path || activeFolder?.startsWith(`${folder.path}/`)) irACarpeta(parent);
    await loadDocuments(selected.scope, selected.ownerId);
  }

  async function upload(file: File | undefined, folder: string, name: string) {
    if (!selected || !file) return;
    setUploadError("");
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      setUploadError("Solo se permiten archivos PDF.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setUploadError("El PDF no puede superar los 10 MiB.");
      return;
    }
    setUploading(true);
    const form = new FormData();
    form.append("file", file);
    form.append("scope", selected.scope);
    form.append("ownerId", selected.ownerId);
    form.append("folder", folder);
    form.append("name", name.trim() || file.name);
    const res = await fetch("/api/expedientes/documentos", { method: "POST", body: form }).catch(() => null);
    setUploading(false);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      setUploadError(data?.error?.message ?? "No se pudo subir el documento.");
      return;
    }
    setFolderName("");
    setDocName("");
    await loadDocuments(selected.scope, selected.ownerId);
  }

  function chooseFile(file: File | undefined) {
    if (file) void upload(file, folderName, docName || file.name);
  }

  async function crearExpediente() {
    const title = newTitle.trim();
    if (!title) return;
    setCreateError("");
    const res = await fetch("/api/expedientes", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title, assignedUserId: newAssignedUserId }),
    }).catch(() => null);
    if (!res?.ok) {
      const data = await res?.json().catch(() => null) as { error?: { message?: string } } | null;
      setCreateError(data?.error?.message ?? "No se pudo crear el expediente.");
      return;
    }
    const data = (await res.json()) as { id: string };
    setNewTitle("");
    setNewAssignedUserId(null);
    setShowNew(false);
    const dossiersRes = await fetch("/api/expedientes").catch(() => null);
    if (dossiersRes?.ok) {
      const dossiersData = (await dossiersRes.json()) as { dossiers: Dossier[] };
      setDossiers(dossiersData.dossiers ?? []);
    }
    await openExpediente({ scope: "expediente", ownerId: data.id, title, assignedUserId: newAssignedUserId, assignedUserName: members.find((member) => member.userId === newAssignedUserId)?.name ?? null });
  }

  async function eliminarExpediente(id: string) {
    if (!confirm("¿Eliminar este expediente y sus documentos?")) return;
    const res = await fetch(`/api/expedientes/${id}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) {
      setUploadError("No se pudo eliminar el expediente.");
      return;
    }
    if (selected?.ownerId === id) setSelected(null);
    setDossiers((current) => current.filter((item) => item.id !== id));
  }

  const queryLower = query.trim().toLowerCase();
  const dossierIds = new Set(dossiers.map((dossier) => dossier.id));
  const libraryExpedienteDocuments = libraryDocuments.filter((doc) => doc.scope === "expediente" && dossierIds.has(doc.ownerId));
  const libraryExpedienteFolders = libraryFolders.filter((folder) => folder.scope === "expediente" && dossierIds.has(folder.ownerId));
  const recentVisibles = recentDocs.filter((doc) =>
    libraryExpedienteDocuments.some((item) => item.id === doc.id) &&
    (!queryLower || `${doc.name} ${doc.owner}`.toLowerCase().includes(queryLower))
  );
  const dossiersVisibles = dossiers.filter((dossier) =>
    !queryLower || dossier.title.toLowerCase().includes(queryLower)
  );
  const libraryFolderPaths = Array.from(new Set([
    ...libraryExpedienteFolders.map((folder) => folder.path),
    ...libraryExpedienteDocuments.map((doc) => doc.folder).filter((folder) => Boolean(folder) && folder !== "General"),
  ])).sort((a, b) => a.localeCompare(b, "es-MX", { numeric: true }));
  const libraryChildFolders = libraryFolderPaths.filter((path) => {
    const parent = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
    return parent === (libraryFolder ?? "");
  });
  const libraryDirectDocuments = libraryExpedienteDocuments.filter((doc) => libraryFolder
    ? doc.folder === libraryFolder
    : !doc.folder || doc.folder === "General");
  const libraryNestedDocuments = libraryExpedienteDocuments.filter((doc) => libraryFolder
    ? doc.folder.startsWith(`${libraryFolder}/`)
    : false);

  function libraryFolderDocumentCount(path: string) {
    return libraryExpedienteDocuments.filter((doc) => doc.folder === path || doc.folder.startsWith(`${path}/`)).length;
  }

  function libraryFolderCount(path: string) {
    return libraryFolderPaths.filter((folder) => folder.startsWith(`${path}/`) && !folder.slice(path.length + 1).includes("/")).length;
  }

  function openLibraryFolder(path: string | null) {
    setLibraryFolder(path);
    scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  }

  function libraryUp() {
    if (!libraryFolder) return;
    const parts = libraryFolder.split("/");
    openLibraryFolder(parts.length > 1 ? parts.slice(0, -1).join("/") : null);
  }
  const folderPaths = Array.from(new Set([
    ...folders.map((folder) => folder.path),
    ...documents.map((doc) => doc.folder).filter((folder) => Boolean(folder) && folder !== "General"),
  ])).sort((a, b) => a.localeCompare(b, "es-MX", { numeric: true }));
  const childFolders = folderPaths.filter((path) => {
    const parent = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
    return parent === (activeFolder ?? "");
  });
  const childFolderRows = childFolders.map((path) => folders.find((folder) => folder.path === path)).filter((folder): folder is ExpedienteFolder => Boolean(folder));
  const documentosDirectos = documents.filter((doc) => activeFolder
    ? doc.folder === activeFolder
    : !doc.folder || doc.folder === "General");
  const currentDocuments = documents.filter((doc) => activeFolder
    ? doc.folder === activeFolder || doc.folder.startsWith(`${activeFolder}/`)
    : !doc.folder || doc.folder === "General");
  const documentosEnSubcarpetas = currentDocuments.length - documentosDirectos.length;

  function documentosEnCarpeta(path: string) {
    return documents.filter((doc) => doc.folder === path || doc.folder.startsWith(`${path}/`)).length;
  }

  function subcarpetasEnCarpeta(path: string) {
    return folderPaths.filter((folder) => folder.startsWith(`${path}/`) && !folder.slice(path.length + 1).includes("/")).length;
  }

  const navItems = [
    { id: "todos" as const, label: "Página principal", icon: Home },
    { id: "expedientes" as const, label: "Expedientes", icon: FolderOpen },
  ];

  return (
    <div className="flex h-full min-h-0 gap-4">
      <aside className={cn("w-64 shrink-0 flex-col gap-3 border-r pr-4", selected ? "hidden lg:flex" : "flex")}>
        <Button size="sm" onClick={() => setShowNew((value) => !value)}>
          <Plus className="mr-2 h-4 w-4" /> {showNew ? "Ocultar alta" : "Nuevo"}
        </Button>
        <nav className="space-y-1 text-sm" aria-label="Navegación de expedientes">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => { setTab(item.id); setSelected(null); }}
                className={`flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left transition-colors ${tab === item.id && !selected ? "bg-accent font-medium text-foreground" : "text-muted-foreground hover:bg-accent"}`}
              >
                <Icon className="h-4 w-4 shrink-0" /> {item.label}
              </button>
            );
          })}
        </nav>
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto border-t pt-3">
          <p className="kicker px-2">Expedientes</p>
          {dossiersVisibles.map((dossier) => (
            <button key={dossier.id} type="button" onClick={() => void openExpediente({ scope: "expediente", ownerId: dossier.id, title: dossier.title, assignedUserId: dossier.assignedUserId, assignedUserName: dossier.assignedUserName ?? null })} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-accent">
              <FolderOpen className="h-4 w-4 shrink-0 text-brand-text" />
              <span className="min-w-0 flex-1 truncate">{dossier.title}</span>
              <span className="text-[10px] text-muted-foreground">{dossier.status}</span>
            </button>
          ))}
          {dossiersVisibles.length === 0 && <p className="px-2 text-xs text-muted-foreground">Todavía no hay expedientes.</p>}
        </div>
        <div className="space-y-2 border-t pt-3" data-expedientes-recientes-lateral>
          <p className="kicker px-2">Abiertos recientemente</p>
          {recentVisibles.slice(-5).reverse().map((doc) => (
            <button
              key={doc.id}
              type="button"
              onClick={() => {
                const found = libraryExpedienteDocuments.find((item) => item.id === doc.id);
                if (found) setPreview(found);
                recordOpen({ id: doc.id, name: doc.name });
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-xs hover:bg-accent"
              title={doc.name}
            >
              <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">{doc.name}</span>
              <Eye className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            </button>
          ))}
          {recentVisibles.length === 0 && <p className="px-2 text-xs text-muted-foreground">Aquí aparecerán los archivos que abras.</p>}
        </div>
      </aside>

      <div ref={scrollRef} className="min-w-0 flex-1 space-y-5 overflow-y-auto pr-1">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold">{tab === "todos" ? "Página principal" : "Expedientes"}</h1>
            <p className="text-sm text-muted-foreground">
              {tab === "todos"
                ? "Documentos recientes y archivos organizados dentro de expedientes creados."
                : "Cada expediente agrupa carpetas y PDF de un cliente o asunto. Ábrelo para organizar y descargar archivos."}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" className="sm:hidden" onClick={() => setShowNew((value) => !value)}>
              <Plus className="mr-1.5 h-4 w-4" /> Nuevo
            </Button>
            <Input aria-label="Buscar expediente" placeholder="Buscar expediente…" value={query} onChange={(e) => setQuery(e.target.value)} className="w-56 sm:w-72" />
          </div>
        </header>

        {error && <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">{error}</p>}

        {!selected && (
          <section data-expedientes-guia className="rounded-xl border bg-card p-4">
            <h2 className="text-sm font-semibold">Cómo se llena un expediente</h2>
            <p className="mb-3 text-xs text-muted-foreground">La alta es rápida; la organización de archivos se hace después, dentro del expediente.</p>
            <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                { titulo: "1 · Crea el expediente", texto: "Escribe un título y elige responsable. Se abre automáticamente al guardar." },
                { titulo: "2 · Prepara las carpetas", texto: "Crea subcarpetas dentro de la raíz o de otra carpeta. Puedes hacerlo antes o después." },
                { titulo: "3 · Sube los PDF", texto: "Arrastra el archivo o haz clic. Se guarda en la carpeta seleccionada y aparece en la lista." },
                { titulo: "4 · Consulta y descarga", texto: "Haz clic en un documento para descargarlo; se agrega a tus documentos recientes." },
              ].map((paso) => (
                <li key={paso.titulo} className="rounded-lg bg-subtle p-3">
                  <p className="text-xs font-semibold">{paso.titulo}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{paso.texto}</p>
                </li>
              ))}
            </ol>
          </section>
        )}

        {selected && (
          <section data-expediente-abierto className="space-y-3">
            <nav aria-label="Ruta del expediente" className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
              <button type="button" className="hover:underline" onClick={() => irACarpeta(null)}>Raíz del expediente</button>
              <span>/</span><span className="font-medium">{selected.title}</span>
              {activeFolder && activeFolder.split("/").map((parte, indice, partes) => (
                <span key={`${parte}-${indice}`} className="flex items-center gap-1">
                  <span>/</span>
                  <button type="button" className="hover:underline" onClick={() => irACarpeta(partes.slice(0, indice + 1).join("/"))}>{parte}</button>
                </span>
              ))}
            </nav>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-xl font-semibold">{selected.title}</h2>
                <p className="text-xs text-muted-foreground">Expediente {selected.scope} · {documents.length} documentos · Responsable: {selected.assignedUserName ?? "Sin asignar"}</p>
              </div>
              <div className="flex items-center gap-2">
                {selected && <Button size="sm" variant="ghost" className="lg:hidden" onClick={() => setSelected(null)}>Expedientes</Button>}
                {activeFolder && (
                  <>
                    <Button size="sm" variant="outline" onClick={subirNivel}>Subir un nivel</Button>
                    <Button size="sm" variant="outline" onClick={() => irACarpeta(null)}>Ver raíz</Button>
                  </>
                )}
                <Button size="sm" variant="ghost" onClick={() => setSelected(null)}>Cerrar</Button>
              </div>
            </div>
            <p className="rounded-lg bg-subtle p-3 text-xs text-text-2">
              Estás en <span className="font-semibold">{selected.title}</span>{activeFolder ? ` / ${activeFolder}` : " / raíz"}. Los archivos se guardan en la carpeta elegida antes de subirlos; si eliges «Expediente (raíz)», quedan sin carpeta.
            </p>
            <div className="space-y-3 rounded-xl border bg-card p-4">
              <div className="max-w-sm">
                <MemberPicker
                  members={members}
                  value={selected.assignedUserId}
                  onChange={(userId) => void cambiarResponsable(userId)}
                  label="Responsable"
                  emptyLabel="Sin asignar"
                />
              </div>
              {assignmentError && <p role="alert" className="text-xs text-danger-text">{assignmentError}</p>}
              {uploadError && <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-2 text-sm text-danger-text">{uploadError}</p>}
              <div data-expediente-alta className="space-y-3">
                <p className="kicker">1 · Elige dónde guardar</p>
                <p className="text-xs text-muted-foreground">Selecciona la carpeta destino. El nombre del archivo es opcional: si lo dejas vacío usamos el nombre del PDF.</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-text-2" htmlFor="expediente-carpeta">Carpeta destino</label>
                    <select id="expediente-carpeta" value={folderName} onChange={(e) => setFolderName(e.target.value)} className="h-10 w-full rounded-xl border bg-background px-3 text-sm">
                      <option value="">Expediente (raíz)</option>
                      {folders.filter((folder) => folder.path !== "General").map((folder) => <option key={folder.id} value={folder.path}>{folder.path}</option>)}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-text-2" htmlFor="expediente-archivo">Nombre del archivo <span className="font-normal text-text-3">(opcional)</span></label>
                    <Input id="expediente-archivo" value={docName} onChange={(e) => setDocName(e.target.value)} placeholder="Si lo dejas vacío usamos el del PDF" />
                  </div>
                </div>
                <p className="kicker">2 · Arrastra o elige el PDF</p>
                <p className="text-xs text-muted-foreground">Al soltarlo se sube de inmediato y aparece abajo, en la lista de archivos de esta carpeta.</p>
                <label
                  onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(event) => { event.preventDefault(); setDragging(false); chooseFile(event.dataTransfer.files?.[0]); }}
                  className={`flex cursor-pointer flex-col items-center gap-1.5 rounded-xl border-2 border-dashed p-6 text-center transition-colors ${dragging ? "border-brand bg-brand-soft" : "border-border-strong bg-subtle hover:border-brand"}`}
                >
                  <UploadCloud className="h-8 w-8 text-brand" strokeWidth={1.6} />
                  <span className="text-sm font-semibold">{uploading ? "Subiendo…" : "Arrastra un PDF aquí o haz clic para elegirlo"}</span>
                  <span className="text-xs text-text-3">Solo PDF · máximo 10 MiB</span>
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    className="hidden"
                    disabled={uploading}
                    onChange={(event) => { chooseFile(event.target.files?.[0]); event.target.value = ""; }}
                  />
                </label>
                <p className="kicker">3 · Crea una carpeta si la necesitas</p>
                <p className="text-xs text-muted-foreground">La subcarpeta se crea dentro de la ubicación elegida. Luego haz clic en ella para entrar y guardar documentos ahí.</p>
              </div>
              <div className="grid gap-2 rounded-lg border border-dashed p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end" data-expediente-subcarpetas>
                <div className="space-y-1">
                  <label className="text-xs text-muted-foreground" htmlFor="expediente-parent-folder">Crear subcarpeta dentro de</label>
                  <select id="expediente-parent-folder" value={folderParent} onChange={(e) => setFolderParent(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
                    <option value="">Raíz del expediente</option>
                    {folders.map((folder) => <option key={folder.id} value={folder.path}>{folder.path}</option>)}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-muted-foreground" htmlFor="expediente-subfolder-name">Nombre de la subcarpeta</label>
                  <Input ref={subfolderRef} id="expediente-subfolder-name" value={subfolderName} onChange={(e) => setSubfolderName(e.target.value)} placeholder="Ej. Identificaciones" />
                </div>
                <Button size="sm" variant="outline" disabled={!subfolderName.trim()} onClick={() => void crearSubcarpeta()}>Crear carpeta</Button>
                {folderError && <p role="alert" className="text-xs text-danger-text sm:col-span-3">{folderError}</p>}
              </div>
              <div className="mt-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold">Carpetas en esta ubicación ({childFolders.length})</h3>
                    <p className="text-xs text-muted-foreground">Ordenadas por nombre A-Z. Haz clic en una para entrar y ver lo que hay dentro.</p>
                  </div>
                  <Button size="sm" variant="outline" onClick={nuevaCarpetaAqui}><FolderPlus className="mr-1.5 h-4 w-4" /> Nueva carpeta aquí</Button>
                </div>
                {childFolders.length > 0 ? (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                     {childFolderRows.map((folder) => (
                     <div key={folder.id} className={cn("flex min-w-0 items-center gap-2 rounded-xl border bg-card p-3 transition-colors hover:border-brand hover:bg-accent", activeFolder === folder.path && "border-brand bg-accent")}>
                       <button type="button" data-expediente-carpeta={folder.path} title={`Abrir carpeta ${folder.path}`} onClick={() => irACarpeta(folder.path)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                       <span className="shrink-0 rounded-lg bg-brand-soft p-2"><Folder className="h-5 w-5 text-brand-text" /></span>
                       <span className="min-w-0">
                         <span className="block truncate text-sm font-medium">{folder.name}</span>
                         <span className="block text-[11px] text-muted-foreground">{subcarpetasEnCarpeta(folder.path)} carpetas · {documentosEnCarpeta(folder.path)} PDF</span>
                       </span>
                       </button>
                       <button type="button" aria-label={`Eliminar carpeta ${folder.name}`} title="Eliminar carpeta" onClick={() => void eliminarCarpeta(folder)} className="rounded-md p-1.5 text-muted-foreground hover:bg-danger-tint hover:text-danger-text"><Trash2 className="h-4 w-4" /></button>
                     </div>
                   ))}
                  </div>
                ) : (
                  <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">Todavía no hay carpetas en esta ubicación. Usa «Nueva carpeta aquí» para crear la primera.</p>
                )}
              </div>
              <div className="mt-4">
                <h3 className="mb-2 text-sm font-semibold">Archivos {activeFolder ? `en ${activeFolder.split("/").at(-1)}` : "en la raíz"} ({documentosDirectos.length})</h3>
                <p className="mb-2 text-xs text-muted-foreground">
                  {documentosEnSubcarpetas > 0
                    ? `Hay ${documentosEnSubcarpetas} PDF más en subcarpetas. Entra a cada carpeta para verlos, como en Drive.`
                    : "Haz clic en «Descargar» para abrir el PDF. La apertura queda registrada en la página principal."}
                </p>
                <div className="space-y-2">
                    {documentosDirectos.map((doc) => <DriveFileCard key={doc.id} doc={doc} onPreview={() => { recordOpen(doc); setPreview(doc); }} onDownload={() => recordOpen(doc)} onDelete={() => void eliminarDocumento(doc)} />)}
                </div>
                {documentosDirectos.length === 0 && (
                  <div className="space-y-2 rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
                    <p>Sin documentos directos en esta carpeta. {documentosEnSubcarpetas > 0 ? "Revisa las carpetas de arriba." : ""}</p>
                    <button type="button" className="font-medium text-brand-text hover:underline" onClick={() => irACarpeta(null)}>Ver la raíz del expediente</button>
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {showNew && (
          <Card data-expediente-nuevo>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Nuevo expediente</CardTitle>
            <p className="text-xs text-muted-foreground">Paso 1 · El título es obligatorio; el responsable es opcional y se puede cambiar después.</p>
          </CardHeader>
          <CardContent className="flex flex-wrap items-end gap-2">
            <div className="min-w-64 flex-1 space-y-1">
              <label className="text-xs text-muted-foreground" htmlFor="expediente-titulo">Título del expediente</label>
              <Input id="expediente-titulo" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="Ej. Expediente cliente Lumark" />
              <p className="text-[11px] text-text-3">Usa un nombre que identifique al cliente o asunto; aparecerá en el listado.</p>
            </div>
            <div className="min-w-56 flex-1">
              <MemberPicker members={members} value={newAssignedUserId} onChange={setNewAssignedUserId} label="Responsable" emptyLabel="Sin asignar" />
            </div>
            <Button onClick={() => void crearExpediente()} disabled={!newTitle.trim()}>Crear expediente</Button>
            <p className="w-full text-[11px] text-text-3">Al crear, el expediente se abre solo y ya puedes empezar a subir documentos.</p>
          </CardContent>
            {createError && <p role="alert" className="px-4 pb-3 text-sm text-danger-text">{createError}</p>}
          </Card>
        )}

        {tab === "todos" && !selected && (
          <section data-expedientes-recientes className="space-y-5">
            {(libraryExpedienteDocuments.length > 0 || libraryExpedienteFolders.length > 0) && (
              <div data-expedientes-biblioteca className="space-y-3 rounded-xl border bg-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold">Documentos y carpetas disponibles</h2>
                    <p className="text-xs text-muted-foreground">Aquí aparecen los PDF y carpetas de expedientes existentes.</p>
                  </div>
                  {libraryFolder && <div className="flex items-center gap-2"><Button size="sm" variant="outline" onClick={libraryUp}>Subir un nivel</Button><Button size="sm" variant="outline" onClick={() => openLibraryFolder(null)}>Ver raíz</Button></div>}
                </div>
                <nav aria-label="Ruta de documentos" className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                  <button type="button" className="hover:underline" onClick={() => openLibraryFolder(null)}>Todos los documentos</button>
                  {libraryFolder && libraryFolder.split("/").map((part, index, parts) => <span key={`${part}-${index}`} className="flex items-center gap-1"><span>/</span><button type="button" className="hover:underline" onClick={() => openLibraryFolder(parts.slice(0, index + 1).join("/"))}>{part}</button></span>)}
                </nav>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                   {libraryChildFolders.map((folder) => <button key={folder} type="button" data-expediente-biblioteca-carpeta={folder} onClick={() => openLibraryFolder(folder)} className="flex min-w-0 items-center gap-3 rounded-xl border bg-card p-3 text-left transition-colors hover:border-brand hover:bg-accent"><span className="shrink-0 rounded-lg bg-brand-soft p-2"><Folder className="h-5 w-5 text-brand-text" /></span><span className="min-w-0"><span className="block truncate text-sm font-medium">{folder.split("/").at(-1)}</span><span className="block text-[11px] text-muted-foreground">{libraryFolderCount(folder)} carpetas · {libraryFolderDocumentCount(folder)} PDF</span></span></button>)}
                </div>
                <div className="space-y-2">
                     {libraryDirectDocuments.map((doc) => <DriveFileCard key={doc.id} doc={doc} onPreview={() => { recordOpen(doc); setPreview(doc); }} onDownload={() => recordOpen(doc)} onDelete={() => void eliminarDocumento(doc)} />)}
                </div>
                {libraryDirectDocuments.length === 0 && libraryNestedDocuments.length === 0 && <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">No hay documentos directamente en esta ubicación.</p>}
                {libraryFolder && libraryDirectDocuments.length === 0 && libraryNestedDocuments.length > 0 && <p className="text-xs text-muted-foreground">Hay {libraryNestedDocuments.length} PDF en subcarpetas. Entra a una carpeta para verlos.</p>}
              </div>
            )}
            <h2 className="mb-2 text-sm font-semibold">Documentos abiertos recientemente</h2>
            {recentVisibles.length === 0 ? (
              <p className="text-sm text-muted-foreground">Todavía no has abierto documentos. Ábrelos desde un expediente para verlos aquí.</p>
            ) : (
              <div className="space-y-2">
                {recentVisibles.map((doc) => (
                  <div key={doc.id} className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-3">
                    <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{doc.name}</p>
                      <p className="text-xs text-muted-foreground">{doc.owner} · abierto {new Date(doc.openedAt).toLocaleString()}</p>
                    </div>
                    <button type="button" onClick={() => { recordOpen({ id: doc.id, name: doc.name }); setPreview(libraryExpedienteDocuments.find((item) => item.id === doc.id) ?? null); }} className="inline-flex items-center gap-1 rounded-md border px-3 py-1.5 text-xs font-medium hover:bg-accent"><Eye className="h-3 w-3" /> Abrir</button>
                    <a href={`/api/expedientes/documentos/${doc.id}?download=1`} download onClick={() => recordOpen({ id: doc.id, name: doc.name })} className="inline-flex items-center gap-1 rounded-md border px-3 py-1.5 text-xs font-medium hover:bg-accent"><Download className="h-3 w-3" /> Descargar</a>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {tab === "expedientes" && !selected && (
          <section data-expedientes-propios>
            <h2 className="mb-2 text-sm font-semibold">Expedientes</h2>
            {dossiersVisibles.length === 0 ? (
              <p className="text-sm text-muted-foreground">Todavía no hay expedientes.</p>
            ) : (
              <div className="space-y-2">
                {dossiersVisibles.map((dossier) => (
                  <div key={dossier.id} data-expediente-id={dossier.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{dossier.title}</p>
                      <p className="text-xs text-muted-foreground">Responsable: {dossier.assignedUserName ?? "Sin asignar"}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant="success">{dossier.status}</Badge>
                      <Button size="sm" variant="outline" onClick={() => void openExpediente({ scope: "expediente", ownerId: dossier.id, title: dossier.title, assignedUserId: dossier.assignedUserId, assignedUserName: dossier.assignedUserName ?? null })}>Abrir</Button>
                      <Button size="sm" variant="destructive" onClick={() => void eliminarExpediente(dossier.id)}>Eliminar</Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {preview && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label={`Previsualización de ${preview.name}`}>
            <div className="flex h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-xl bg-card shadow-2xl">
              <div className="flex items-center gap-3 border-b px-4 py-3">
                <FileText className="h-4 w-4 text-brand-text" />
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
  );
}
