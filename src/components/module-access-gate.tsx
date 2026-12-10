"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { navItemForPath, roleCanSee, type NavPreferences } from "@/config/nav";

/** Bloquea el contenido de un módulo restringido aunque se escriba la URL. */
export function ModuleAccessGate({
  role,
  navPreferences,
  children,
}: {
  role: string;
  navPreferences: NavPreferences;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const navModule = navItemForPath(pathname);
  const visibility = navModule && navModule.href !== "/settings"
    ? navPreferences.roleVisibility[navModule.href]
    : undefined;
  if (!navModule || roleCanSee(role, visibility)) return <>{children}</>;
  const destinatarios = visibility === "admin" ? "administradores" : "miembros";
  return (
    <section className="mx-auto flex h-full max-w-lg flex-col items-center justify-center gap-3 px-6 text-center">
      <h1 className="text-lg font-semibold">Módulo no disponible para tu rol</h1>
      <p className="text-sm text-text-2">
        «{navModule.label}» está configurado para verse solo en {destinatarios}. Pide a
        el propietario que cambie su visibilidad en Ajustes → Módulos del panel.
      </p>
      <Link href="/inicio" className="rounded-md border border-border px-4 py-2 text-sm font-semibold hover:bg-accent">
        Ir al inicio
      </Link>
    </section>
  );
}
