import { customAlphabet } from "nanoid";

const alphabet = "0123456789abcdefghijklmnopqrstuvwxyz";
const nano = customAlphabet(alphabet, 20);

const prefixes = {
  organization: "org",
  member: "mem",
  contact: "ct",
  conversation: "cv",
  message: "msg",
  lead: "ld",
  stage: "stg",
  pipelineStage: "stg",
  leadStageEvent: "lse",
  leadAsignacionEvento: "lae",
  credentials: "cred",
  agentProfile: "agp",
  kbEntry: "kb",
  testRun: "run",
  testCase: "case",
  mediaAsset: "ma",
  // 015 — motor de agenda
  calendarSettings: "cal",
  booking: "bk",
  offeredSlot: "ofs",
  zoomCredentials: "zcred",
  googleCredentials: "gcred",
  // Zorro Tech — módulos nuevos
  wahaCredentials: "waha",
  outboundWebhook: "wh",
  outboundDelivery: "whd",
  project: "prj",
  projectTemplate: "ptpl",
  projectStageEvent: "prje",
  projectTask: "prjt",
  projectItem: "prji",
  projectStep: "prjs",
  catalogProduct: "cat",
  productImage: "pimg",
  quote: "qt",
  quoteItem: "qti",
  quoteEvent: "qte",
  charge: "chr",
  payment: "pay",
  expense: "exp",
  emailAccount: "emac",
  emailMessage: "emmsg",
  supplier: "sup",
  integration: "int",
  automationExecution: "aex",
  // Catálogos y eventos operacionales del CRM
  acquisitionChannel: "ach",
  activityEvent: "act",
  syncState: "syn",
  qualificationCriteria: "qc",
  lossReason: "lr",
  contactNote: "ctn",
  broadcastCampaign: "bcm",
  broadcastRecipient: "bcr",
  // Copiloto interno
  copilotConversation: "wac",
  copilotMessage: "wam",
  // Reseñas de Google Business Profile (bandera GOOGLE_BUSINESS)
  googleBusinessCredentials: "gbc",
  googleBusinessLocation: "gbl",
  googleBusinessReview: "gbr",
  // Credenciales OAuth de Mercado Libre (canal mercado_libre)
  marketplaceCredentials: "mlc",
  // Comentarios públicos de publicaciones (canal comments)
  socialComment: "soc",
  mcpCode: "mcpc",
  mcpToken: "mcpt",
  mcpClient: "mcpcl",
  mcpAudit: "mcpa",
  account: "acc",
  instanceAdminAudit: "iaud",
  // Ciclo comercial: vínculo cotización ↔ proyecto y orden de servicio
  projectQuote: "pq",
  serviceOrder: "os",
  serviceOrderEvent: "ose",
  googleOauthState: "gos",
  // Prospectos descartados (0083)
  prospectDismissal: "pdis",
  // Sucursales e inventario por sucursal (0084)
  branch: "br",
  branchInventory: "bri",
  property: "prop",
  propertyListing: "pub",
  propertyListingEvent: "ple",
  propertyAssignment: "pasg",
  propertyPhoto: "pph",
  // Titulares/cotitulares y bitácora fiscal (031)
  parteInmobiliaria: "pin",
  propiedadTitular: "pti",
  accesoBitacora: "acb",
  // Plantillas de correo reutilizables (0086)
  emailTemplate: "etpl",
  // Bandeja durable de webhooks entrantes (0092)
  inboundWebhookEvent: "whev",
  // Etiquetas, Rentas, Expedientes, Visitas y Ficha PDF (0102)
  propertyTag: "ptag",
  propertyTagAssignment: "ptga",
  rentalContract: "rcon",
  rentalCharge: "rchg",
  rentalPayment: "rpay",
  rentalContractEvent: "rce",
  rentalChargeApplication: "rca",
  rentalRefund: "rref",
  expediente: "expd",
  expedienteDocumento: "edoc",
  expedienteDocumentoEvento: "ede",
  organizationRolePermission: "orp",
  visitaInmobiliaria: "vis",
  visitaInmobiliariaEvento: "vise",
  fichaPdfEvento: "fpdf",
} as const;

export type IdKind = keyof typeof prefixes;

export function newId(kind: IdKind): string {
  return `${prefixes[kind]}_${nano()}`;
}

export function hasIdKind(id: string, kind: IdKind): boolean {
  return id.startsWith(`${prefixes[kind]}_`);
}
