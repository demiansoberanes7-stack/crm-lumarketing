"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/page-header";
import { formatMoneyCents } from "@/lib/money";

type Contrato = {
  id: string;
  tenantName: string;
  monthlyRent: number;
  currency: string;
  status: string;
  startDate: string;
  endDate: string;
};

type Contacto = {
  id: string;
  name: string;
  phone: string | null;
  notes: string | null;
  stageName: string | null;
};

type Documento = {
  id: string;
  folder: string;
  name: string;
  bytes: number;
  createdAt: string;
};

type Selected = { scope: "contrato" | "cliente"; ownerId: string; title: string };

type Tab = "todos" | "contratos" | "clientes";

const CARPETAS = ["Contrato", "Identificación", "Comprobantes", "Escritura", "Otros"] as const;

export function ExpedientesClient() {
  const [tab, setTab] = useState<Tab>("todos");
  const [query, setQuery] = useState("");
  const [contratos, setContratos] = useState<Contrato[]>([]);
  const [contactos, setContactos] = useState<Contacto[]>([]);
  const [selected, setSelected] = useState<Selected | null>(null);
  const [documents, setDocuments] = useState<Documento[]>([]);
  const [uploadError, setUploadError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  const loadDocuments = useCallback(async (scope: string, ownerId: string) => {
    const res = await fetch(`/api/expedientes/documentos?scope=${scope}&ownerId=${encodeURIComponent(ownerId)}`).catch(() => null);
    if (!res?.ok) {
      setDocuments([]);
      return;
    }
    const data = (await res.json()) as { documents: Documento[] };
    setDocuments(data.documents ?? []);
  }, []);

  useEffect(() => {
    void (async () => {
      const [rentasRes, contactsRes] = await Promise.all([
        fetch("/api/rentas/contratos"),
        fetch("/api/contacts"),
      ]);
      if (!rentasRes.ok || !contactsRes.ok) {
        setError("No se pudo leer el historial de expedientes.");
        return;
      }
      const rentas = (await rentasRes.json()) as { contracts: Contrato[] };
      const contacts = (await contactsRes.json()) as { contacts: Contacto[] };
      setContratos(rentas.contracts ?? []);
      setContactos(contacts.contacts ?? []);
    })();
  }, []);

  async function openExpediente(next: Selected) {
    setSelected(next);
    setUploadError("");
    await loadDocuments(next.scope, next.ownerId);
  }

  async function upload(file: File | undefined, folder: string) {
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
    form.append("name", file.name);
    const res = await fetch("/api/expedientes/documentos", { method: "POST", body: form }).catch(() => null);
    setUploading(false);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      setUploadError(data?.error?.message ?? "No se pudo subir el documento.");
      return;
    }
    await loadDocuments(selected.scope, selected.ownerId);
  }

  const contratosVisibles = contratos.filter((c) => !query.trim() || `${c.tenantName} ${c.id}`.toLowerCase().includes(query.trim().toLowerCase()));
  const contactosVisibles = contactos.filter((c) => !query.trim() || `${c.name} ${c.phone ?? ""}`.toLowerCase().includes(query.trim().toLowerCase()));
  const showContratos = tab === "todos" || tab === "contratos";
  const showClientes = tab === "todos" || tab === "clientes";

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        module="Trabajo · Expedientes"
        title="Expedientes"
        description="Historial documental de contratos y clientes del negocio."
        actions={
          <div className="flex gap-1" role="group" aria-label="Ámbito de expedientes">
            {(["todos", "contratos", "clientes"] as const).map((value) => (
              <Button key={value} size="sm" variant={tab === value ? "default" : "outline"} onClick={() => setTab(value)}>
                {value === "todos" ? "Todos" : value === "contratos" ? "Contratos" : "Clientes"}
              </Button>
            ))}
          </div>
        }
      >
        <div className="mt-3">
          <Input aria-label="Buscar expediente" placeholder="Buscar por inquilino, cliente o folio…" value={query} onChange={(e) => setQuery(e.target.value)} className="max-w-md" />
        </div>
      </PageHeader>

      <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
        {error && <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">{error}</p>}

        {showContratos && (
          <section data-expedientes-contratos>
            <h2 className="mb-2 text-sm font-semibold">Contratos</h2>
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
                      <Button size="sm" variant="outline" onClick={() => void openExpediente({ scope: "contrato", ownerId: contrato.id, title: contrato.tenantName })}>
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
                      <p>{contacto.phone ?? "Sin teléfono"}</p>
                      {contacto.stageName && <Badge variant="outline">{contacto.stageName}</Badge>}
                      {contacto.notes && <p className="line-clamp-2">{contacto.notes}</p>}
                      <Button size="sm" variant="outline" onClick={() => void openExpediente({ scope: "cliente", ownerId: contacto.id, title: contacto.name })}>
                        Abrir expediente
                      </Button>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </section>
        )}

        {selected && (
          <Card data-expediente-abierto className="lg:sticky lg:top-0">
            <CardHeader className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-sm">{selected.title}</CardTitle>
                <p className="text-xs text-muted-foreground">Expediente {selected.scope} · {documents.length} documentos</p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setSelected(null)}>Cerrar</Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {uploadError && <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-2 text-sm text-danger-text">{uploadError}</p>}
              {CARPETAS.map((carpeta) => {
                const docs = documents.filter((doc) => doc.folder === carpeta);
                return (
                  <section key={carpeta} data-expediente-carpeta={carpeta} className="rounded-lg border p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-sm font-medium">{carpeta}</h4>
                      <label className="cursor-pointer text-xs font-semibold underline">
                        Subir PDF
                        <input
                          type="file"
                          accept="application/pdf,.pdf"
                          className="hidden"
                          disabled={uploading}
                          onChange={(event) => {
                            void upload(event.target.files?.[0], carpeta);
                            event.target.value = "";
                          }}
                        />
                      </label>
                    </div>
                    {docs.length === 0 ? (
                      <p className="mt-1 text-xs text-muted-foreground">Sin documentos en esta carpeta.</p>
                    ) : (
                      <ul className="mt-2 space-y-1">
                        {docs.map((doc) => (
                          <li key={doc.id} className="flex items-center justify-between gap-2 text-xs">
                            <span className="truncate">{doc.name}</span>
                            <a href={`/api/expedientes/documentos/${doc.id}`} className="shrink-0 font-semibold underline">Descargar</a>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                );
              })}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
