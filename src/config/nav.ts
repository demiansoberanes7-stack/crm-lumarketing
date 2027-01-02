import type { InboxTab } from "@/lib/channels";
import {
  AlarmClock,
  BarChart3,
  Beaker,
  Bot,
  CalendarDays,
  DollarSign,
  FileSignature,
  FileText,
  FlaskConical,
  FolderKanban,
  FolderOpen,
  Handshake,
  Kanban,
  Layers,
  Mail,
  Megaphone,
  MessagesSquare,
  Package,
  PieChart,
  Settings,
  Share2,
  Sheet,
  Sparkles,
  Store,
  Workflow,
  ListTodo,
  UserSearch,
  Users,
  type LucideIcon,
} from "lucide-react";

/**
 * Configuración única de navegación: la consumen la barra lateral, los
 * breadcrumbs de la cabecera y el paquete de comandos ⌘K. Agregar una ruta
 * aquí la hace aparecer en los tres lugares a la vez.
 */
export type NavItem = {
  /** Preferencia del negocio: módulo que solo sale en una clase de pantalla. */
  device?: NavDevice;
  href: string;
  label: string;
  icon: LucideIcon;
  /** Muestra el contador de mensajes sin leer (solo Bandeja). */
  badge?: boolean;
  /** Indicador dinámico de trabajo, resuelto por el cascarón de la app. */
  taskBadge?: "pending" | "projects";
  /**
   * 015 — Solo se muestra si esta instancia corre con `AGENDA`. No es un
   * adorno: sin la bandera, `/bookings` responde 404, así que el enlace sería
   * una puerta a la nada. La capa de servidor decide con `agendaEnabled()`.
   */
  agendaOnly?: boolean;
  /** Solo existe con `ads` en `FUNCIONES_NUEVAS`; sin ella su pantalla responde 404. */
  adsOnly?: boolean;
  /** Su API es de propietario y administradores: a un asesor le respondería 403. */
  adminOnly?: boolean;
  /** Su API es solo del propietario: al resto no se le ofrece la puerta. */
  ownerOnly?: boolean;
  /** Grupo del menú. El orden del array `NAV` sigue siendo el orden visible. */
  section?: NavSectionId;
};

/**
 * Grupos del lateral. `null` = sin rótulo (primer bloque y pie).
 *
 * La agrupación es deliberadamente corta: la referencia del proyecto muestra
 * seis entradas en total y la lectura depende de que el dueño reconozca el
 * arranque. Cuatro bloques con 2-6 renglones cada uno se escanea mejor que
 * quince renglones sueltos y no obliga a colapsar nada a diario.
 */
export type NavSectionId = "home" | "operacion" | "comercial" | "trabajo" | "inteligencia" | "sistema";

export type NavSection = {
  id: NavSectionId;
  label: string | null;
  items: NavItem[];
};

/** A quién se le muestra un módulo. `admin` incluye al propietario. */
export type NavRoleVisibility = "all" | "admin" | "member";

/** Pestañas de configuración que el propietario puede habilitar para asesores. */
export const ADVISOR_SETTINGS_MODULES = [
  { href: "/settings/integrations", label: "WordPress Panel CRM", agendaOnly: false },
  { href: "/settings/ficha", label: "Diseño de fichas comerciales", agendaOnly: false },
  { href: "/settings/portales", label: "Vinculación de Web", agendaOnly: false },
  { href: "/settings/email", label: "Correo", agendaOnly: false },
  { href: "/settings/calendar", label: "Calendario", agendaOnly: true },
] as const;

export type AdvisorSettingsModule = (typeof ADVISOR_SETTINGS_MODULES)[number];

export const ROLE_VISIBILITY_OPTIONS: { value: NavRoleVisibility; label: string }[] = [
  { value: "all", label: "Todos" },
  { value: "admin", label: "Solo administradores" },
  { value: "member", label: "Solo miembros" },
];

/** Dónde se ve un módulo. Sin valor guardado se ve en los dos. */
export type NavDevice = "mobile" | "desktop";

export const DEVICE_OPTIONS: { value: NavDevice | "both"; label: string }[] = [
  { value: "both", label: "Celular y escritorio" },
  { value: "mobile", label: "Solo celular" },
  { value: "desktop", label: "Solo escritorio" },
];

export function roleCanSee(role: string | undefined, visibility: NavRoleVisibility | undefined): boolean {
  if (!visibility || visibility === "all" || !role) return true;
  const isAdmin = role === "owner" || role === "admin";
  return visibility === "admin" ? isAdmin : !isAdmin;
}

/** Settings add-ons stay hidden from advisors until the owner explicitly enables them. */
export function advisorSettingsModulesFor(
  role: string,
  preferences: NavPreferences,
  agenda: boolean
): AdvisorSettingsModule[] {
  if (role === "owner") return [];
  return ADVISOR_SETTINGS_MODULES.filter((module) =>
    (!module.agendaOnly || agenda) &&
    !preferences.hidden.includes(module.href) &&
    roleCanSee(role, preferences.roleVisibility[module.href] ?? "admin")
  );
}

/**
 * Pantallas de Ajustes de un administrador. Las demás (conexiones, IA, webhooks,
 * diagnóstico, módulos) son del propietario y su API responde 403.
 */
export const ADMIN_SETTINGS_PATHS = [
  "/settings/business",
  "/settings/branding",
  "/settings/ficha",
  "/settings/cotizaciones",
  "/settings/roles",
  "/settings/team",
  "/settings/pipelines",
  "/settings/reparto",
  "/settings/consents",
  "/settings/portales",
  "/settings/integrations",
  "/settings/wordpress-panel-crm",
  "/settings/email",
  "/settings/calendar",
  "/settings/google",
  "/settings/monitoreo-web",
  "/settings/notifications",
  "/settings/suppliers",
  "/settings/activity",
  "/settings/sessions",
  "/settings/cuenta",
] as const;

/** Módulos cuya API rechaza a un asesor: la pantalla tampoco se abre escribiendo la dirección. */
export const ADMIN_ONLY_PATHS = ["/automations", "/broadcasts", "/lab", "/commercial"] as const;

const within = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

/** ¿Esta pantalla de Ajustes (o el Agente) le sirve de algo a este rol? */
export function roleCanOpen(
  role: string,
  pathname: string,
  preferences: NavPreferences,
  agenda: boolean
): boolean {
  if (role === "owner") return true;
  if (within(pathname, "/agent")) return false;
  if (role !== "admin" && ADMIN_ONLY_PATHS.some((href) => within(pathname, href))) return false;
  // «Mi cuenta» (la contraseña) es de cada persona, sea cual sea su rol.
  if (!within(pathname, "/settings") || pathname === "/settings" || pathname === "/settings/cuenta") return true;
  if (role === "admin") return ADMIN_SETTINGS_PATHS.some((href) => within(pathname, href));
  // Su propio calendario de Google es de cada persona.
  if (within(pathname, "/settings/google")) return agenda;
  return advisorSettingsModulesFor(role, preferences, agenda).some((item) => within(pathname, item.href));
}

/** Preferencias del negocio sobre qué módulos ve y cómo se llaman. */
export type NavPreferences = {
  hidden: string[];
  labels: Record<string, string>;
  hideSectionLabels: boolean;
  hiddenInboxChannels: InboxTab[];
  roleVisibility: Record<string, NavRoleVisibility>;
  /** Solo acomoda el menú de cada pantalla; no es un permiso. */
  devices: Record<string, NavDevice>;
};

export const EMPTY_NAV_PREFERENCES: NavPreferences = {
  hidden: [],
  labels: {},
  hideSectionLabels: false,
  hiddenInboxChannels: [],
  roleVisibility: {},
  devices: {},
};

/** Un módulo apagado en esta instancia se trata como oculto: así menú, buscador y accesos coinciden. */
export function withoutModules(prefs: NavPreferences, features: { ads: boolean }): NavPreferences {
  const missing = NAV.filter((item) => item.adsOnly && !features.ads).map((item) => item.href);
  return missing.length > 0 ? { ...prefs, hidden: [...prefs.hidden, ...missing] } : prefs;
}

function applyPreferences(
  items: NavItem[],
  prefs?: NavPreferences,
  role?: string
): NavItem[] {
  if (!prefs) return items;
  return items
    .filter((item) => item.href === "/settings" || !prefs.hidden.includes(item.href))
    .filter((item) => item.href === "/settings" || roleCanSee(role, prefs.roleVisibility[item.href]))
    .map((item) => ({ ...item, label: prefs.labels[item.href]?.trim() || item.label, device: prefs.devices[item.href] }));
}

const SECTION_LABELS: Record<NavSectionId, string | null> = {
  home: null,
  operacion: "Operación",
  comercial: "Comercial",
  trabajo: "Trabajo",
  inteligencia: "Inteligencia",
  sistema: null,
};

const SECTION_ORDER: NavSectionId[] = [
  "home",
  "operacion",
  "comercial",
  "trabajo",
  "inteligencia",
  "sistema",
];

export const NAV: NavItem[] = [
  { href: "/inicio", label: "Inicio", icon: Sparkles, section: "home" },
  { href: "/dashboard", label: "Dashboard", icon: PieChart, section: "home" },
  { href: "/inbox", label: "Bandeja", icon: MessagesSquare, badge: true, section: "operacion" },
  { href: "/segmentos", label: "Segmentos", icon: Layers, section: "operacion" },
  { href: "/automations", label: "IA y Automatización", icon: Workflow, section: "operacion", adminOnly: true },
  { href: "/pipeline", label: "Pipeline", icon: Kanban, section: "operacion" },
  /**
   * «Agente de IA» ya existía como pantalla (`/agent`) pero solo se alcanzaba
   * desde la ficha del contacto en Bandeja: la pantalla de configuración del
   * agente no tenía puerta en el menú. Va en Operación porque es el mismo
   * trabajo —atender y automatizar la conversación—, no en Ajustes.
   */
  { href: "/agent", label: "Agente IA", icon: Bot, section: "operacion", ownerOnly: true },
  { href: "/prospectos", label: "Prospectos", icon: UserSearch, section: "operacion" },
  { href: "/contacts", label: "Clientes", icon: Users, section: "operacion" },
  { href: "/quotes", label: "Cotizador", icon: FileText, section: "comercial" },
  { href: "/catalog", label: "Inventario", icon: Package, section: "comercial" },
  { href: "/modulo-insumos", label: "Insumos", icon: Beaker, section: "comercial" },
  { href: "/volantes", label: "Volantes", icon: Megaphone, section: "comercial" },
  { href: "/publicaciones", label: "ADS", icon: Share2, adsOnly: true, section: "comercial" },
  { href: "/branches", label: "Sucursales", icon: Store, section: "comercial" },
  { href: "/balance", label: "Crédito y Balance", icon: DollarSign, section: "comercial" },
  { href: "/tareas", label: "Tareas", icon: ListTodo, taskBadge: "pending", section: "trabajo" },
  { href: "/projects", label: "Proyectos", icon: FolderKanban, taskBadge: "projects", section: "trabajo" },
  { href: "/recordatorios", label: "Recordatorios", icon: AlarmClock, section: "trabajo" },
  { href: "/hojas", label: "Hojas de cálculo", icon: Sheet, section: "trabajo" },
  { href: "/expedientes", label: "Expedientes", icon: FolderOpen, section: "trabajo" },
  { href: "/contratos", label: "Contratos", icon: FileSignature, section: "trabajo" },
  { href: "/broadcasts", label: "Envíos masivos", icon: Mail, section: "trabajo", adminOnly: true },
  { href: "/suppliers", label: "Proveedores", icon: Handshake, section: "trabajo" },
  /**
   * «Citas», no «Calendario»: la pantalla es la lista de compromisos y su
   * alta, no una rejilla de meses. «Calendario» sigue siendo el nombre de la
   * pestaña de Ajustes, que es donde se configura el horario.
   */
  { href: "/bookings", label: "Calendario", icon: CalendarDays, agendaOnly: true, section: "operacion" },
  { href: "/lab", label: "Laboratorio", icon: FlaskConical, section: "inteligencia", adminOnly: true },
  { href: "/inteligencia", label: "Inteligencia", icon: BarChart3, section: "inteligencia" },
];

/** Pie de la barra lateral: siempre visibles, fuera del grupo principal. */
export const NAV_FOOTER: NavItem[] = [
  { href: "/settings", label: "Ajustes", icon: Settings, section: "sistema" },
];

/**
 * El menú que le toca a ESTA instancia: las entradas de agenda solo existen
 * donde la agenda está encendida. Se filtra aquí y no en cada componente para
 * que la barra, los breadcrumbs y el ⌘K no discrepen nunca.
 */
export function navItemsFor(
  features: { agenda: boolean },
  prefs?: NavPreferences,
  role?: string
): NavItem[] {
  const available = NAV.filter((item) =>
    (!item.agendaOnly || features.agenda) && (!item.ownerOnly || !role || role === "owner") &&
    (!item.adminOnly || !role || role === "owner" || role === "admin")
  );
  return applyPreferences(available, prefs, role);
}

/**
 * El mismo menú, agrupado para el lateral. Solo agrupa lo que ya existe: si
 * un enlace no está en `NAV`, no aparece; el filtro de `agendaOnly` se aplica
 * igual que en `navItemsFor` para que ambos caminos no discrepen.
 */
export function navSectionsFor(
  features: { agenda: boolean },
  prefs?: NavPreferences,
  role?: string
): NavSection[] {
  const items = [...navItemsFor(features, prefs, role), ...applyPreferences(NAV_FOOTER, prefs, role)];
  return SECTION_ORDER.map((id) => ({
    id,
    label: prefs?.hideSectionLabels ? null : SECTION_LABELS[id],
    items: items.filter((item) => item.section === id),
  })).filter((section) => section.items.length > 0);
}

/** Ruta activa: exacta o hija (`/settings/whatsapp` cuenta como `/settings`). */
export function isNavActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Módulo dueño de una ruta, eligiendo el prefijo más específico. */
export function navItemForPath(pathname: string): NavItem | null {
  return [...NAV, ...NAV_FOOTER]
    .filter((item) => isNavActive(pathname, item.href))
    .sort((a, b) => b.href.length - a.href.length)[0] ?? null;
}

/** Pantallas que existen sin renglón en el menú. */
const PAGES_OUTSIDE_NAV: Record<string, string> = {
  "/cuenta": "Mi cuenta",
  "/commercial": "Registros comerciales",
};

/** Nombre visible de cada pantalla de Ajustes: el mismo que usa su menú. */
export const SETTINGS_LABELS: Record<string, string> = {
  ads: "Conversiones de anuncios",
  agent: "Agente",
  branding: "Marca",
  business: "Datos de Empresa",
  calendar: "Calendario",
  connections: "Conexiones",
  cuenta: "Mi cuenta",
  consents: "Consentimientos",
  cotizaciones: "Cotizaciones",
  "data-cleanup": "Limpieza de Datos",
  security: "Seguridad",
  activity: "Actividad",
  sessions: "Sesiones",
  suppliers: "Categorías de proveedores",
  diagnostics: "Diagnóstico",
  email: "Correo",
  ficha: "Diseño de fichas comerciales",
  google: "Google Calendar",
  "google-business": "Google Business",
  instagram: "Instagram",
  integrations: "WordPress Panel CRM",
  intel: "Inteligencia de Mercado",
  inventory: "Inventario",
  marketing: "Marketing",
  "mercado-libre": "Mercado Libre",
  messenger: "Messenger",
  modules: "Módulos del panel",
  "monitoreo-web": "Monitoreo y Conexión Web",
  performance: "Rendimiento y recursos",
  pipelines: "Pipelines",
  portales: "Vinculación de Web",
  reparto: "Reparto de prospectos",
  roles: "Roles y Permisos",
  servicios: "Servicios externos",
  tiktok: "TikTok",
  waha: "WAHA",
  webchat: "Chat del sitio",
  webhooks: "Webhooks",
  whatsapp: "WhatsApp · Zernio",
  "whatsapp/meta": "WhatsApp · Meta",
};

/** Pantallas a las que se entra desde una tarjeta de Conexiones, no desde el menú. */
const CONNECTION_PAGES = new Set([
  "ads", "google", "google-business", "instagram", "intel", "marketing",
  "mercado-libre", "messenger", "tiktok", "waha", "webchat", "whatsapp", "whatsapp/meta",
]);

/** ¿Esta pantalla de Ajustes cuelga de Conexiones? */
export function isConnectionPage(pathname: string): boolean {
  return pathname.startsWith("/settings/") && CONNECTION_PAGES.has(pathname.slice("/settings/".length));
}

/**
 * Breadcrumbs a partir del pathname. La raíz usa la ruta coincidente del nav;
 * Ajustes usa sus nombres visibles (`/settings/whatsapp` → Ajustes / Conexiones /
 * WhatsApp · Zernio) y cualquier otro segmento hijo se capitaliza.
 */
export function breadcrumbsFor(
  pathname: string,
  prefs?: NavPreferences
): { label: string; href?: string }[] {
  if (pathname === "/notificaciones") return [{ label: "Notificaciones" }];
  const catalog = [...NAV, ...NAV_FOOTER].map((item) => ({
    ...item,
    label: prefs?.labels[item.href]?.trim() || item.label,
  }));
  const match =
    catalog.filter((item) => isNavActive(pathname, item.href)).sort(
      (a, b) => b.href.length - a.href.length
    )[0] ?? null;
  if (!match) return [{ label: PAGES_OUTSIDE_NAV[pathname] ?? "Inicio" }];
  const crumbs: { label: string; href?: string }[] = [{ label: match.label, href: match.href }];
  const settingsPage = match.href === "/settings" ? SETTINGS_LABELS[pathname.slice("/settings/".length)] : undefined;
  if (settingsPage) {
    if (isConnectionPage(pathname)) crumbs.push({ label: "Conexiones", href: "/settings/connections" });
    crumbs.push({ label: settingsPage });
    return crumbs;
  }
  const rest = pathname.slice(match.href.length).split("/").filter(Boolean);
  for (const segment of rest) {
    // El nombre de una hoja de cálculo se edita en su propia barra; su id no dice nada aquí.
    if (segment.startsWith("sht_")) continue;
    if (segment === "notifications") {
      crumbs.push({ label: "Notificaciones" });
      continue;
    }
    crumbs.push({
      label: segment.charAt(0).toUpperCase() + segment.slice(1).replaceAll("-", " "),
    });
  }
  return crumbs;
}
