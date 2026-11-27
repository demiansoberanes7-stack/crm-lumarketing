import { PageHeader } from "@/components/page-header";
import { RolesClient } from "@/components/inmobiliaria/roles-client";

export const dynamic = "force-dynamic";

export default function RolesSettingsPage() {
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        module="Configuración · Seguridad"
        title="Roles y Permisos (RBAC)"
        description="Matriz de privilegios para Administradores y Asesores por módulo de negocio."
      />
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <RolesClient />
      </div>
    </div>
  );
}

