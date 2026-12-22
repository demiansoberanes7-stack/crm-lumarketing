export type RoleId = 'administrador' | 'asesor';

export type ModuleId =
  | 'dashboard'
  | 'propiedades'
  | 'prospectos'
  | 'agenda'
  | 'rentas'
  | 'expedientes'
  | 'mensajeria'
  | 'reportes'
  | 'roles'
  | 'configuracion';

export type PermissionAction = 'view' | 'create' | 'edit' | 'delete' | 'assign';

export interface ModulePermission {
  view: boolean;
  create: boolean;
  edit: boolean;
  delete: boolean;
  assign: boolean;
}

export type RolePermissionsMatrix = Record<RoleId, Record<ModuleId, ModulePermission>>;

export interface RoleDefinition {
  id: RoleId;
  name: string;
  description: string;
  scopeLabel: string;
}

export interface Advisor {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: RoleId;
  /** Rol original de la membresía; permite proteger al owner en la UI. */
  membershipRole?: string;
  isOwner?: boolean;
  suspendedAt?: string | null;
  specialty: string;
  zone: string;
  avatarInitials: string;
  avatarColor: string;
  active: boolean;
  closedDealsQuarter: number;
  monthlyVolumeMXN: number;
}

export type PropertyType = 'Casa' | 'Departamento' | 'Terreno' | 'Local';
export type OperationType = 'Venta' | 'Renta';
export type Currency = 'MXN' | 'USD';
export type ListingStatus = 'borrador' | 'activa' | 'apartada' | 'vendida' | 'rentada' | 'retirada';
export type PropertyStatus =
  | 'Disponible'
  | 'Apartada'
  | 'En negociación'
  | 'Vendida'
  | 'Rentada'
  | 'Borrador'
  | 'Retirada';

export interface PropertyListing {
  id: string;
  operation: OperationType;
  priceCents: number;
  currency: Currency;
  status: ListingStatus;
  createdAt: string;
}

export interface PropertyPhoto {
  id: string;
  url: string;
  altText: string | null;
  position: number;
  isPrimary: boolean;
  bytes: number;
}

export interface PropertyAssignment {
  userId: string;
  name: string;
  assignedAt: string;
}

export interface PropertyOwner {
  parteId: string;
  name: string;
  kind: 'fisica' | 'moral';
  ownershipPercent: number | null;
  validFrom: string | null;
  validTo: string | null;
}

export interface PropertyActivity {
  id: string;
  date: string;
  author: string;
  description: string;
}

export interface Property {
  id: string;
  code: string;
  title: string;
  type: PropertyType;
  operation: OperationType;
  priceMXN: number;
  currency: Currency;
  listings: PropertyListing[];
  photos: PropertyPhoto[];
  assignments: PropertyAssignment[];
  owners: PropertyOwner[];
  city: string;
  neighborhood: string;
  address: string;
  areaM2: number;
  bedrooms: number;
  bathrooms: number;
  parking: number;
  status: PropertyStatus;
  advisorId: string;
  tags: string[];
  images: string[];
  description: string;
  amenities: string[];
  viewsCount: number;
  createdAt: string;
  coordinates: { lat: number; lng: number } | null;
  activities: PropertyActivity[];
}

export interface PropertyListingInput {
  id?: string;
  operation: OperationType;
  priceCents: number;
  currency: Currency;
  status: ListingStatus;
  originalStatus?: ListingStatus;
  originalPriceCents?: number;
  originalCurrency?: Currency;
  transitionReason?: string | null;
}

export interface PropertySaveData {
  code: string;
  type: PropertyType;
  address: string;
  city: string;
  neighborhood: string;
  areaM2: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  parking: number | null;
  description: string | null;
  coordinates: { lat: number; lng: number } | null;
  listings: PropertyListingInput[];
  advisorIds: string[];
  photos: File[];
}

export type PipelineStage =
  | 'Nuevo'
  | 'Contactado'
  | 'Visita agendada'
  | 'Visita realizada'
  | 'Oferta'
  | 'Cerrado ganado'
  | 'Perdido';

export interface LeadNote {
  id: string;
  date: string;
  author: string;
  text: string;
}

export interface Lead {
  id: string;
  contactId?: string;
  stageId?: string;
  stageKey?: string;
  position?: number;
  name: string;
  phone: string;
  email: string;
  avatarInitials: string;
  avatarColor: string;
  source: 'WhatsApp' | 'Inmuebles24' | 'Instagram' | 'Referido' | 'Sitio web';
  propertyId: string;
  advisorId: string;
  advisorName?: string;
  stage: PipelineStage;
  lastContactDate: string;
  createdAt?: string;
  potentialValueMXN: number;
  amountCents?: number | null;
  currency?: Currency;
  priority?: 'alta' | 'media' | 'baja';
  followUpStatus: 'Al día' | 'Seguimiento hoy' | 'Atrasado';
  lossReason?: string;
  notes: LeadNote[];
  history: { id: string; date: string; event: string }[];
}

export interface LeadCreateInput {
  name: string;
  phone: string;
  email: string | null;
  propertyId: string | null;
  advisorUserId: string;
  stageId: string;
  amountCents: number | null;
  currency: Currency;
  source: Lead['source'];
}

export type VisitStatus =
  | 'Pendiente'
  | 'Aprobada'
  | 'Tentativa'
  | 'En curso'
  | 'Retrasada'
  | 'Completada'
  | 'Cancelada'
  | 'Reprogramada'
  | 'No se presentó'
  | 'Rechazada';

export interface Visit {
  id: string;
  propertyId: string;
  leadId: string;
  advisorId: string;
  date: string; // YYYY-MM-DD en la zona del negocio
  time: string; // HH:mm en la zona del negocio
  durationMin: number;
  status: VisitStatus;
  notes: string;
  listingId?: string | null;
  contactId?: string | null;
  kind?: string;
  scheduledAtUtc?: string;
  bookingId?: string | null;
  timezone?: string;
  createdAt?: string;
}

export type ContractStatus = 'Vigente' | 'Por vencer' | 'Vencido' | 'Renovado' | 'Terminado';
export type PaymentStatus =
  | 'Pagado'
  | 'Pendiente'
  | 'Atrasado'
  | 'Parcial'
  | 'Crédito'
  | 'Aplicado'
  | 'Cancelado'
  | 'Reembolsado';
export type ChargeKind = 'mensual' | 'ajuste' | 'deposito';
export type RentalPaymentMethod = 'spei' | 'efectivo' | 'tarjeta' | 'cheque' | 'otro';

export interface RentalContract {
  id: string;
  propertyId: string;
  listingId: string | null;
  tenantContactId: string | null;
  tenantName: string;
  tenantPhone: string;
  tenantEmail: string | null;
  advisorId: string;
  startDate: string;
  endDate: string;
  monthlyRentCents: number;
  /** Compatibilidad con reportes heredados. El valor autorizado es monthlyRentCents. */
  monthlyRentMXN: number;
  depositCents: number;
  currency: Currency;
  paymentDay: number;
  status: ContractStatus;
  notes: string | null;
  renewedFromContractId: string | null;
  terminatedOn: string | null;
}

/** Un cobro emitido por el servidor; no es un pago en efectivo. */
export interface RentPayment {
  id: string;
  contractId: string;
  period: string;
  dueDate: string;
  paidDate?: string;
  amountCents: number;
  /** Compatibilidad con reportes heredados. */
  amountMXN: number;
  currency: Currency;
  kind: ChargeKind;
  status: PaymentStatus;
  method?: string;
  paidCents: number;
  appliedCents: number;
  usedCreditCents: number;
  refundedCents: number;
  balanceCents: number;
  availableCreditCents: number;
  depositHeldCents: number;
  prorationDays: number | null;
  prorationTotalDays: number | null;
  baseMonthlyCents: number | null;
  notes: string | null;
}

export interface RentalPayment {
  id: string;
  chargeId: string;
  contractId: string;
  amountCents: number;
  currency: Currency;
  method: string;
  reference: string | null;
  paidAt: string;
  recordedBy: string | null;
}

export interface RentalContractEvent {
  id: string;
  contractId: string;
  eventType: string;
  effectiveDate: string | null;
  payload: Record<string, unknown>;
  actorUserId: string | null;
  createdAt: string;
}

export interface RentalChargeApplication {
  id: string;
  sourceChargeId: string;
  targetChargeId: string;
  amountCents: number;
  currency: Currency;
  createdAt: string;
}

export interface RentalRefund {
  id: string;
  chargeId: string;
  amountCents: number;
  currency: Currency;
  method: string;
  reference: string | null;
  reason: string;
  createdAt: string;
}

export interface RentalContractDetail {
  contract: RentalContract;
  charges: RentPayment[];
  payments: RentalPayment[];
  events: RentalContractEvent[];
  applications: RentalChargeApplication[];
  refunds: RentalRefund[];
}

export type DossierScope = 'Propiedad' | 'Cliente' | 'Contrato';
export type DocumentStatus = 'Aprobado' | 'En revisión' | 'Pendiente' | 'Rechazado';

export interface DossierDocumentEvent {
  id: string;
  eventType: 'documento_subido' | 'documento_estado_actualizado';
  fromStatus: DocumentStatus | null;
  toStatus: DocumentStatus;
  notes: string | null;
  actorUserId: string | null;
  actorName: string | null;
  createdAt: string;
}

export interface DossierDocument {
  id: string;
  expedienteId: string;
  name: string;
  category: 'Contrato' | 'Identificación' | 'Comprobante' | 'Escritura' | 'Adicional';
  status: DocumentStatus;
  mimeType: string;
  sizeBytes: number;
  notes: string | null;
  uploaderName: string | null;
  reviewedAt: string | null;
  uploadedAt: string;
  responsible: string;
  fileSize: string;
  events: DossierDocumentEvent[];
}

export interface Dossier {
  id: string;
  scope: DossierScope;
  title: string;
  relatedName: string;
  propertyId: string | null;
  contractId: string | null;
  contactId: string | null;
  advisorId: string;
  advisorName: string | null;
  status: 'abierto' | 'completo' | 'cerrado';
  createdAt: string;
  updatedAt: string;
  documents: DossierDocument[];
}

export type ChannelType = 'WhatsApp' | 'Instagram' | 'Messenger' | 'Correo';

export interface ChatMessage {
  id: string;
  sender: 'contact' | 'advisor' | 'ai';
  text: string;
  timestamp: string;
  status: 'enviado' | 'entregado' | 'leido';
}

export interface Conversation {
  id: string;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  avatarInitials: string;
  avatarColor: string;
  channel: ChannelType;
  propertyId: string;
  advisorId: string;
  aiActive: boolean;
  unreadCount: number;
  lastMessageTime: string;
  messages: ChatMessage[];
  internalNotes: string[];
}

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  tone: 'success' | 'info' | 'warning' | 'error';
}
