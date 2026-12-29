import { cache } from "react";
import { headers } from "next/headers";
import { getAuth } from "@/lib/auth";
import { isSuspended } from "@/server/saas/access";
import { isInstanceOwner, resolveMembership, resolveMembershipBySessionToken, resolveOperatorVisit } from "@/server/auth/on-signup";

export type SessionContext = {
  userId: string;
  organizationId: string;
  role: string;
  /** Nombre del negocio ajeno en el que está trabajando quien opera la instancia. */
  visiting?: string;
};

export class UnauthorizedError extends Error {
  constructor(message = "No autenticado") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

/** El negocio está suspendido (panel SaaS). Para quien no lo distingue, es no tener sesión. */
export class SuspendedError extends UnauthorizedError {
  constructor() {
    super("Este negocio está suspendido. Comunícate con quien te da el servicio.");
    this.name = "SuspendedError";
  }
}

const readings = new WeakMap<object, ReturnType<typeof fetchSession>>();
const fetchSession = async (requestHeaders: Awaited<ReturnType<typeof headers>>) => getAuth().api.getSession({ headers: requestHeaders });

/**
 * Una sola lectura de sesión por petición, la pida quien la pida. `cache` de
 * React solo recuerda al pintar pantallas: en las rutas de API cada llamada
 * volvía a consultar la sesión y el usuario. Next entrega el mismo objeto de
 * cabeceras durante toda la petición, así que ese es el testigo.
 */
const readSession = cache(async () => {
  const requestHeaders = await headers();
  const known = readings.get(requestHeaders);
  if (known) return known;
  const reading = fetchSession(requestHeaders);
  readings.set(requestHeaders, reading);
  // Una falla de la base no se recuerda.
  reading.catch(() => readings.delete(requestHeaders));
  return reading;
});

/** Para no cerrar la sesión de quien está mirando la lista. */
export const currentSessionId = async (): Promise<string | null> => (await readSession())?.session.id ?? null;

/**
 * Token de la cookie de sesión, SIN validar: solo sirve para adelantar la
 * consulta de membresía mientras Better Auth valida firma y vigencia.
 */
async function unverifiedSessionToken(): Promise<string | null> {
  try {
    const { authCookies } = await getAuth().$context;
    const name = authCookies.sessionToken.name;
    for (const part of ((await headers()).get("cookie") ?? "").split(";")) {
      const at = part.indexOf("=");
      if (at < 0 || part.slice(0, at).trim() !== name) continue;
      const value = decodeURIComponent(part.slice(at + 1).trim());
      const dot = value.lastIndexOf(".");
      return dot > 0 ? value.slice(0, dot) : null;
    }
  } catch {
    // Sin token adelantado se resuelve la membresía después, como siempre.
  }
  return null;
}

/**
 * Sesión + organización activa para route handlers y server components.
 * Lanza UnauthorizedError si no hay sesión u organización.
 *
 * `cache` la deduplica por petición: varias llamadas del mismo request
 * comparten una sola lectura de sesión + membresía.
 */
export const requireSession = cache(async (): Promise<SessionContext> => {
  // La membresía se pide a la vez que la sesión para ahorrar un viaje a la BD.
  // Solo se usa si Better Auth da la sesión por buena y es del mismo usuario.
  const [session, early] = await Promise.all([
    readSession(),
    unverifiedSessionToken()
      .then((token) => (token ? resolveMembershipBySessionToken(token) : null))
      .catch(() => null),
    // Deja lista la lista de negocios suspendidos sin costar otro viaje después.
    isSuspended(""),
  ]);
  if (!session) throw new UnauthorizedError();
  // La sesión puede crearse antes de que la membresía exista (registro
  // inicial) — la membresía en BD es la fuente de verdad de org + rol.
  // Better Auth conserva la organización activa en la sesión. Respetarla es
  // imprescindible cuando el mismo usuario pertenece a varios negocios;
  // la primera membresía solo sirve para sesiones antiguas sin ese campo.
  const activeOrganizationId = (session.session as typeof session.session & { activeOrganizationId?: string | null } | undefined)?.activeOrganizationId;
  const usable = early?.userId === session.user.id && (!activeOrganizationId || early.organizationId === activeOrganizationId);
  let membership = (usable ? early : null)
    ?? await resolveMembership(session.user.id, activeOrganizationId);
  if (!membership && activeOrganizationId) {
    const visit = await resolveOperatorVisit(session.user.id, activeOrganizationId);
    if (visit) return { userId: session.user.id, organizationId: visit.organizationId, role: visit.role, visiting: visit.organizationName };
  }
  membership ??= await resolveMembership(session.user.id);
  if (!membership) {
    throw new UnauthorizedError("Sesión sin organización activa");
  }
  // Quien opera la instancia sí entra: tiene que poder revisar y reactivar.
  if (await isSuspended(membership.organizationId) && !(await isInstanceOwner(session.user.id))) throw new SuspendedError();
  return {
    userId: session.user.id,
    organizationId: membership.organizationId,
    role: membership.role,
  };
});

/** Igual que requireSession pero devuelve null en vez de lanzar. */
export const getSessionOrNull = cache(async (): Promise<SessionContext | null> => {
  try {
    return await requireSession();
  } catch {
    return null;
  }
});

/** ¿Hay sesión, pero su negocio está suspendido? Decide entre `/login` y `/suspendido`. */
export const isSessionSuspended = cache(async (): Promise<boolean> => {
  try {
    await requireSession();
    return false;
  } catch (error) {
    return error instanceof SuspendedError;
  }
});

/**
 * Usuario de la sesión para el cascarón y las pantallas que lo saludan.
 *
 * `cache` de React lo memoriza por petición: el layout y una página que lo
 * necesiten comparten una sola lectura de sesión en vez de una por componente.
 */
export const getViewer = cache(async () => {
  const session = await readSession();
  return session?.user ?? null;
});

/**
 * Sesión válida que todavía no pertenece a ningún negocio.
 *
 * Pasa en el alta pública de un cliente (crea el usuario; la organización se
 * crea en el paso siguiente) y si se borra la última membresía. Sin esta
 * distinción el usuario autenticado rebotaba `/login → /inbox → /login` para
 * siempre, porque `requireSession()` trata "sin org" igual que "sin sesión".
 */
export const getOrphanSession = cache(
  async (): Promise<{ userId: string; userName: string } | null> => {
    const session = await readSession();
    if (!session) return null;
    if (await resolveMembership(session.user.id)) return null;
    return { userId: session.user.id, userName: session.user.name };
  }
);
