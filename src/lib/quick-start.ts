import { navItemsFor, type NavPreferences } from "@/config/nav";

/** Marca de «ya se ofreció» en esta pestaña: dura hasta cerrarla o volver a iniciar sesión. */
export const QUICK_START_KEY = "crm.quick-start";
/** Parámetro con el que un enlace abre una acción de la pantalla a la que llega. */
export const OPEN_PARAM = "abrir";

export type QuickActionId = "inventario" | "prospecto" | "compartir";

const ACTIONS: { id: QuickActionId; module: string; open: string }[] = [
  { id: "inventario", module: "/catalog", open: "agregar" },
  { id: "prospecto", module: "/prospectos", open: "agregar" },
  { id: "compartir", module: "/catalog", open: "compartir" },
];

/**
 * Accesos que esta cuenta puede usar: los de los módulos que ve en su menú.
 * Un asesor solo comparte el inventario si administración ya encendió la página,
 * igual que el botón «Compartir inventario».
 */
export function quickActionsFor({ role, navPreferences, agenda, landingEnabled }: {
  role: string;
  navPreferences: NavPreferences;
  agenda: boolean;
  landingEnabled: boolean;
}): { id: QuickActionId; href: string }[] {
  const modules = new Set(navItemsFor({ agenda }, navPreferences, role).map((item) => item.href));
  const canShare = role === "owner" || role === "admin" || landingEnabled;
  return ACTIONS
    .filter((action) => modules.has(action.module) && (action.id !== "compartir" || canShare))
    .map(({ id, module, open }) => ({ id, href: `${module}?${OPEN_PARAM}=${open}` }));
}

/** ¿Se llegó por la puerta de entrada? Un enlace a otra pantalla (un aviso, una ficha) no lo es. */
export function isFrontDoor({ pathname, search, hash }: { pathname: string; search: string; hash: string }): boolean {
  return (pathname === "/dashboard" || pathname === "/inicio") && !search && !hash;
}

/** Al iniciar sesión se vuelve a ofrecer, aunque la pestaña sea la misma. */
export function resetQuickStart(): void {
  try {
    window.sessionStorage.removeItem(QUICK_START_KEY);
  } catch {
    // Sin almacenamiento la ventana no se ofrece: no hay nada que olvidar.
  }
}
