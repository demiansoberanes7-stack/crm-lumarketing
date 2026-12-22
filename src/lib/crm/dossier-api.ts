import type { Dossier, DossierDocument, DossierDocumentEvent } from "@/types/crm";
import { formatBytes } from "@/lib/expedientes-documentos";
import { ApiError, apiRequest } from "@/lib/crm/property-api";

type ApiDossier = {
  id: string;
  scope: "propiedad" | "cliente" | "contrato";
  title: string;
  propertyId: string | null;
  contractId: string | null;
  contactId: string | null;
  relatedName: string;
  advisorUserId: string | null;
  advisorName: string | null;
  status: "abierto" | "completo" | "cerrado";
  createdAt: string;
  updatedAt: string;
  documents: Array<{
    id: string;
    expedienteId: string;
    name: string;
    category: string;
    status: string;
    mimeType: string;
    sizeBytes: number;
    notes: string | null;
    uploadedBy: string | null;
    uploaderName: string | null;
    reviewedAt: string | null;
    createdAt: string;
    updatedAt: string;
    events: Array<{
      id: string;
      eventType: "documento_subido" | "documento_estado_actualizado";
      fromStatus: string | null;
      toStatus: string;
      notes: string | null;
      actorUserId: string | null;
      actorName: string | null;
      createdAt: string;
    }>;
  }>;
};

const STATUS_MAP: Record<string, DossierDocument["status"]> = {
  pendiente: "Pendiente",
  en_revision: "En revisión",
  aprobado: "Aprobado",
  rechazado: "Rechazado",
};

const CATEGORY_MAP: Record<string, DossierDocument["category"]> = {
  contrato: "Contrato",
  identificacion: "Identificación",
  comprobante: "Comprobante",
  escritura: "Escritura",
  adicional: "Adicional",
};

function mapDossier(dossier: ApiDossier): Dossier {
  return {
    id: dossier.id,
    scope: dossier.scope === "propiedad" ? "Propiedad" : dossier.scope === "contrato" ? "Contrato" : "Cliente",
    title: dossier.title,
    relatedName: dossier.relatedName,
    propertyId: dossier.propertyId,
    contractId: dossier.contractId,
    contactId: dossier.contactId,
    advisorId: dossier.advisorUserId ?? "",
    advisorName: dossier.advisorName,
    status: dossier.status,
    createdAt: dossier.createdAt,
    updatedAt: dossier.updatedAt,
    documents: dossier.documents.map((doc): DossierDocument => ({
      id: doc.id,
      expedienteId: doc.expedienteId,
      name: doc.name,
      category: CATEGORY_MAP[doc.category] ?? "Adicional",
      status: STATUS_MAP[doc.status] ?? "Pendiente",
      mimeType: doc.mimeType,
      sizeBytes: doc.sizeBytes,
      notes: doc.notes,
      uploaderName: doc.uploaderName,
      reviewedAt: doc.reviewedAt,
      uploadedAt: doc.createdAt,
      responsible: doc.uploaderName ?? "Usuario no disponible",
      fileSize: formatBytes(doc.sizeBytes),
      events: doc.events.map((event): DossierDocumentEvent => ({
        ...event,
        fromStatus: event.fromStatus ? STATUS_MAP[event.fromStatus] ?? "Pendiente" : null,
        toStatus: STATUS_MAP[event.toStatus] ?? "Pendiente",
      })),
    })),
  };
}

export async function loadDossiers(): Promise<Dossier[]> {
  const data = await apiRequest<{ expedientes: ApiDossier[] }>("/api/expedientes");
  return data.expedientes.map(mapDossier);
}

export type CreateDossierInput = {
  scope: "propiedad" | "cliente" | "contrato";
  title: string;
  propertyId?: string | null;
  contractId?: string | null;
  contactId?: string | null;
  advisorUserId?: string | null;
};

export async function createDossier(input: CreateDossierInput): Promise<string> {
  const result = await apiRequest<{ id: string }>("/api/expedientes", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: JSON.stringify(input),
  });
  return result.id;
}

export async function uploadDossierDocument(
  dossierId: string,
  file: File,
  category: "contrato" | "identificacion" | "comprobante" | "escritura" | "adicional",
): Promise<string> {
  const form = new FormData();
  form.append("file", file);
  form.append("name", file.name);
  form.append("category", category);
  const result = await apiRequest<{ documentId: string }>(
    `/api/expedientes/${encodeURIComponent(dossierId)}/documentos`,
    {
      method: "POST",
      headers: { "Idempotency-Key": crypto.randomUUID() },
      body: form,
    },
  );
  return result.documentId;
}

export async function reviewDossierDocument(
  docId: string,
  status: "pendiente" | "en_revision" | "aprobado" | "rechazado",
  notes: string | null | undefined,
): Promise<void> {
  await apiRequest(`/api/expedientes/documentos/${encodeURIComponent(docId)}/estado`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: JSON.stringify(notes === undefined ? { status } : { status, notes }),
  });
}

export async function loadDossierDocumentBlob(docId: string, attachment = false): Promise<Blob> {
  const query = attachment ? "?disposition=attachment" : "";
  const response = await fetch(`/api/expedientes/documentos/${encodeURIComponent(docId)}/contenido${query}`, {
    cache: "no-store",
    credentials: "same-origin",
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: { code?: string; message?: string } } | null;
    throw new ApiError(response.status, body?.error?.code ?? "document_unavailable", body?.error?.message ?? "No se pudo abrir el documento");
  }
  return response.blob();
}
