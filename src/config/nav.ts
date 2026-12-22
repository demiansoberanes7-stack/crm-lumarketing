import type {
  ModuleId,
  PermissionAction,
  RoleId,
  RolePermissionsMatrix,
} from "@/types/crm";
import { hasPermission } from "@/lib/crm/crmLogic";
import {
  BarChart3,
  Bot,
  Building2,
  CalendarDays,
  DollarSign,
  FileText,
  FlaskConical,
  FolderKanban,
  Inbox,
  Kanban,
  LayoutDashboard,
  ListTodo,
  Mail,
  Package,
  Receipt,
  Settings,
  ShieldCheck,
  Sparkles,
  Store,
  Truck,
  UserPlus,
  Users,
  type LucideIcon,
} from "lucide-react";

/**
 * Configuración única de navegación: la consumen la barra lateral, los
 * breadcrumbs de la cabecera y el paquete de comandos ⌘K. Agregar una ruta
 * aquí la hace aparecer en los tres lugares a la vez.
 */
export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Muestra el contador de mensajes sin leer (solo Bandeja). */
  badge?: boolean;
  /**
   * 015 — Solo se muestra si esta instancia corre con `AGENDA`. No es un
   * adorno: sin la bandera, `/bookings` responde 404, así que el enlace sería
   * una puerta a la nada. La capa de servidor decide con `agendaEnabled()`.
   */
  agendaOnly?: boolean;
  /** Módulo RBAC requerido para mostrar y abrir esta ruta. */
  module?: ModuleId;
  action?: PermissionAction;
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
export type NavSectionId = "home" | "operacion" | "comercial" | "trabajo" | "herramientas" | "sistema";

export type NavSection = {
  id: NavSectionId;
  label: string | null;
  items: NavItem[];
};

const SECTION_LABELS: Record<NavSectionId, string | null> = {
  home: null,
  operacion: "Operación",
  comercial: "Comercial",
  trabajo: "Trabajo",
  herramientas: "Herramientas",
  sistema: null,
};

const SECTION_ORDER: NavSectionId[] = [
  "home",
  "operacion",
  "comercial",
  "trabajo",
  "herramientas",
  "sistema",
];

export const NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, section: "home", module: "dashboard" },
  { href: "/properties", label: "Propiedades", icon: Building2, section: "operacion", module: "propiedades" },
  { href: "/inbox", label: "Bandeja", icon: Inbox, badge: true, section: "operacion", module: "mensajeria" },
  { href: "/pipeline", label: "Pipeline", icon: Kanban, section: "operacion", module: "prospectos" },
  { href: "/rentals", label: "Rentas", icon: Receipt, section: "operacion", module: "rentas" },
  { href: "/bookings", label: "Citas", icon: CalendarDays, agendaOnly: true, section: "operacion", module: "agenda" },
  { href: "/contacts", label: "Clientes", icon: Users, section: "operacion", module: "prospectos" },
  { href: "/expedientes", label: "Expedientes", icon: FolderKanban, section: "trabajo", module: "expedientes" },
  { href: "/reports", label: "Reportes", icon: BarChart3, section: "comercial", module: "reportes" },
  { href: "/agent", label: "Agente IA", icon: Bot, section: "operacion", module: "configuracion" },
  { href: "/prospects", label: "Prospectos", icon: UserPlus, section: "operacion", module: "prospectos" },
  { href: "/quotes", label: "Cotizador", icon: FileText, section: "comercial", module: "prospectos" },
  { href: "/catalog", label: "Inventario", icon: Package, section: "comercial", module: "propiedades" },
  { href: "/branches", label: "Sucursales", icon: Store, section: "comercial", module: "configuracion" },
  { href: "/balance", label: "Balance", icon: DollarSign, section: "comercial", module: "rentas" },
  { href: "/projects", label: "Proyectos", icon: FolderKanban, section: "trabajo", module: "prospectos" },
  { href: "/todo", label: "Pendientes", icon: ListTodo, section: "trabajo", module: "agenda" },
  { href: "/broadcasts", label: "Envíos masivos", icon: Mail, section: "trabajo", module: "mensajeria" },
  { href: "/suppliers", label: "Proveedores", icon: Truck, section: "trabajo", module: "configuracion" },
  { href: "/lab", label: "Laboratorio", icon: FlaskConical, section: "herramientas", module: "configuracion" },
];

/** Pie de la barra lateral: siempre visibles, fuera del grupo principal. */
export const NAV_FOOTER: NavItem[] = [
  { href: "/copiloto", label: "Copiloto", icon: Sparkles, section: "sistema", module: "configuracion" },
  { href: "/settings/roles", label: "Roles RBAC", icon: ShieldCheck, section: "sistema", module: "roles" },
  { href: "/settings", label: "Ajustes", icon: Settings, section: "sistema", module: "configuracion" },
];

export type NavAccess = {
  role: string;
  permissions: RolePermissionsMatrix;
};

function productRole(role: string): RoleId | null {
  const normalized = role.trim().toLowerCase();
  if (normalized === "owner" || normalized === "admin" || normalized === "administrador") {
    return "administrador";
  }
  if (normalized === "member" || normalized === "asesor") return "asesor";
  return null;
}

function canOpenNavItem(item: NavItem, access?: NavAccess): boolean {
  if (!item.module || !access) return true;
  if (access.role.trim().toLowerCase() === "owner") return true;
  const role = productRole(access.role);
  return Boolean(role && hasPermission(access.permissions, role, item.module, item.action ?? "view"));
}

/**
 * El menú que le toca a ESTA instancia: agenda y permisos efectivos deciden
 * qué enlaces existen. El servidor vuelve a autorizar cada página y API.
 */
export function navItemsFor(features: { agenda: boolean }, access?: NavAccess): NavItem[] {
  return NAV.filter(
    (item) =>
      (!item.agendaOnly || features.agenda) && canOpenNavItem(item, access),
  );
}

export function navFooterItemsFor(access?: NavAccess): NavItem[] {
  return NAV_FOOTER.filter((item) => canOpenNavItem(item, access));
}

export function navSectionsFor(features: { agenda: boolean }, access?: NavAccess): NavSection[] {
  const items = [
    ...navItemsFor(features, access),
    ...navFooterItemsFor(access),
  ];
  return SECTION_ORDER.map((id) => ({
    id,
    label: SECTION_LABELS[id],
    items: items.filter((item) => item.section === id),
  })).filter((section) => section.items.length > 0);
}

/** Ruta activa: exacta o hija (`/settings/whatsapp` cuenta como `/settings`). */
export function isNavActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Breadcrumbs a partir del pathname. La raíz usa la ruta coincidente del nav;
 * los segmentos hijos se capitalizan (`/settings/whatsapp` → Ajustes / Whatsapp).
 */
export function breadcrumbsFor(pathname: string): { label: string; href?: string }[] {
  const match =
    [...NAV, ...NAV_FOOTER].filter((item) => isNavActive(pathname, item.href)).sort(
      (a, b) => b.href.length - a.href.length
    )[0] ?? null;
  if (!match) return [{ label: "Inicio", href: "/dashboard" }];
  const crumbs: { label: string; href?: string }[] = [{ label: match.label, href: match.href }];
  const rest = pathname.slice(match.href.length).split("/").filter(Boolean);
  for (const segment of rest) {
    crumbs.push({
      label: segment.charAt(0).toUpperCase() + segment.slice(1).replaceAll("-", " "),
    });
  }
  return crumbs;
}
