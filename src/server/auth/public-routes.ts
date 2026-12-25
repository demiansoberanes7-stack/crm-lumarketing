/**
 * Rutas de Better Auth que se atienden desde fuera.
 *
 * La librería publica todas las suyas y las del plugin de organizaciones
 * (borrar el negocio, cambiar roles, listar miembros…), que no pasan por los
 * permisos, las confirmaciones ni la auditoría del CRM. Aquí solo entra lo que
 * usan las pantallas de acceso; lo demás tiene su propia ruta en `/api`. Al
 * activar un plugin nuevo hay que agregar sus rutas a propósito.
 */
const PUBLIC_AUTH_ROUTES = new Set([
  "/sign-in/email",
  "/sign-up/email",
  "/sign-out",
  "/get-session",
  "/request-password-reset",
  "/reset-password",
  "/verify-email",
  "/send-verification-email",
  "/error",
  "/ok",
]);

const PREFIX = "/api/auth";
/** Enlace del correo: `/reset-password/<token>`. */
const RESET_LINK = /^\/reset-password\/[A-Za-z0-9_-]+$/;

export function isPublicAuthRoute(url: string): boolean {
  const { pathname } = new URL(url);
  if (!pathname.startsWith(`${PREFIX}/`)) return false;
  const path = pathname.slice(PREFIX.length);
  return PUBLIC_AUTH_ROUTES.has(path) || RESET_LINK.test(path);
}
