"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ADVISOR_SETTINGS_MODULES, navItemForPath, roleCanOpen, roleCanSee, type NavPreferences } from "@/config/nav";

/** Bloquea el contenido de un módulo restringido aunque se escriba la URL. */
export function ModuleAccessGate({
  role,
  navPreferences,
  agenda,
  children,
}: {
  role: string;
  navPreferences: NavPreferences;
  agenda: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const navModule = navItemForPath(pathname);
  const settingsModule = ADVISOR_SETTINGS_MODULES.find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`));
  const privileged = role === "owner" || role === "admin";
  const settingsEnabled = settingsModule && !privileged
    ? (!settingsModule.agendaOnly || agenda) &&
      !navPreferences.hidden.includes(settingsModule.href) &&
      roleCanSee(role, navPreferences.roleVisibility[settingsModule.href] ?? "admin")
    : true;
  if (settingsEnabled && !roleCanOpen(role, pathname, navPreferences, agenda)) {
    return (
      <section className="mx-auto flex h-full max-w-lg flex-col items-center justify-center gap-3 px-6 text-center">
        <h1 className="text-lg font-semibold">Pantalla no disponible para tu rol</h1>
        <p className="text-sm text-text-2">Esta pantalla la administra el propietario o un administrador del negocio.</p>
        <Link href="/inicio" className="rounded-md border border-border px-4 py-2 text-sm font-semibold hover:bg-accent">
          Ir al inicio
        </Link>
      </section>
    );
  }
  const visibility = navModule && navModule.href !== "/settings"
    ? navPreferences.roleVisibility[navModule.href]
    : undefined;
  if ((!navModule || roleCanSee(role, visibility)) && settingsEnabled) return <>{children}</>;
  const restrictedModule = settingsModule?.label ?? navModule?.label ?? "este módulo";
  const restrictedVisibility = settingsModule
    ? navPreferences.roleVisibility[settingsModule.href] ?? "admin"
    : visibility;
  const destinatarios = restrictedVisibility === "admin" ? "administradores" : restrictedVisibility === "member" ? "asesores" : "usuarios autorizados";
  return (
    <section className="mx-auto flex h-full max-w-lg flex-col items-center justify-center gap-3 px-6 text-center">
      <h1 className="text-lg font-semibold">Módulo no disponible para tu rol</h1>
      <p className="text-sm text-text-2">
         «{restrictedModule}» está habilitado solo para {destinatarios}. Pide al
         propietario que cambie su visibilidad en Ajustes → Módulos del panel.
      </p>
      <Link href="/inicio" className="rounded-md border border-border px-4 py-2 text-sm font-semibold hover:bg-accent">
        Ir al inicio
      </Link>
    </section>
  );
}
