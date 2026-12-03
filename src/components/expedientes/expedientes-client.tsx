"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/page-header";
import { formatMoneyCents } from "@/lib/money";
import { MemberPicker, type CrmMember } from "@/components/member-picker";

type Contrato = {
  id: string;
  tenantName: string;
  monthlyRent: number;
  currency: string;
  status: string;
  startDate: string;
  endDate: string;
  assignedUserId: string | null;
  assignedUserName?: string | null;
};

type Contacto = {
  id: string;
  name: string;
  phone: string | null;
  notes: string | null;
  stageName: string | null;
  assignedUserId: string | null;
  assignedUserName?: string | null;
};

type Documento = {
  id: string;
  folder: string;
  name: string;
  bytes: number;
  createdAt: string;
};
type ExpedienteFolder = { id: string; name: string; path: string; parentPath: string | null };

type Dossier = { id: string; title: string; status: string; createdAt: string; assignedUserId: string | null; assignedUserName?: string | null };

type Selected = { scope: "contrato" | "cliente" | "expediente"; ownerId: string; title: string; assignedUserId: string | null; assignedUserName: string | null };

type Tab = "todos" | "contratos" | "clientes";

export function ExpedientesClient() {
  const [tab, setTab] = useState<Tab>("todos");
  const [query, setQuery] = useState("");
  const [contratos, setContratos] = useState<Contrato[]>([]);
  const [contactos, setContactos] = useState<Contacto[]>([]);
  const [dossiers, setDossiers] = useState<Dossier[]>([]);
  const [showNew, setShowNew] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newAssignedUserId, setNewAssignedUserId] = useState<string | null>(null);
  const [members, setMembers] = useState<CrmMember[]>([]);
  const [selected, setSelected] = useState<Selected | null>(null);
  const [documents, setDocuments] = useState<Documento[]>([]);
  const [folders, setFolders] = useState<ExpedienteFolder[]>([]);
  const [uploadError, setUploadError] = useState("");
  const [folderError, setFolderError] = useState("");
  const [uploading, setUploading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [folderName, setFolderName] = useState("");
  const [folderParent, setFolderParent] = useState("");
  const [subfolderName, setSubfolderName] = useState("");
  const [docName, setDocName] = useState("");
  const [error, setError] = useState("");
  const [createError, setCreateError] = useState("");
  const [assignmentError, setAssignmentError] = useState("");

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
      const [rentasRes, contactsRes, dossiersRes, membersRes] = await Promise.all([
        fetch("/api/rentas/contratos").catch(() => null),
        fetch("/api/contacts").catch(() => null),
        fetch("/api/expedientes").catch(() => null),
        fetch("/api/members").catch(() => null),
      ]);
      if (rentasRes?.ok) {
        const rentas = (await rentasRes.json()) as { contracts: Contrato[] };
        setContratos(rentas.contracts ?? []);
      } else setContratos([]);
      if (contactsRes?.ok) {
        const contacts = (await contactsRes.json()) as { contacts: Contacto[] };
        setContactos(contacts.contacts ?? []);
      } else setContactos([]);
      if (dossiersRes?.ok) {
        const dossiersData = (await dossiersRes.json()) as { dossiers: Dossier[] };
        setDossiers(dossiersData.dossiers ?? []);
        setError("");
      } else {
        setDossiers([]);
        setError("No se pudo leer la lista de expedientes.");
      }
      if (membersRes?.ok) {
        const data = await membersRes.json() as { members: CrmMember[] };
        setMembers(data.members ?? []);
      }
    })();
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
    scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    await loadDocuments(next.scope, next.ownerId);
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
    } else if (selected.scope === "cliente") {
      setContactos((current) => current.map((contact) => contact.id === selected.ownerId ? { ...contact, assignedUserId, assignedUserName } : contact));
    } else {
      setContratos((current) => current.map((contract) => contract.id === selected.ownerId ? { ...contract, assignedUserId, assignedUserName } : contract));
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
    setSubfolderName("");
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

  const contratosVisibles = contratos.filter((c) => !query.trim() || `${c.tenantName} ${c.id}`.toLowerCase().includes(query.trim().toLowerCase()));
  const contactosVisibles = contactos.filter((c) => !query.trim() || `${c.name} ${c.phone ?? ""}`.toLowerCase().includes(query.trim().toLowerCase()));
  const showContratos = tab === "todos" || tab === "contratos";
  const showClientes = tab === "todos" || tab === "clientes";
  const rootDocs = documents.filter((doc) => !doc.folder || doc.folder === "General");
  const folderPaths = Array.from(new Set([
    ...folders.map((folder) => folder.path),
    ...documents.map((doc) => doc.folder).filter((folder) => Boolean(folder) && folder !== "General"),
  ])).sort();

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        module="Trabajo · Expedientes"
        title="Expedientes"
        description="Documentos generales y expedientes de clientes del negocio."
        actions={
          <>
          <Button size="sm" onClick={() => setShowNew((value) => !value)}>
            {showNew ? "Ocultar alta" : "Nuevo expediente"}
          </Button>
          <div className="flex gap-1" role="group" aria-label="Ámbito de expedientes">
            {(["todos", "contratos", "clientes"] as const).map((value) => (
              <Button key={value} size="sm" variant={tab === value ? "default" : "outline"} onClick={() => setTab(value)}>
                {value === "todos" ? "Todos" : value === "contratos" ? "Generales" : "Clientes"}
              </Button>
            ))}
          </div>
          </>
        }
      >
        <div className="mt-3">
          <Input aria-label="Buscar expediente" placeholder="Buscar por inquilino, cliente o folio…" value={query} onChange={(e) => setQuery(e.target.value)} className="max-w-md" />
        </div>
      </PageHeader>

      <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
        {error && <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">{error}</p>}

        {selected && (
          <Card data-expediente-abierto>
            <CardHeader className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-sm">{selected.title}</CardTitle>
                <p className="text-xs text-muted-foreground">Expediente {selected.scope} · {documents.length} documentos</p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setSelected(null)}>Cerrar</Button>
            </CardHeader>
            <CardContent className="space-y-3">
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
              <div data-expediente-alta className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <label className="text-xs text-muted-foreground" htmlFor="expediente-carpeta">Carpeta destino</label>
                  <select id="expediente-carpeta" value={folderName} onChange={(e) => setFolderName(e.target.value)} className="h-10 w-full rounded-xl border bg-background px-3 text-sm">
                    <option value="">Expediente (raíz)</option>
                    {folders.filter((folder) => folder.path !== "General").map((folder) => <option key={folder.id} value={folder.path}>{folder.path}</option>)}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs text-muted-foreground" htmlFor="expediente-archivo">Nombre del archivo</label>
                  <Input id="expediente-archivo" value={docName} onChange={(e) => setDocName(e.target.value)} placeholder="Ej. Contrato de arrendamiento.pdf" />
                </div>
                <div className="flex items-end">
                  <label className="flex h-10 w-full cursor-pointer items-center justify-center rounded-xl border bg-card px-3 text-sm font-medium transition-colors hover:bg-accent">
                    {uploading ? "Subiendo…" : "Seleccionar PDF"}
                    <input
                      type="file"
                      accept="application/pdf,.pdf"
                      className="hidden"
                      disabled={uploading}
                      onChange={(event) => {
                        void upload(event.target.files?.[0], folderName, docName);
                        event.target.value = "";
                      }}
                    />
                  </label>
                </div>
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
                  <Input id="expediente-subfolder-name" value={subfolderName} onChange={(e) => setSubfolderName(e.target.value)} placeholder="Ej. Identificaciones" />
                </div>
                <Button size="sm" variant="outline" disabled={!subfolderName.trim()} onClick={() => void crearSubcarpeta()}>Crear carpeta</Button>
                {folderError && <p role="alert" className="text-xs text-danger-text sm:col-span-3">{folderError}</p>}
              </div>
              <section data-expediente-carpeta="" className="rounded-lg border p-3">
                <h4 className="text-sm font-medium">Expediente (raíz)</h4>
                {rootDocs.length ? (
                  <ul className="mt-2 space-y-1">
                    {rootDocs.map((doc) => (
                      <li key={doc.id} className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate">{doc.name}</span>
                        <a href={`/api/expedientes/documentos/${doc.id}`} className="shrink-0 font-semibold underline">Descargar</a>
                      </li>
                    ))}
                  </ul>
                ) : <p className="mt-2 text-xs text-muted-foreground">Sin documentos en la raíz del expediente.</p>}
              </section>
              {folderPaths.map((carpeta) => {
                const docs = documents.filter((doc) => doc.folder === carpeta);
                return (
                  <section key={carpeta} data-expediente-carpeta={carpeta} className="rounded-lg border p-3">
                    <h4 className="text-sm font-medium">{carpeta}</h4>
                    {docs.length ? (
                      <ul className="mt-2 space-y-1">
                        {docs.map((doc) => (
                          <li key={doc.id} className="flex items-center justify-between gap-2 text-xs">
                            <span className="truncate">{doc.name}</span>
                            <a href={`/api/expedientes/documentos/${doc.id}`} className="shrink-0 font-semibold underline">Descargar</a>
                          </li>
                        ))}
                      </ul>
                    ) : <p className="mt-2 text-xs text-muted-foreground">Carpeta vacía</p>}
                  </section>
                );
              })}
            </CardContent>
          </Card>
        )}

        {showNew && (
          <Card data-expediente-nuevo>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Nuevo expediente</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap items-end gap-2">
              <div className="min-w-64 flex-1 space-y-1">
                <label className="text-xs text-muted-foreground" htmlFor="expediente-titulo">Título</label>
                <Input id="expediente-titulo" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="Ej. Expediente cliente Lumark" />
              </div>
              <div className="min-w-56 flex-1">
                <MemberPicker members={members} value={newAssignedUserId} onChange={setNewAssignedUserId} label="Responsable" emptyLabel="Sin asignar" />
              </div>
              <Button onClick={() => void crearExpediente()} disabled={!newTitle.trim()}>Crear expediente</Button>
            </CardContent>
            {createError && <p role="alert" className="px-4 pb-3 text-sm text-danger-text">{createError}</p>}
          </Card>
        )}

        {showContratos && dossiers.length > 0 && (
          <section data-expedientes-propios>
            <h2 className="mb-2 text-sm font-semibold">Expedientes creados</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {dossiers.filter((d) => !query.trim() || d.title.toLowerCase().includes(query.trim().toLowerCase())).map((dossier) => (
                <Card key={dossier.id} data-expediente-id={dossier.id}>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm">{dossier.title}</CardTitle>
                      <p className="text-xs text-muted-foreground">Responsable: {dossier.assignedUserName ?? "Sin asignar"}</p>
                  </CardHeader>
                  <CardContent className="flex items-center justify-between gap-2">
                    <Badge variant="success">{dossier.status}</Badge>
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" onClick={() => void openExpediente({ scope: "expediente", ownerId: dossier.id, title: dossier.title, assignedUserId: dossier.assignedUserId, assignedUserName: dossier.assignedUserName ?? null })}>Abrir</Button>
                      <Button size="sm" variant="destructive" onClick={() => void eliminarExpediente(dossier.id)}>Eliminar</Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </section>
        )}

        {showContratos && (
          <section data-expedientes-contratos>
            <h2 className="mb-2 text-sm font-semibold">Generales</h2>
            {contratosVisibles.length === 0 ? (
              <p className="text-sm text-muted-foreground">Sin contratos registrados.</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {contratosVisibles.map((contrato) => (
                  <Card key={contrato.id} data-expediente-id={contrato.id}>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm">{contrato.tenantName}</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2 text-xs text-muted-foreground">
                      <div className="flex items-center justify-between gap-2">
                        <Badge variant="success">{contrato.status}</Badge>
                        <span className="font-mono text-[10px]">{contrato.id}</span>
                      </div>
                      <p>Renta: {formatMoneyCents(contrato.monthlyRent, contrato.currency)}</p>
                      <p>Vigencia: {contrato.startDate} — {contrato.endDate}</p>
                      <p>Responsable: {contrato.assignedUserName ?? "Sin asignar"}</p>
                      <Button size="sm" variant="outline" onClick={() => void openExpediente({ scope: "contrato", ownerId: contrato.id, title: contrato.tenantName, assignedUserId: contrato.assignedUserId, assignedUserName: contrato.assignedUserName ?? null })}>
                        Abrir expediente
                      </Button>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </section>
        )}

        {showClientes && (
          <section data-expedientes-clientes>
            <h2 className="mb-2 text-sm font-semibold">Clientes</h2>
            {contactosVisibles.length === 0 ? (
              <p className="text-sm text-muted-foreground">Sin clientes registrados.</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {contactosVisibles.slice(0, 30).map((contacto) => (
                  <Card key={contacto.id} data-expediente-id={contacto.id}>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm">{contacto.name}</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-1 text-xs text-muted-foreground">
                      <p>Contacto: {contacto.phone ?? "Sin teléfono"}</p>
                      {contacto.stageName && <Badge variant="outline">{contacto.stageName}</Badge>}
                      <p>Responsable: {contacto.assignedUserName ?? "Sin asignar"}</p>
                      {contacto.notes && <p className="line-clamp-2">{contacto.notes}</p>}
                      <Button size="sm" variant="outline" onClick={() => void openExpediente({ scope: "cliente", ownerId: contacto.id, title: contacto.name, assignedUserId: contacto.assignedUserId, assignedUserName: contacto.assignedUserName ?? null })}>
                        Abrir expediente
                      </Button>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </section>
        )}

      </div>
    </div>
  );
}
