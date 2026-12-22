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
  LeadCreateInput,
  ModuleId,
  PermissionAction,
  Property,
  PropertyListingInput,
  PropertySaveData,
  RentalContract,
  RentalContractDetail,
  RentalPaymentMethod,
  RentPayment,
  RoleId,
  RolePermissionsMatrix,
  ToastItem,
  Visit,
  VisitStatus,
} from "@/types/crm";
import { INITIAL_CONVERSATIONS } from "@/lib/crm/mockData";
import { getVisibleModules } from "@/lib/crm/crmLogic";
import { MODULE_IDS, cloneDefaultRolePermissions, toggleRolePermission } from "@/lib/crm/permissions";
import {
  assignMemberRole,
  loadRolePermissions,
  resetRolePermissions,
  saveRolePermissions,
  setMemberSuspension,
  type RolePermissionsSnapshot,
} from "@/lib/crm/permissions-api";
import {
  apiPropertyToFrontend,
  type ApiProperty,
} from "@/lib/crm/property-mapping";
import {
  apiRequest,
  assignAdvisor,
  assignOwner,
  createListing,
  createParty,
  deletePropertyPhotoOnServer,
  endAdvisorAssignment,
  removeOwner,
  savePropertyOnServer,
  transitionListing,
  updateListing,
  uploadPropertyPhoto,
} from "@/lib/crm/property-api";
import {
  addPipelineNote,
  assignPipelineLead,
  createPipelineLead,
  loadPipelineBoard,
  loadPipelineLeadDetail,
  movePipelineLead,
  type PipelineStageDto,
} from "@/lib/crm/pipeline-api";
import {
  adjustRentalRent,
  applyRentalCredit,
  createRental,
  issueRentalCharge,
  loadRentalContractDetail,
  loadRentalData,
  payRentalCharge,
  refundRentalDeposit,
  renewRental,
  terminateRental,
  updateRental,
  type CreateRentalInput,
  type UpdateRentalInput,
} from "@/lib/crm/rental-api";
import { useSession } from "@/lib/auth/client";
import {
  createDossier,
  loadDossiers,
  reviewDossierDocument,
  uploadDossierDocument,
  type CreateDossierInput,
} from "@/lib/crm/dossier-api";
import { ToastNotifications } from "@/components/inmobiliaria/ui/Primitives";

type ParteOption = {
  id: string;
  name: string;
  kind: "fisica" | "moral";
};

// ─── Helpers de mapeo API → tipo CRM ────────────────────────────────────────

type ApiVisita = {
  id: string;
  propertyId: string;
  listingId?: string | null;
  leadId: string | null;
  contactId?: string | null;
  advisorUserId: string | null;
  bookingId?: string | null;
  kind: string;
  status: string;
  scheduledAt: string;
  durationMinutes: number;
  notes: string | null;
  timezone: string;
  createdAt?: string;
};

function apiVisitaToFrontend(v: ApiVisita): Visit {
  const dt = new Date(v.scheduledAt);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: v.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(dt);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? "";
  return {
    id: v.id,
    propertyId: v.propertyId,
    listingId: v.listingId ?? null,
    leadId: v.leadId ?? "",
    contactId: v.contactId ?? null,
    advisorId: v.advisorUserId ?? "",
    bookingId: v.bookingId ?? null,
    kind: v.kind,
    date: `${part("year")}-${part("month")}-${part("day")}`,
    time: `${part("hour")}:${part("minute")}`,
    scheduledAtUtc: v.scheduledAt,
    timezone: v.timezone,
    createdAt: v.createdAt,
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

// ─── Tipos del contexto ────────────────────────────────────────────────────

interface InmobiliariaContextValue {
  // Roles & Permisos
  activeRole: RoleId;
  setActiveRole: (role: RoleId) => void;
  advisors: Advisor[];
  activeAdvisor: Advisor;
  activeAdvisorId: string;
  setActiveAdvisorId: (id: string) => void;
  sessionReady: boolean;
  rolePermissions: RolePermissionsMatrix;
  permissionsPersisted: boolean;
  permissionsLoading: boolean;
  permissionsError: string | null;
  permissionsSaving: boolean;
  roleSavingUserId: string | null;
  canEditPermissions: boolean;
  canAssignRoles: boolean;
  onTogglePermission: (role: RoleId, mod: ModuleId, action: PermissionAction) => Promise<void>;
  onAssignUserRole: (advisorId: string, newRole: RoleId) => Promise<void>;
  onToggleMemberSuspension: (advisorId: string, suspended: boolean, reason: string) => Promise<void>;
  onResetPermissions: () => Promise<void>;
  visibleModules: ModuleId[];

  // Propiedades
  properties: Property[];
  propertiesLoading: boolean;
  propertiesError: string | null;
  selectedProperty: Property | null;
  setSelectedProperty: (prop: Property | null) => void;
  formModalOpen: boolean;
  setFormModalOpen: (open: boolean) => void;
  editingProperty: Property | null;
  setEditingProperty: (prop: Property | null) => void;
  onSaveProperty: (data: PropertySaveData, existingId?: string) => Promise<void>;
  onDeletePhoto: (propertyId: string, photoId: string) => Promise<void>;
  parties: ParteOption[];
  partiesLoading: boolean;
  onAssignOwner: (
    propertyId: string,
    owner: { parteId: string; ownershipPercent: number | null; validFrom: string | null; validTo: string | null },
  ) => Promise<void>;
  onRemoveOwner: (propertyId: string, parteId: string) => Promise<void>;
  onCreateParty: (name: string, kind: "fisica" | "moral") => Promise<void>;
  refreshProperties: () => Promise<void>;

  // Pipeline & Leads
  leads: Lead[];
  pipelineStages: PipelineStageDto[];
  leadsLoading: boolean;
  leadsError: string | null;
  refreshLeads: () => Promise<void>;
  loadLeadDetail: (leadId: string) => Promise<Lead>;
  onMoveLeadStage: (leadId: string, toStageKey: string, lossReason?: string) => Promise<void>;
  onAddLeadNote: (leadId: string, text: string) => Promise<void>;
  onAssignAdvisor: (leadId: string, advisorId: string) => Promise<void>;
  onCreateLead: (data: LeadCreateInput) => Promise<void>;

  // Agenda & Visitas
  visits: Visit[];
  visitsLoading: boolean;
  onUpdateVisitStatus: (visitId: string, status: VisitStatus, scheduledAtUtc?: string) => Promise<boolean>;
  onCreateVisit: (visit: Omit<Visit, "id">) => Promise<boolean>;

  // Rentas & Contratos
  contracts: RentalContract[];
  charges: RentPayment[];
  rentasLoading: boolean;
  rentasError: string | null;
  refreshRentas: () => Promise<void>;
  loadRentalDetail: (contractId: string) => Promise<RentalContractDetail>;
  onCreateRental: (input: CreateRentalInput) => Promise<void>;
  onUpdateRental: (contractId: string, input: UpdateRentalInput) => Promise<void>;
  onIssueRentalCharge: (contractId: string, periodKey: string) => Promise<void>;
  onAdjustRentalRent: (contractId: string, newMonthlyCents: number, effectiveDate: string) => Promise<void>;
  onPayRentalCharge: (
    chargeId: string,
    input: { amountCents: number; method: RentalPaymentMethod; reference: string | null },
  ) => Promise<void>;
  onApplyRentalCredit: (sourceChargeId: string, targetChargeId: string, amountCents: number) => Promise<void>;
  onRefundRentalDeposit: (
    chargeId: string,
    input: { amountCents: number; method: RentalPaymentMethod; reference: string | null; reason: string },
  ) => Promise<void>;
  onRenewRental: (
    contractId: string,
    input: {
      endDate: string;
      monthlyRentCents: number;
      depositCents: number;
      paymentDay: number;
      advisorUserId: string;
      notes: string | null;
    },
  ) => Promise<void>;
  onTerminateRental: (contractId: string, terminatedOn: string, reason: string) => Promise<void>;

  // Expedientes
  dossiers: Dossier[];
  dossiersLoading: boolean;
  dossiersError: string | null;
  refreshDossiers: () => Promise<void>;
  onCreateDossier: (input: CreateDossierInput) => Promise<void>;
  onUpdateDocumentStatus: (
    dossierId: string,
    docId: string,
    status: DossierDocument["status"],
    notes?: string | null,
  ) => Promise<void>;
  onAddDocument: (
    dossierId: string,
    file: File,
    category: "contrato" | "identificacion" | "comprobante" | "escritura" | "adicional",
  ) => Promise<void>;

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
  const { data: authSession, isPending: sessionPending } = useSession();
  const sessionUserId = authSession?.user.id ?? "";
  const [members, setMembers] = useState<Array<{
    userId: string;
    name: string;
    email: string;
    role: string;
    suspendedAt: string | null;
  }>>([]);
  const [membersLoading, setMembersLoading] = useState(true);
  const [rolePermissions, setRolePermissions] = useState<RolePermissionsMatrix>(
    cloneDefaultRolePermissions,
  );
  const [permissionsPersisted, setPermissionsPersisted] = useState(false);
  const [permissionsLoading, setPermissionsLoading] = useState(true);
  const [permissionsError, setPermissionsError] = useState<string | null>(null);
  const [permissionsSaving, setPermissionsSaving] = useState(false);
  const [roleSavingUserId, setRoleSavingUserId] = useState<string | null>(null);

  const advisors = useMemo<Advisor[]>(() => members.map((member) => ({
    id: member.userId,
    name: member.name,
    email: member.email,
    phone: "",
    role: ["owner", "admin", "administrador"].includes(member.role) ? "administrador" : "asesor",
    membershipRole: member.role,
    isOwner: member.role === "owner",
    suspendedAt: member.suspendedAt,
    specialty: "",
    zone: "",
    avatarInitials: member.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase(),
    avatarColor: "var(--accent)",
    active: member.suspendedAt === null,
    closedDealsQuarter: 0,
    monthlyVolumeMXN: 0,
  })), [members]);

  const currentMembership = members.find((member) => member.userId === sessionUserId);
  const isOwner = currentMembership?.role === "owner";
  const activeRole: RoleId = currentMembership
    ? ["owner", "admin", "administrador"].includes(currentMembership.role) ? "administrador" : "asesor"
    : "administrador";
  const activeAdvisorId = sessionUserId;
  const sessionReady = !sessionPending && Boolean(sessionUserId) && !membersLoading && Boolean(currentMembership);
  const canEditPermissions = isOwner || Boolean(rolePermissions[activeRole]?.roles?.edit);
  const canAssignRoles = isOwner || Boolean(rolePermissions[activeRole]?.roles?.assign);
  const setActiveRole = (_role: RoleId) => undefined;
  const setActiveAdvisorId = (_id: string) => undefined;

  // ─── Estado de datos remotos ──────────────────────────────────────────────
  const [properties, setProperties] = useState<Property[]>([]);
  const [propertiesLoading, setPropertiesLoading] = useState(true);
  const [propertiesError, setPropertiesError] = useState<string | null>(null);
  const [parties, setParties] = useState<ParteOption[]>([]);
  const [partiesLoading, setPartiesLoading] = useState(false);

  const [visits, setVisits] = useState<Visit[]>([]);
  const [visitsLoading, setVisitsLoading] = useState(true);

  const [contracts, setContracts] = useState<RentalContract[]>([]);
  const [charges, setCharges] = useState<RentPayment[]>([]);
  const [rentasLoading, setRentasLoading] = useState(true);
  const [rentasError, setRentasError] = useState<string | null>(null);

  const [dossiers, setDossiers] = useState<Dossier[]>([]);
  const [dossiersLoading, setDossiersLoading] = useState(true);
  const [dossiersError, setDossiersError] = useState<string | null>(null);

  const [leads, setLeads] = useState<Lead[]>([]);
  const [pipelineStages, setPipelineStages] = useState<PipelineStageDto[]>([]);
  const [leadsLoading, setLeadsLoading] = useState(true);
  const [leadsError, setLeadsError] = useState<string | null>(null);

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

  const loadMembers = useCallback(async () => {
    if (!sessionUserId) {
      setMembers([]);
      setMembersLoading(false);
      return;
    }
    setMembersLoading(true);
    try {
      const data = await apiRequest<{
        members: Array<{ userId: string; name: string; email: string; role: string; suspendedAt: string | null }>;
      }>("/api/members");
      setMembers(data.members);
    } catch (error) {
      setMembers([]);
      pushToast(
        "No se pudo cargar el equipo",
        error instanceof Error ? error.message : undefined,
        "error",
      );
    } finally {
      setMembersLoading(false);
    }
  }, [pushToast, sessionUserId]);

  const applyPermissionsSnapshot = useCallback((snapshot: RolePermissionsSnapshot) => {
    setRolePermissions(snapshot.matrix);
    setPermissionsPersisted(snapshot.persisted);
    setPermissionsError(null);
  }, []);

  const loadPermissions = useCallback(async () => {
    if (!sessionUserId) {
      setPermissionsLoading(false);
      return;
    }
    setPermissionsLoading(true);
    try {
      applyPermissionsSnapshot(await loadRolePermissions());
    } catch (error) {
      setPermissionsError(
        error instanceof Error ? error.message : "No se pudo cargar la matriz de permisos",
      );
    } finally {
      setPermissionsLoading(false);
    }
  }, [applyPermissionsSnapshot, sessionUserId]);

  const loadParties = useCallback(async () => {
    setPartiesLoading(true);
    try {
      const data = await apiRequest<{ parties: ParteOption[] }>("/api/partes");
      setParties(data.parties);
    } catch (error) {
      pushToast(
        "No se pudieron cargar los titulares",
        error instanceof Error ? error.message : undefined,
        "error",
      );
    } finally {
      setPartiesLoading(false);
    }
  }, [pushToast]);

  const loadProperties = useCallback(async () => {
    setPropertiesLoading(true);
    setPropertiesError(null);
    try {
      const data = await apiRequest<{ properties: ApiProperty[] }>("/api/propiedades?limit=200");
      const mapped = data.properties.map(apiPropertyToFrontend);
      setProperties(mapped);
      setSelectedProperty((current) => current ? mapped.find((item) => item.id === current.id) ?? null : null);
      setEditingProperty((current) => current ? mapped.find((item) => item.id === current.id) ?? null : null);
    } catch (error) {
      const message = error instanceof Error ? error.message : "No se pudo cargar el inventario";
      setPropertiesError(message);
      pushToast("Error al cargar propiedades", message, "error");
    } finally {
      setPropertiesLoading(false);
    }
  }, [pushToast]);

  const refreshLeads = useCallback(async () => {
    setLeadsLoading(true);
    setLeadsError(null);
    try {
      const board = await loadPipelineBoard();
      setLeads(board.leads);
      setPipelineStages(board.stages);
    } catch (error) {
      const message = error instanceof Error ? error.message : "No se pudo cargar el pipeline";
      setLeadsError(message);
      pushToast("Error al cargar el pipeline", message, "error");
    } finally {
      setLeadsLoading(false);
    }
  }, [pushToast]);

  const loadVisitas = useCallback(async () => {
    setVisitsLoading(true);
    try {
      const res = await fetch("/api/visitas");
      const data = (await res.json().catch(() => null)) as { visitas?: ApiVisita[]; error?: { message?: string } } | null;
      if (!res.ok || !data?.visitas) {
        pushToast("Error al cargar visitas", data?.error?.message ?? "No se pudo leer la agenda.", "error");
        return;
      }
      setVisits(data.visitas.map(apiVisitaToFrontend));
    } catch {
      pushToast("Error al cargar visitas", "Revisa tu conexión e inténtalo de nuevo.", "error");
    } finally {
      setVisitsLoading(false);
    }
  }, [pushToast]);

  const loadRentas = useCallback(async () => {
    setRentasLoading(true);
    setRentasError(null);
    try {
      const data = await loadRentalData();
      setContracts(data.contracts);
      setCharges(data.charges);
    } catch (error) {
      const message = error instanceof Error ? error.message : "No se pudo cargar la cobranza";
      setRentasError(message);
      pushToast("Error al cargar rentas", message, "error");
    } finally {
      setRentasLoading(false);
    }
  }, [pushToast]);

  const loadExpedientes = useCallback(async () => {
    setDossiersLoading(true);
    setDossiersError(null);
    try {
      setDossiers(await loadDossiers());
    } catch (error) {
      const message = error instanceof Error ? error.message : "No se pudo cargar los expedientes";
      setDossiersError(message);
      pushToast("Error al cargar expedientes", message, "error");
    } finally {
      setDossiersLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    if (!sessionUserId) return;
    void loadMembers();
    void loadPermissions();
  }, [loadMembers, loadPermissions, sessionUserId]);

  useEffect(() => {
    if (!sessionReady || permissionsLoading) return;
    if (isOwner || rolePermissions[activeRole]?.propiedades?.view) {
      void loadProperties();
      void loadParties();
    }
    if (isOwner || rolePermissions[activeRole]?.prospectos?.view) void refreshLeads();
    if (isOwner || rolePermissions[activeRole]?.agenda?.view) void loadVisitas();
    if (isOwner || rolePermissions[activeRole]?.rentas?.view) void loadRentas();
    if (isOwner || rolePermissions[activeRole]?.expedientes?.view) void loadExpedientes();
  }, [loadProperties, refreshLeads, loadVisitas, loadRentas, loadExpedientes, loadParties, sessionReady, permissionsLoading, rolePermissions, activeRole, isOwner]);

  // ─── Computed ─────────────────────────────────────────────────────────────

  const visibleModules = useMemo(
    () => isOwner ? [...MODULE_IDS] : getVisibleModules(rolePermissions, activeRole),
    [rolePermissions, activeRole, isOwner]
  );

  const activeAdvisor = useMemo<Advisor>(() => {
    const ownMembership = advisors.find((advisor) => advisor.id === activeAdvisorId);
    if (ownMembership) return ownMembership;
    const name = authSession?.user.name ?? (sessionPending ? "Cargando usuario" : "Usuario");
    return {
      id: activeAdvisorId,
      name,
      email: authSession?.user.email ?? "",
      phone: "",
      role: activeRole,
      specialty: "",
      zone: "",
      avatarInitials: name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase(),
      avatarColor: "var(--accent)",
      active: true,
      closedDealsQuarter: 0,
      monthlyVolumeMXN: 0,
    };
  }, [activeAdvisorId, activeRole, advisors, authSession, sessionPending]);

  // ─── Propiedades ──────────────────────────────────────────────────────────

  const handleSaveProperty = async (data: PropertySaveData, existingId?: string) => {
    const existing = existingId ? properties.find((property) => property.id === existingId) : undefined;
    let propertyId = existingId ?? "";
    let persisted = false;

    try {
      propertyId = await savePropertyOnServer(data, existingId);
      persisted = true;
      const inputs = [...data.listings];

      // POST /api/propiedades ya crea la primera publicación como borrador.
      // La recuperamos para actualizarla/transicionarla, no para duplicarla.
      if (!existingId && inputs[0]) {
        const remote = await apiRequest<{ property: ApiProperty }>(`/api/propiedades/${encodeURIComponent(propertyId)}`);
        const createdListing = remote.property.listings.find((listing) =>
          (listing.operation === "renta" ? "Renta" : "Venta") === inputs[0]!.operation
        );
        if (!createdListing) throw new Error("No se pudo recuperar la publicación creada");
        inputs[0] = {
          ...inputs[0],
          id: createdListing.id,
          originalStatus: "borrador",
          originalPriceCents: inputs[0].priceCents,
          originalCurrency: inputs[0].currency,
        };
      }

      for (const input of inputs) {
        const original = existing?.listings.find((listing) => listing.id === input.id);
        let listing: PropertyListingInput = {
          ...input,
          originalStatus: original?.status ?? input.originalStatus,
          originalPriceCents: original?.priceCents ?? input.originalPriceCents,
          originalCurrency: original?.currency ?? input.originalCurrency,
        };

        if (!listing.id) {
          const created = await createListing(propertyId, listing);
          listing = {
            ...listing,
            id: created.listingId,
            originalStatus: "borrador",
            originalPriceCents: listing.priceCents,
            originalCurrency: listing.currency,
          };
        } else if (original && (original.priceCents !== listing.priceCents || original.currency !== listing.currency)) {
          await updateListing(listing);
        }

        if (listing.id && (listing.originalStatus ?? listing.status) !== listing.status) {
          await transitionListing(listing, listing.status, listing.transitionReason ?? null);
        }
      }

      const desiredAdvisors = new Set(data.advisorIds);
      const previousAdvisors = new Map(existing?.assignments.map((assignment) => [assignment.userId, assignment.name]) ?? []);
      for (const userId of desiredAdvisors) {
        if (!previousAdvisors.has(userId)) await assignAdvisor(propertyId, userId);
      }
      for (const userId of previousAdvisors.keys()) {
        if (!desiredAdvisors.has(userId)) await endAdvisorAssignment(propertyId, userId);
      }

      for (const file of data.photos) {
        await uploadPropertyPhoto(propertyId, file, data.code);
      }

      await loadProperties();
      setFormModalOpen(false);
      setEditingProperty(null);
      pushToast(
        existingId ? "Propiedad actualizada" : "Propiedad registrada",
        "Los cambios se guardaron en PostgreSQL.",
      );
    } catch (error) {
      await loadProperties();
      if (persisted) {
        setFormModalOpen(false);
        setEditingProperty(null);
      }
      pushToast(
        persisted ? "Cambios guardados parcialmente" : "No se pudo guardar la propiedad",
        error instanceof Error ? error.message : "Intenta nuevamente.",
        "error",
      );
    }
  };

  const handleDeletePhoto = async (propertyId: string, photoId: string) => {
    try {
      await deletePropertyPhotoOnServer(photoId);
      await loadProperties();
      pushToast("Fotografía eliminada");
    } catch (error) {
      pushToast("No se pudo eliminar la fotografía", error instanceof Error ? error.message : undefined, "error");
    }
  };

  const handleCreateParty = async (name: string, kind: "fisica" | "moral") => {
    try {
      await createParty(name, kind);
      await loadParties();
      pushToast("Titular registrado", name);
    } catch (error) {
      pushToast("No se pudo registrar el titular", error instanceof Error ? error.message : undefined, "error");
      throw error;
    }
  };

  const handleAssignOwner = async (
    propertyId: string,
    owner: { parteId: string; ownershipPercent: number | null; validFrom: string | null; validTo: string | null },
  ) => {
    try {
      await assignOwner(propertyId, owner);
      await loadProperties();
      pushToast("Titular asignado a la propiedad");
    } catch (error) {
      pushToast("No se pudo asignar el titular", error instanceof Error ? error.message : undefined, "error");
      throw error;
    }
  };

  const handleRemoveOwner = async (propertyId: string, parteId: string) => {
    try {
      await removeOwner(propertyId, parteId);
      await loadProperties();
      pushToast("Titular retirado de la propiedad");
    } catch (error) {
      pushToast("No se pudo retirar el titular", error instanceof Error ? error.message : undefined, "error");
      throw error;
    }
  };

  // ─── Permisos RBAC ────────────────────────────────────────────────────────
  // La UI envía la matriz completa; el servidor vuelve a autorizar y persistir.
  // Nunca se marca un cambio como guardado antes de recibir la respuesta.

  const handleTogglePermission = async (
    role: RoleId,
    mod: ModuleId,
    action: PermissionAction
  ) => {
    if (!canEditPermissions || !permissionsPersisted || permissionsSaving) return;
    const next = toggleRolePermission(rolePermissions, role, mod, action);
    setPermissionsSaving(true);
    try {
      applyPermissionsSnapshot(await saveRolePermissions(next));
      pushToast("Permisos guardados", "La matriz quedó persistida para esta organización.");
    } catch (error) {
      pushToast(
        "No se pudieron guardar los permisos",
        error instanceof Error ? error.message : undefined,
        "error",
      );
      throw error;
    } finally {
      setPermissionsSaving(false);
    }
  };

  const handleAssignUserRole = async (advisorId: string, newRole: RoleId) => {
    if (!canAssignRoles || roleSavingUserId) return;
    setRoleSavingUserId(advisorId);
    try {
      const result = await assignMemberRole(advisorId, newRole);
      await loadMembers();
      pushToast(
        result.changed ? "Rol actualizado" : "El rol ya estaba asignado",
        "El cambio quedó registrado en la bitácora de acceso.",
      );
    } catch (error) {
      pushToast(
        "No se pudo cambiar el rol",
        error instanceof Error ? error.message : undefined,
        "error",
      );
      throw error;
    } finally {
      setRoleSavingUserId(null);
    }
  };

  const handleToggleMemberSuspension = async (
    advisorId: string,
    suspended: boolean,
    reason: string,
  ) => {
    if (!canAssignRoles || roleSavingUserId) return;
    setRoleSavingUserId(advisorId);
    try {
      const result = await setMemberSuspension(advisorId, suspended, reason);
      await loadMembers();
      pushToast(
        result.suspended ? "Membresía suspendida" : "Membresía reactivada",
        result.suspended
          ? "Las sesiones de esta organización fueron revocadas."
          : "El integrante puede volver a iniciar sesión.",
      );
    } catch (error) {
      pushToast(
        "No se pudo cambiar el estado del integrante",
        error instanceof Error ? error.message : undefined,
        "error",
      );
      throw error;
    } finally {
      setRoleSavingUserId(null);
    }
  };

  const handleResetPermissions = async () => {
    if (!canEditPermissions || !permissionsPersisted || permissionsSaving) return;
    setPermissionsSaving(true);
    try {
      applyPermissionsSnapshot(await resetRolePermissions());
      pushToast("Permisos restaurados", "Se aplicaron los valores por defecto.");
    } catch (error) {
      pushToast(
        "No se pudieron restaurar los permisos",
        error instanceof Error ? error.message : undefined,
        "error",
      );
      throw error;
    } finally {
      setPermissionsSaving(false);
    }
  };

  // ─── Pipeline y Leads ─────────────────────────────────────────────────────

  const loadLeadDetail = useCallback(async (leadId: string) => {
    return loadPipelineLeadDetail(leadId, advisors);
  }, [advisors]);

  const handleMoveLeadStage = async (
    leadId: string,
    toStageKey: string,
    lossReason?: string
  ) => {
    try {
      await movePipelineLead(leadId, toStageKey, lossReason);
      await refreshLeads();
      pushToast("Etapa actualizada", "El movimiento y su historial se guardaron en PostgreSQL.");
    } catch (error) {
      pushToast("No se pudo mover el prospecto", error instanceof Error ? error.message : undefined, "error");
      throw error;
    }
  };

  const handleAddLeadNote = async (leadId: string, text: string) => {
    const lead = leads.find((item) => item.id === leadId);
    if (!lead?.contactId) throw new Error("El prospecto no tiene contacto asociado");
    try {
      await addPipelineNote(lead.contactId, text);
      pushToast("Nota registrada", "La nota quedó guardada en PostgreSQL.");
    } catch (error) {
      pushToast("No se pudo guardar la nota", error instanceof Error ? error.message : undefined, "error");
      throw error;
    }
  };

  const handleAssignAdvisor = async (leadId: string, advisorId: string) => {
    try {
      await assignPipelineLead(leadId, advisorId);
      await refreshLeads();
      const advisor = advisors.find((item) => item.id === advisorId);
      pushToast("Prospecto reasignado", advisor?.name ?? "La asignación se guardó correctamente.");
    } catch (error) {
      pushToast("No se pudo reasignar el prospecto", error instanceof Error ? error.message : undefined, "error");
      throw error;
    }
  };

  const handleCreateLead = async (data: LeadCreateInput) => {
    try {
      await createPipelineLead(data);
      await refreshLeads();
      pushToast("Prospecto registrado", `${data.name} ya está disponible en el pipeline.`);
    } catch (error) {
      pushToast("No se pudo registrar el prospecto", error instanceof Error ? error.message : undefined, "error");
      throw error;
    }
  };

  // ─── Visitas ──────────────────────────────────────────────────────────────

  const handleUpdateVisitStatus = async (visitId: string, status: VisitStatus, scheduledAtUtc?: string): Promise<boolean> => {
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
    try {
      const res = await fetch(`/api/visitas/${encodeURIComponent(visitId)}/estado`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: revMap[status], ...(scheduledAtUtc ? { scheduledAt: scheduledAtUtc } : {}) }),
      });
      const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      if (!res.ok) throw new Error(data?.error?.message ?? "No se pudo actualizar la visita.");
      await loadVisitas();
      pushToast("Cita actualizada", `Estatus: ${status}`);
      return true;
    } catch (error) {
      pushToast("Error al actualizar la visita", error instanceof Error ? error.message : undefined, "error");
      await loadVisitas();
      return false;
    }
  };

  const handleCreateVisit = async (visitData: Omit<Visit, "id">): Promise<boolean> => {
    if (!visitData.scheduledAtUtc || Number.isNaN(Date.parse(visitData.scheduledAtUtc))) {
      pushToast("Error al agendar la visita", "Selecciona un horario disponible.", "error");
      return false;
    }
    try {
      const res = await fetch("/api/visitas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyId: visitData.propertyId,
          listingId: visitData.listingId ?? null,
          leadId: visitData.leadId || null,
          advisorUserId: visitData.advisorId || null,
          kind: visitData.kind ?? "visita",
          scheduledAt: visitData.scheduledAtUtc,
          durationMinutes: visitData.durationMin || 60,
          notes: visitData.notes || null,
        }),
      });
      const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      if (!res.ok) throw new Error(data?.error?.message ?? "No se pudo crear la visita.");
      await loadVisitas();
      pushToast("Visita agendada", `${visitData.date} a las ${visitData.time}`);
      return true;
    } catch (error) {
      pushToast("Error al agendar la visita", error instanceof Error ? error.message : undefined, "error");
      return false;
    }
  };

  // ─── Contratos y cobranza ─────────────────────────────────────────────────

  const loadRentalDetail = useCallback((contractId: string) => loadRentalContractDetail(contractId), []);

  const handleCreateRental = async (input: CreateRentalInput) => {
    try {
      await createRental(input);
      await Promise.all([loadRentas(), loadProperties()]);
      pushToast("Contrato registrado", "El contrato, el cobro inicial y la publicación se guardaron en PostgreSQL.");
    } catch (error) {
      pushToast("No se pudo registrar el contrato", error instanceof Error ? error.message : undefined, "error");
      throw error;
    }
  };

  const handleUpdateRental = async (contractId: string, input: UpdateRentalInput) => {
    try {
      await updateRental(contractId, input);
      await loadRentas();
      pushToast("Contrato actualizado", "Los cambios quedaron auditados en PostgreSQL.");
    } catch (error) {
      pushToast("No se pudo actualizar el contrato", error instanceof Error ? error.message : undefined, "error");
      throw error;
    }
  };

  const handleIssueRentalCharge = async (contractId: string, periodKey: string) => {
    try {
      await issueRentalCharge(contractId, periodKey);
      await loadRentas();
      pushToast("Cobro emitido", `Periodo ${periodKey}; no se duplicó si ya existía.`);
    } catch (error) {
      pushToast("No se pudo emitir el cobro", error instanceof Error ? error.message : undefined, "error");
      throw error;
    }
  };

  const handleAdjustRentalRent = async (contractId: string, newMonthlyCents: number, effectiveDate: string) => {
    try {
      await adjustRentalRent(contractId, newMonthlyCents, effectiveDate);
      await loadRentas();
      pushToast("Renta ajustada", "La tasa histórica y el ajuste diario se guardaron correctamente.");
    } catch (error) {
      pushToast("No se pudo ajustar la renta", error instanceof Error ? error.message : undefined, "error");
      throw error;
    }
  };

  const handlePayRentalCharge = async (
    chargeId: string,
    input: { amountCents: number; method: RentalPaymentMethod; reference: string | null },
  ) => {
    try {
      await payRentalCharge(chargeId, input);
      await loadRentas();
      pushToast("Pago registrado", "El saldo se recalculó con el pago confirmado por el servidor.");
    } catch (error) {
      await loadRentas();
      pushToast("No se pudo registrar el pago", error instanceof Error ? error.message : undefined, "error");
      throw error;
    }
  };

  const handleApplyRentalCredit = async (sourceChargeId: string, targetChargeId: string, amountCents: number) => {
    try {
      await applyRentalCredit(sourceChargeId, targetChargeId, amountCents);
      await loadRentas();
      pushToast("Crédito aplicado", "Los saldos origen y destino quedaron actualizados.");
    } catch (error) {
      pushToast("No se pudo aplicar el crédito", error instanceof Error ? error.message : undefined, "error");
      throw error;
    }
  };

  const handleRefundRentalDeposit = async (
    chargeId: string,
    input: { amountCents: number; method: RentalPaymentMethod; reference: string | null; reason: string },
  ) => {
    try {
      await refundRentalDeposit(chargeId, input);
      await loadRentas();
      pushToast("Depósito reembolsado", "La salida de efectivo quedó registrada en el historial.");
    } catch (error) {
      pushToast("No se pudo reembolsar el depósito", error instanceof Error ? error.message : undefined, "error");
      throw error;
    }
  };

  const handleRenewRental = async (
    contractId: string,
    input: {
      endDate: string;
      monthlyRentCents: number;
      depositCents: number;
      paymentDay: number;
      advisorUserId: string;
      notes: string | null;
    },
  ) => {
    try {
      await renewRental(contractId, input);
      await loadRentas();
      pushToast("Contrato renovado", "El nuevo periodo quedó enlazado al contrato anterior.");
    } catch (error) {
      pushToast("No se pudo renovar el contrato", error instanceof Error ? error.message : undefined, "error");
      throw error;
    }
  };

  const handleTerminateRental = async (contractId: string, terminatedOn: string, reason: string) => {
    try {
      await terminateRental(contractId, terminatedOn, reason);
      await Promise.all([loadRentas(), loadProperties()]);
      pushToast("Contrato terminado", "Se calculó el ajuste final y se revisó la publicación de la propiedad.");
    } catch (error) {
      pushToast("No se pudo terminar el contrato", error instanceof Error ? error.message : undefined, "error");
      throw error;
    }
  };

  // ─── Expedientes ──────────────────────────────────────────────────────────

  const handleCreateDossier = async (input: CreateDossierInput) => {
    try {
      await createDossier(input);
      await loadExpedientes();
      pushToast("Expediente creado", "La relación y el asesor quedaron guardados en PostgreSQL.");
    } catch (error) {
      pushToast("No se pudo crear el expediente", error instanceof Error ? error.message : undefined, "error");
      throw error;
    }
  };

  const handleUpdateDocumentStatus = async (
    dossierId: string,
    docId: string,
    status: DossierDocument["status"],
    notes?: string | null,
  ) => {
    const statusMap: Record<DossierDocument["status"], "pendiente" | "en_revision" | "aprobado" | "rechazado"> = {
      Pendiente: "pendiente",
      "En revisión": "en_revision",
      Aprobado: "aprobado",
      Rechazado: "rechazado",
    };
    void dossierId;
    try {
      await reviewDossierDocument(docId, statusMap[status], notes);
      await loadExpedientes();
      pushToast("Revisión registrada", `${status}. El historial quedó guardado.`, "info");
    } catch (error) {
      pushToast("No se pudo actualizar el documento", error instanceof Error ? error.message : undefined, "error");
      throw error;
    }
  };

  const handleAddDocument = async (
    dossierId: string,
    file: File,
    category: "contrato" | "identificacion" | "comprobante" | "escritura" | "adicional",
  ) => {
    try {
      await uploadDossierDocument(dossierId, file, category);
      await loadExpedientes();
      pushToast("Documento cargado", file.name);
    } catch (error) {
      pushToast("No se pudo cargar el documento", error instanceof Error ? error.message : undefined, "error");
      throw error;
    }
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
    void loadProperties();
    void refreshLeads();
    void loadVisitas();
    void loadRentas();
    void loadExpedientes();
    void loadParties();
    void loadMembers();
    void loadPermissions();
    pushToast("Datos recargados desde el servidor", undefined, "info");
  };

  // ─── Context value ────────────────────────────────────────────────────────

  const value: InmobiliariaContextValue = {
    activeRole,
    setActiveRole,
    advisors,
    activeAdvisor,
    activeAdvisorId,
    setActiveAdvisorId,
    sessionReady,
    rolePermissions,
    permissionsPersisted,
    permissionsLoading,
    permissionsError,
    permissionsSaving,
    roleSavingUserId,
    canEditPermissions,
    canAssignRoles,
    onTogglePermission: handleTogglePermission,
    onAssignUserRole: handleAssignUserRole,
    onToggleMemberSuspension: handleToggleMemberSuspension,
    onResetPermissions: handleResetPermissions,
    visibleModules,

    properties,
    propertiesLoading,
    propertiesError,
    selectedProperty,
    setSelectedProperty,
    formModalOpen,
    setFormModalOpen,
    editingProperty,
    setEditingProperty,
    onSaveProperty: handleSaveProperty,
    onDeletePhoto: handleDeletePhoto,
    parties,
    partiesLoading,
    onAssignOwner: handleAssignOwner,
    onRemoveOwner: handleRemoveOwner,
    onCreateParty: handleCreateParty,
    refreshProperties: loadProperties,

    leads,
    pipelineStages,
    leadsLoading,
    leadsError,
    refreshLeads,
    loadLeadDetail,
    onMoveLeadStage: handleMoveLeadStage,
    onAddLeadNote: handleAddLeadNote,
    onAssignAdvisor: handleAssignAdvisor,
    onCreateLead: handleCreateLead,

    visits,
    visitsLoading,
    onUpdateVisitStatus: handleUpdateVisitStatus,
    onCreateVisit: handleCreateVisit,

    contracts,
    charges,
    rentasLoading,
    rentasError,
    refreshRentas: loadRentas,
    loadRentalDetail,
    onCreateRental: handleCreateRental,
    onUpdateRental: handleUpdateRental,
    onIssueRentalCharge: handleIssueRentalCharge,
    onAdjustRentalRent: handleAdjustRentalRent,
    onPayRentalCharge: handlePayRentalCharge,
    onApplyRentalCredit: handleApplyRentalCredit,
    onRefundRentalDeposit: handleRefundRentalDeposit,
    onRenewRental: handleRenewRental,
    onTerminateRental: handleTerminateRental,

    dossiers,
    dossiersLoading,
    dossiersError,
    refreshDossiers: loadExpedientes,
    onCreateDossier: handleCreateDossier,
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
