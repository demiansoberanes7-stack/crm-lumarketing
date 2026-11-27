"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type {
  Advisor,
  Conversation,
  Dossier,
  DossierDocument,
  Lead,
  ModuleId,
  PermissionAction,
  PipelineStage,
  Property,
  RentalContract,
  RentPayment,
  RoleId,
  RolePermissionsMatrix,
  ToastItem,
  Visit,
  VisitStatus,
} from "@/types/crm";
import {
  INITIAL_ADVISORS,
  INITIAL_CONVERSATIONS,
  INITIAL_ROLE_PERMISSIONS,
} from "@/lib/crm/mockData";
import { getVisibleModules } from "@/lib/crm/crmLogic";
import { ToastNotifications } from "@/components/inmobiliaria/ui/Primitives";

// ─── Helpers de mapeo API → tipo CRM ────────────────────────────────────────

type ApiProperty = {
  id: string;
  code: string;
  type: string;
  address: string;
  city: string;
  neighborhood: string;
  areaM2: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  parking: number | null;
  description: string | null;
  coordinates: { lat: number; lng: number } | null;
  createdAt: string;
  listings: Array<{
    id: string;
    operation: string;
    priceCents: number;
    currency: string;
    status: string;
  }>;
  assignments: Array<{ userId: string; name: string; assignedAt: string }>;
  photos: Array<{ id: string; url: string; isPrimary: boolean; position: number }>;
  owners?: Array<{ id: string; name: string }>;
};

function mapTypeToFrontend(t: string): Property["type"] {
  const map: Record<string, Property["type"]> = {
    casa: "Casa",
    departamento: "Departamento",
    terreno: "Terreno",
    local: "Local",
  };
  return map[t] ?? "Casa";
}

function mapOperationToFrontend(op: string): Property["operation"] {
  return op === "renta" ? "Renta" : "Venta";
}

function mapStatusToFrontend(s: string): Property["status"] {
  const map: Record<string, Property["status"]> = {
    borrador: "Borrador",
    activa: "Disponible",
    apartada: "Apartada",
    vendida: "Vendida",
    rentada: "Rentada",
    retirada: "Borrador",
    negociacion: "En negociación",
  };
  return map[s] ?? "Borrador";
}

function apiPropertyToFrontend(p: ApiProperty): Property {
  const listing = p.listings[0];
  return {
    id: p.id,
    code: p.code,
    title: `${mapTypeToFrontend(p.type)} en ${p.neighborhood}, ${p.city}`,
    type: mapTypeToFrontend(p.type),
    operation: listing ? mapOperationToFrontend(listing.operation) : "Venta",
    priceMXN: listing ? Math.round(listing.priceCents / 100) : 0,
    city: p.city,
    neighborhood: p.neighborhood,
    address: p.address,
    areaM2: p.areaM2 ?? 0,
    bedrooms: p.bedrooms ?? 0,
    bathrooms: p.bathrooms ?? 0,
    parking: p.parking ?? 0,
    status: listing ? mapStatusToFrontend(listing.status) : "Borrador",
    advisorId: p.assignments[0]?.userId ?? "",
    tags: [],
    images: p.photos
      .sort((a, b) => a.position - b.position)
      .map((ph) => ph.url),
    description: p.description ?? "",
    amenities: [],
    viewsCount: 0,
    createdAt: p.createdAt.slice(0, 10),
    coordinates: p.coordinates ?? { lat: 32.5149, lng: -117.0382 },
    activities: [],
  };
}

type ApiVisita = {
  id: string;
  propertyId: string;
  leadId: string | null;
  advisorUserId: string | null;
  kind: string;
  status: string;
  scheduledAt: string;
  durationMinutes: number;
  notes: string | null;
};

function apiVisitaToFrontend(v: ApiVisita): Visit {
  const dt = new Date(v.scheduledAt);
  const datePart = dt.toISOString().slice(0, 10);
  const hh = String(dt.getHours()).padStart(2, "0");
  const mm = String(dt.getMinutes()).padStart(2, "0");
  return {
    id: v.id,
    propertyId: v.propertyId,
    leadId: v.leadId ?? "",
    advisorId: v.advisorUserId ?? "",
    date: datePart,
    time: `${hh}:${mm}`,
    durationMin: v.durationMinutes,
    status: mapVisitaStatus(v.status),
    notes: v.notes ?? "",
  };
}

function mapVisitaStatus(s: string): VisitStatus {
  const map: Record<string, VisitStatus> = {
    pendiente: "Pendiente",
    aprobada: "Aprobada",
    tentativa: "Tentativa",
    en_curso: "En curso",
    retrasada: "Retrasada",
    completada: "Completada",
    cancelada: "Cancelada",
    reprogramada: "Reprogramada",
    no_se_presento: "No se presentó",
    rechazada: "Rechazada",
  };
  return map[s] ?? "Pendiente";
}

type ApiContrato = {
  id: string;
  propertyId: string;
  tenantName: string;
  tenantPhone: string | null;
  tenantEmail: string | null;
  advisorUserId?: string | null;
  monthlyRentCents: number;
  depositCents: number;
  currency: string;
  paymentDay: number;
  startDate: string;
  endDate: string;
  status: string;
  notes: string | null;
};

type ApiCobro = {
  id: string;
  contractId: string;
  periodKey: string;
  kind: string;
  amountCents: number;
  currency: string;
  dueDate: string;
  status: string;
};

function apiContratoToFrontend(c: ApiContrato): RentalContract {
  const statusMap: Record<string, RentalContract["status"]> = {
    vigente: "Vigente",
    por_vencer: "Por vencer",
    vencido: "Vencido",
    renovado: "Renovado",
  };
  return {
    id: c.id,
    propertyId: c.propertyId,
    tenantName: c.tenantName,
    tenantPhone: c.tenantPhone ?? "",
    advisorId: c.advisorUserId ?? "",
    monthlyRentMXN: Math.round(c.monthlyRentCents / 100),
    paymentDay: c.paymentDay,
    startDate: c.startDate.slice(0, 10),
    endDate: c.endDate.slice(0, 10),
    status: statusMap[c.status] ?? "Vigente",
  };
}

function apiCobroToFrontend(ch: ApiCobro): RentPayment {
  const statusMap: Record<string, RentPayment["status"]> = {
    pendiente: "Pendiente",
    pagado: "Pagado",
    atrasado: "Atrasado",
  };
  return {
    id: ch.id,
    contractId: ch.contractId,
    period: ch.periodKey,
    amountMXN: Math.round(ch.amountCents / 100),
    dueDate: ch.dueDate.slice(0, 10),
    status: statusMap[ch.status] ?? "Pendiente",
    paidDate: undefined,
    method: undefined,
  };
}

type ApiExpediente = {
  id: string;
  scope: string;
  title: string;
  propertyId: string | null;
  contractId: string | null;
  contactId: string | null;
  advisorUserId: string | null;
  status: string;
  createdAt: string;
  documents: Array<{
    id: string;
    name: string;
    category: string;
    status: string;
    mimeType: string;
    sizeBytes: number;
    notes: string | null;
    createdAt: string;
  }>;
};

function apiExpedienteToFrontend(e: ApiExpediente): Dossier {
  const docStatusMap: Record<string, DossierDocument["status"]> = {
    pendiente: "Pendiente",
    en_revision: "En revisión",
    aprobado: "Aprobado",
    rechazado: "Rechazado",
  };
  const categoryMap: Record<string, DossierDocument["category"]> = {
    contrato: "Contrato",
    identificacion: "Identificación",
    comprobante: "Comprobante",
    escritura: "Adicional",
    adicional: "Adicional",
  };
  return {
    id: e.id,
    scope: e.scope === "cliente" ? "Cliente" : "Propiedad",
    title: e.title,
    relatedName: e.title,
    advisorId: e.advisorUserId ?? "",
    updatedAt: e.createdAt.slice(0, 10),
    documents: e.documents.map((d) => ({
      id: d.id,
      name: d.name,
      category: categoryMap[d.category] ?? "Adicional",
      status: docStatusMap[d.status] ?? "Pendiente",
      uploadedAt: d.createdAt.slice(0, 10),
      responsible: "Asesor",
      fileSize: `${Math.max(1, Math.round(d.sizeBytes / 1024))} KB`,
    })),
  };
}

// ─── Tipos del contexto ────────────────────────────────────────────────────

interface InmobiliariaContextValue {
  // Roles & Permisos
  activeRole: RoleId;
  setActiveRole: (role: RoleId) => void;
  advisors: Advisor[];
  activeAdvisor: Advisor;
  activeAdvisorId: string;
  setActiveAdvisorId: (id: string) => void;
  rolePermissions: RolePermissionsMatrix;
  onTogglePermission: (role: RoleId, mod: ModuleId, action: PermissionAction) => void;
  onAssignUserRole: (advisorId: string, newRole: RoleId) => void;
  visibleModules: ModuleId[];

  // Propiedades
  properties: Property[];
  propertiesLoading: boolean;
  selectedProperty: Property | null;
  setSelectedProperty: (prop: Property | null) => void;
  formModalOpen: boolean;
  setFormModalOpen: (open: boolean) => void;
  editingProperty: Property | null;
  setEditingProperty: (prop: Property | null) => void;
  onSaveProperty: (
    data: Omit<Property, "id" | "createdAt" | "viewsCount" | "activities">,
    existingId?: string
  ) => void;
  refreshProperties: () => void;

  // Pipeline & Leads
  leads: Lead[];
  onMoveLeadStage: (leadId: string, newStage: PipelineStage, lossReason?: string) => void;
  onAddLeadNote: (leadId: string, text: string) => void;
  onAssignAdvisor: (leadId: string, advisorId: string) => void;
  onCreateLead: (
    data: Omit<Lead, "id" | "notes" | "history" | "avatarInitials" | "avatarColor">
  ) => void;

  // Agenda & Visitas
  visits: Visit[];
  visitsLoading: boolean;
  onUpdateVisitStatus: (visitId: string, status: VisitStatus) => void;
  onCreateVisit: (visit: Omit<Visit, "id">) => void;

  // Rentas & Contratos
  contracts: RentalContract[];
  payments: RentPayment[];
  rentasLoading: boolean;
  onMarkPaymentPaid: (paymentId: string) => void;

  // Expedientes
  dossiers: Dossier[];
  dossiersLoading: boolean;
  onUpdateDocumentStatus: (
    dossierId: string,
    docId: string,
    status: DossierDocument["status"]
  ) => void;
  onAddDocument: (dossierId: string, doc: Omit<DossierDocument, "id">) => void;

  // Mensajería (mantiene datos locales / demo)
  conversations: Conversation[];
  onSendMessage: (convId: string, text: string) => void;
  onAddInternalNote: (convId: string, note: string) => void;
  onTransferConversation: (convId: string, newAdvisorId: string) => void;
  onToggleAI: (convId: string) => void;

  // Feedback y Toasts
  toasts: ToastItem[];
  pushToast: (title: string, description?: string, tone?: ToastItem["tone"]) => void;
  onResetDemo: () => void;
}

const InmobiliariaContext = createContext<InmobiliariaContextValue | null>(null);

export function InmobiliariaProvider({ children }: { children: React.ReactNode }) {
  // ─── Roles y Permisos (locales) ───────────────────────────────────────────
  const [activeRole, setActiveRole] = useState<RoleId>("administrador");
  const [advisors, setAdvisors] = useState<Advisor[]>(INITIAL_ADVISORS);
  const [activeAdvisorId, setActiveAdvisorId] = useState<string>("adv-carlos");
  const [rolePermissions, setRolePermissions] = useState<RolePermissionsMatrix>(
    INITIAL_ROLE_PERMISSIONS
  );

  // ─── Estado de datos remotos ──────────────────────────────────────────────
  const [properties, setProperties] = useState<Property[]>([]);
  const [propertiesLoading, setPropertiesLoading] = useState(true);

  const [visits, setVisits] = useState<Visit[]>([]);
  const [visitsLoading, setVisitsLoading] = useState(true);

  const [contracts, setContracts] = useState<RentalContract[]>([]);
  const [payments, setPayments] = useState<RentPayment[]>([]);
  const [rentasLoading, setRentasLoading] = useState(true);

  const [dossiers, setDossiers] = useState<Dossier[]>([]);
  const [dossiersLoading, setDossiersLoading] = useState(true);

  // Pipeline/Leads se mantiene local por ahora (API de pipeline es general del CRM)
  const [leads] = useState<Lead[]>([]);

  // Mensajería: mantiene datos demo locales
  const [conversations, setConversations] = useState<Conversation[]>(INITIAL_CONVERSATIONS);

  // Modales compartidos
  const [selectedProperty, setSelectedProperty] = useState<Property | null>(null);
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingProperty, setEditingProperty] = useState<Property | null>(null);

  // Toasts
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback(
    (title: string, description?: string, tone: ToastItem["tone"] = "success") => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev, { id, title, description, tone }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3600);
    },
    []
  );

  // ─── Carga de datos remotos ───────────────────────────────────────────────

  const loadProperties = useCallback(async () => {
    setPropertiesLoading(true);
    try {
      const res = await fetch("/api/propiedades?limit=200");
      if (res.ok) {
        const data = (await res.json()) as { properties: ApiProperty[] };
        setProperties(data.properties.map(apiPropertyToFrontend));
      }
    } catch {
      pushToast("Error al cargar propiedades", undefined, "error");
    } finally {
      setPropertiesLoading(false);
    }
  }, [pushToast]);

  const loadVisitas = useCallback(async () => {
    setVisitsLoading(true);
    try {
      const res = await fetch("/api/visitas");
      if (res.ok) {
        const data = (await res.json()) as { visitas: ApiVisita[] };
        setVisits(data.visitas.map(apiVisitaToFrontend));
      }
    } catch {
      pushToast("Error al cargar visitas", undefined, "error");
    } finally {
      setVisitsLoading(false);
    }
  }, [pushToast]);

  const loadRentas = useCallback(async () => {
    setRentasLoading(true);
    try {
      const res = await fetch("/api/rentas/contratos");
      if (res.ok) {
        const data = (await res.json()) as {
          contracts: ApiContrato[];
          charges: ApiCobro[];
        };
        setContracts(data.contracts.map(apiContratoToFrontend));
        setPayments(data.charges.map(apiCobroToFrontend));
      }
    } catch {
      pushToast("Error al cargar rentas", undefined, "error");
    } finally {
      setRentasLoading(false);
    }
  }, [pushToast]);

  const loadExpedientes = useCallback(async () => {
    setDossiersLoading(true);
    try {
      const res = await fetch("/api/expedientes");
      if (res.ok) {
        const data = (await res.json()) as { expedientes: ApiExpediente[] };
        setDossiers(data.expedientes.map(apiExpedienteToFrontend));
      }
    } catch {
      pushToast("Error al cargar expedientes", undefined, "error");
    } finally {
      setDossiersLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadProperties();
    void loadVisitas();
    void loadRentas();
    void loadExpedientes();
  }, [loadProperties, loadVisitas, loadRentas, loadExpedientes]);

  // ─── Computed ─────────────────────────────────────────────────────────────

  const visibleModules = useMemo(
    () => getVisibleModules(rolePermissions, activeRole),
    [rolePermissions, activeRole]
  );

  const activeAdvisor = useMemo(() => {
    if (activeRole === "administrador") {
      return advisors.find((a) => a.role === "administrador") ?? advisors[0]!;
    }
    return advisors.find((a) => a.id === activeAdvisorId) ?? advisors[1] ?? advisors[0]!;
  }, [activeRole, advisors, activeAdvisorId]);

  // ─── Propiedades ──────────────────────────────────────────────────────────

  const handleSaveProperty = (
    data: Omit<Property, "id" | "createdAt" | "viewsCount" | "activities">,
    existingId?: string
  ) => {
    // Optimistic: actualizar estado local mientras la API real se integra
    const today = new Date().toISOString().slice(0, 10);
    if (existingId) {
      setProperties((prev) =>
        prev.map((p) =>
          p.id === existingId ? { ...p, ...data, activities: p.activities } : p
        )
      );
      pushToast("Propiedad actualizada", data.title, "success");
    } else {
      const newProp: Property = {
        ...data,
        id: `prop-${Date.now()}`,
        createdAt: today,
        viewsCount: 1,
        activities: [
          {
            id: `act-${Date.now()}`,
            date: today,
            author: activeAdvisor.name,
            description: "Propiedad dada de alta en catálogo.",
          },
        ],
      };
      setProperties((prev) => [newProp, ...prev]);
      pushToast("Propiedad registrada", `${newProp.title} agregada al catálogo.`, "success");
    }
    setFormModalOpen(false);
    setEditingProperty(null);
    // Refrescar desde servidor después de un momento
    setTimeout(() => void loadProperties(), 1200);
  };

  // ─── Permisos RBAC ────────────────────────────────────────────────────────

  const handleTogglePermission = (
    role: RoleId,
    mod: ModuleId,
    action: PermissionAction
  ) => {
    setRolePermissions((prev) => {
      const current = prev[role][mod][action];
      return {
        ...prev,
        [role]: {
          ...prev[role],
          [mod]: { ...prev[role][mod], [action]: !current },
        },
      };
    });
    pushToast("Permiso actualizado", `${role} · ${mod} (${action})`, "info");
  };

  const handleAssignUserRole = (advisorId: string, newRole: RoleId) => {
    setAdvisors((prev) =>
      prev.map((a) => (a.id === advisorId ? { ...a, role: newRole } : a))
    );
    const target = advisors.find((a) => a.id === advisorId);
    pushToast("Rol actualizado", `${target?.name ?? "Usuario"} ahora es ${newRole}.`, "info");
  };

  // ─── Pipeline y Leads (local/demo) ────────────────────────────────────────

  const handleMoveLeadStage = (
    leadId: string,
    newStage: PipelineStage,
    lossReason?: string
  ) => {
    pushToast("Etapa de prospecto actualizada", `Movido a ${newStage}`);
    void lossReason; void leadId;
  };

  const handleAddLeadNote = (leadId: string, text: string) => {
    pushToast("Nota agregada al prospecto", undefined, "info");
    void leadId; void text;
  };

  const handleAssignAdvisor = (leadId: string, advisorId: string) => {
    const adv = advisors.find((a) => a.id === advisorId);
    pushToast("Prospecto reasignado", `Asignado a ${adv?.name ?? "Asesor"}`, "info");
    void leadId;
  };

  const handleCreateLead = (
    data: Omit<Lead, "id" | "notes" | "history" | "avatarInitials" | "avatarColor">
  ) => {
    pushToast("Nuevo prospecto registrado", data.name);
  };

  // ─── Visitas ──────────────────────────────────────────────────────────────

  const handleUpdateVisitStatus = async (visitId: string, status: VisitStatus) => {
    // Mapear status frontend → API
    const revMap: Record<VisitStatus, string> = {
      Pendiente: "pendiente",
      Aprobada: "aprobada",
      Tentativa: "tentativa",
      "En curso": "en_curso",
      Retrasada: "retrasada",
      Completada: "completada",
      Cancelada: "cancelada",
      Reprogramada: "reprogramada",
      "No se presentó": "no_se_presento",
      Rechazada: "rechazada",
    };
    // Optimistic
    setVisits((prev) => prev.map((v) => (v.id === visitId ? { ...v, status } : v)));
    try {
      const res = await fetch(`/api/visitas/${visitId}/estado`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: revMap[status] ?? "pendiente" }),
      });
      if (!res.ok) throw new Error("Error actualizando visita");
      pushToast("Cita actualizada", `Estatus: ${status}`);
    } catch {
      pushToast("Error al actualizar la visita", undefined, "error");
      void loadVisitas();
    }
  };

  const handleCreateVisit = async (visitData: Omit<Visit, "id">) => {
    // Construir scheduledAt desde date + time
    const scheduledAt = `${visitData.date}T${visitData.time}:00`;
    try {
      const res = await fetch("/api/visitas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyId: visitData.propertyId,
          leadId: visitData.leadId || null,
          advisorUserId: visitData.advisorId || null,
          kind: "visita",
          scheduledAt,
          durationMinutes: visitData.durationMin || 60,
          notes: visitData.notes || null,
        }),
      });
      if (!res.ok) throw new Error("Error creando visita");
      pushToast("Visita agendada", `${visitData.date} a las ${visitData.time}`);
      void loadVisitas();
    } catch {
      pushToast("Error al agendar la visita", undefined, "error");
    }
  };

  // ─── Pagos de Renta ───────────────────────────────────────────────────────

  const handleMarkPaymentPaid = async (paymentId: string) => {
    // Optimistic
    const today = new Date().toISOString().slice(0, 10);
    setPayments((prev) =>
      prev.map((pay) =>
        pay.id === paymentId
          ? { ...pay, status: "Pagado", paidDate: today, method: "Transferencia SPEI" }
          : pay
      )
    );
    try {
      const res = await fetch(`/api/rentas/cobros/${paymentId}/pagar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method: "transferencia", reference: null }),
      });
      if (!res.ok) throw new Error("Error registrando pago");
      pushToast("Pago registrado", "Marcado como pagado vía SPEI.");
    } catch {
      pushToast("Error al registrar el pago", undefined, "error");
      void loadRentas();
    }
  };

  // ─── Expedientes ──────────────────────────────────────────────────────────

  const handleUpdateDocumentStatus = async (
    dossierId: string,
    docId: string,
    status: DossierDocument["status"]
  ) => {
    const revMap: Record<DossierDocument["status"], string> = {
      Pendiente: "pendiente",
      "En revisión": "en_revision",
      Aprobado: "aprobado",
      Rechazado: "rechazado",
    };
    // Optimistic
    setDossiers((prev) =>
      prev.map((dos) =>
        dos.id === dossierId
          ? {
              ...dos,
              documents: dos.documents.map((d) => (d.id === docId ? { ...d, status } : d)),
            }
          : dos
      )
    );
    try {
      const res = await fetch(`/api/expedientes/documentos/${docId}/estado`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: revMap[status] }),
      });
      if (!res.ok) throw new Error("Error actualizando documento");
      pushToast("Estatus de documento actualizado", status, "info");
    } catch {
      pushToast("Error al actualizar el documento", undefined, "error");
      void loadExpedientes();
    }
  };

  const handleAddDocument = async (
    dossierId: string,
    doc: Omit<DossierDocument, "id">
  ) => {
    // Para subir documentos reales se requiere FormData — acá guardamos optimistic
    const newDoc: DossierDocument = { ...doc, id: `doc-${Date.now()}` };
    setDossiers((prev) =>
      prev.map((dos) =>
        dos.id === dossierId
          ? { ...dos, documents: [...dos.documents, newDoc] }
          : dos
      )
    );
    pushToast("Documento subido al expediente", newDoc.name);
    void loadExpedientes();
  };

  // ─── Mensajería (demo local) ───────────────────────────────────────────────

  const handleSendMessage = (convId: string, text: string) => {
    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    setConversations((prev) =>
      prev.map((c) => {
        if (c.id !== convId) return c;
        return {
          ...c,
          lastMessageTime: timeStr,
          messages: [
            ...c.messages,
            {
              id: `msg-${Date.now()}`,
              sender: "advisor",
              text,
              timestamp: timeStr,
              status: "enviado",
            },
          ],
        };
      })
    );
    pushToast("Mensaje enviado");
  };

  const handleAddInternalNote = (convId: string, note: string) => {
    const now = new Date().toISOString().slice(0, 10);
    setConversations((prev) =>
      prev.map((c) =>
        c.id === convId
          ? {
              ...c,
              internalNotes: [
                ...c.internalNotes,
                `[${now} · ${activeAdvisor.name}]: ${note}`,
              ],
            }
          : c
      )
    );
    pushToast("Nota interna guardada", undefined, "info");
  };

  const handleTransferConversation = (convId: string, newAdvisorId: string) => {
    const adv = advisors.find((a) => a.id === newAdvisorId);
    setConversations((prev) =>
      prev.map((c) => (c.id === convId ? { ...c, advisorId: newAdvisorId } : c))
    );
    pushToast("Conversación transferida", `Asignada a ${adv?.name ?? "Asesor"}`, "info");
  };

  const handleToggleAI = (convId: string) => {
    setConversations((prev) =>
      prev.map((c) => (c.id === convId ? { ...c, aiActive: !c.aiActive } : c))
    );
    const conv = conversations.find((c) => c.id === convId);
    pushToast(
      conv?.aiActive ? "Agente IA pausado" : "Agente IA activado",
      "El asistente responderá automáticamente a consultas de esta propiedad.",
      "info"
    );
  };

  // ─── Reset demo ───────────────────────────────────────────────────────────

  const onResetDemo = () => {
    setAdvisors(INITIAL_ADVISORS);
    setRolePermissions(INITIAL_ROLE_PERMISSIONS);
    setConversations(INITIAL_CONVERSATIONS);
    void loadProperties();
    void loadVisitas();
    void loadRentas();
    void loadExpedientes();
    pushToast("Datos recargados desde el servidor", undefined, "info");
  };

  // ─── Context value ────────────────────────────────────────────────────────

  const value: InmobiliariaContextValue = {
    activeRole,
    setActiveRole: (role) => {
      setActiveRole(role);
      pushToast(
        `Rol cambiado a ${role === "administrador" ? "Administrador" : "Asesor Inmobiliario"}`,
        role === "administrador"
          ? "Acceso total a inventario, cartera y configuración."
          : "Vista y registros acotados a cartera asignada.",
        "info"
      );
    },
    advisors,
    activeAdvisor,
    activeAdvisorId,
    setActiveAdvisorId,
    rolePermissions,
    onTogglePermission: handleTogglePermission,
    onAssignUserRole: handleAssignUserRole,
    visibleModules,

    properties,
    propertiesLoading,
    selectedProperty,
    setSelectedProperty,
    formModalOpen,
    setFormModalOpen,
    editingProperty,
    setEditingProperty,
    onSaveProperty: handleSaveProperty,
    refreshProperties: loadProperties,

    leads,
    onMoveLeadStage: handleMoveLeadStage,
    onAddLeadNote: handleAddLeadNote,
    onAssignAdvisor: handleAssignAdvisor,
    onCreateLead: handleCreateLead,

    visits,
    visitsLoading,
    onUpdateVisitStatus: handleUpdateVisitStatus,
    onCreateVisit: handleCreateVisit,

    contracts,
    payments,
    rentasLoading,
    onMarkPaymentPaid: handleMarkPaymentPaid,

    dossiers,
    dossiersLoading,
    onUpdateDocumentStatus: handleUpdateDocumentStatus,
    onAddDocument: handleAddDocument,

    conversations,
    onSendMessage: handleSendMessage,
    onAddInternalNote: handleAddInternalNote,
    onTransferConversation: handleTransferConversation,
    onToggleAI: handleToggleAI,

    toasts,
    pushToast,
    onResetDemo,
  };

  return (
    <InmobiliariaContext.Provider value={value}>
      {children}
      <ToastNotifications
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </InmobiliariaContext.Provider>
  );
}

export function useInmobiliaria() {
  const ctx = useContext(InmobiliariaContext);
  if (!ctx) {
    throw new Error("useInmobiliaria debe usarse dentro de un InmobiliariaProvider");
  }
  return ctx;
}
