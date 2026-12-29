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
  pipeline: "pl",
  leadStageEvent: "lse",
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
  // 016 — atribución de anuncios
  adAttribution: "att",
  conversionEvent: "cve",
  capiSettings: "capi",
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
  propertySubmission: "psub",
  advisorApplication: "asol",
  saasPlan: "splan",
  saasPayment: "spay",
  productImage: "pimg",
  productCostLine: "pcst",
  quote: "qt",
  quoteItem: "qti",
  quoteEvent: "qte",
  charge: "chr",
  rentalContract: "rcon",
  contractDocument: "ctr",
  expediente: "exp",
  expedienteDocumento: "expdoc",
  expedienteFolder: "expfld",
  closing: "cls",
  payment: "pay",
  expense: "exp",
  financialGoal: "fgoal",
  companyDebt: "debt",
  companyDebtPayment: "dbpay",
  emailAccount: "emac",
  emailMessage: "emmsg",
  supplier: "sup",
  supplierService: "sps",
  integration: "int",
  automationExecution: "aex",
  // Ciclo 1 — modelo comercial, atribución, métricas
  acquisitionChannel: "ach",
  campaign: "cmp",
  adSet: "ads",
  adCreative: "acr",
  offer: "ofr",
  attributionEvent: "aev",
  contactMatch: "cmt",
  activityEvent: "act",
  serviceCost: "scst",
  syncState: "syn",
  experiment: "exp_",
  experimentVariant: "exv",
  experimentObservation: "exo",
  qualificationCriteria: "qc",
  lossReason: "lr",
  marketplaceOrder: "mo",
  contactNote: "ctn",
  contactAssignmentHistory: "cah",
  contactNoteAttachment: "cna",
  catalogAssignmentHistory: "cahp",
  advisorPortal: "ap",
  flyerTemplate: "flt",
  productFlyer: "pfl",
  freeFlyer: "ffl",
  freeFlyerPhoto: "fph",
  flyerLogo: "flg",
  spreadsheet: "sht",
  voiceTranscription: "vtr",
  advisorCatalogConfig: "accfg",
  catalogEmbedBinding: "ceb",
  landingTheme: "lth",
  advisorLandingAssignment: "ala",
  advisorCatalogPublicationEvent: "acpe",
  contactConsentEvent: "cce",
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
  // Insights de campañas de anuncios (Meta Ads)
  campaignInsight: "cmi",
  googleConversion: "gcv",
  // Formularios de Meta (Lead Ads) y su avance reportado
  metaFormLead: "mfl",
  metaLeadEvent: "mle",
  // Comentarios públicos de publicaciones (canal comments)
  socialComment: "soc",
  // Inteligencia de mercado (bandera INTEL)
  intelCredentials: "ikc",
  intelTerm: "itr",
  intelSnapshot: "isn",
  intelVideo: "ivd",
  intelSearch: "isg",
  intelGeo: "ige",
  // Inteligencia de mercado — Google Trends
  intelGtSnapshot: "igs",
  intelGtRegion: "igr",
  intelGtRelated: "irl",
  intelGtTrending: "itd",
  intelJob: "ijb",
  mcpCode: "mcpc",
  mcpToken: "mcpt",
  mcpClient: "mcpcl",
  mcpAudit: "mcpa",
  auditEvent: "aud",
  projectSubtask: "psub",
  projectTimeEntry: "ptime",
  projectDelivery: "pdel",
  projectClientNote: "pnote",
  // WordPress Connect — integraciones WordPress
  connectIntegration: "ci",
  connectApiKey: "cik",
  connectUserToken: "cut",
  connectEvent: "cie",
  connectAudit: "cia",
  // Monitoreo y Conexión Web (0145)
  globalChannel: "gch",
  globalChannelRule: "gcr",
  globalChannelEvent: "gce",
  account: "acc",
  instanceAdminAudit: "iaud",
  // Ciclo comercial: vínculo cotización ↔ proyecto y orden de servicio
  projectQuote: "pq",
  serviceOrder: "os",
  serviceOrderEvent: "ose",
  googleOauthState: "gos",
  googleConnection: "gcn",
  // Métricas de Google Ads
  googleAdsMetric: "gam",
  // Prospectos descartados (0083)
  prospectDismissal: "pdis",
  // Sucursales e inventario por sucursal (0084)
  branch: "br",
  branchInventory: "bri",
  // Plantillas de correo reutilizables (0086)
  emailTemplate: "etpl",
  // Bandeja durable de webhooks entrantes (0092)
  inboundWebhookEvent: "whev",
  agentTurn: "atrn",
  dataCleanupBackup: "dcb",
  saasBackupConfig: "sbc",
  saasBackupRun: "sbr",
  saasBackupJob: "sbj",
  // Centro de notificaciones (0166)
  appEvent: "evt",
  alertRule: "arl",
  notification: "ntf",
  notificationDelivery: "ntd",
  pushDevice: "pdv",
  notificationPreference: "ntp",
  notificationGroup: "ntg",
  // Recordatorios (0186)
  reminder: "rem",
  // Publicaciones en redes (0190)
  socialPost: "spo",
  socialPhoto: "sph",
  socialVideo: "spv",
} as const;

export type IdKind = keyof typeof prefixes;

export function newId(kind: IdKind): string {
  return `${prefixes[kind]}_${nano()}`;
}

export function hasIdKind(id: string, kind: IdKind): boolean {
  return id.startsWith(`${prefixes[kind]}_`);
}
