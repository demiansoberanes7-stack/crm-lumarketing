"use client";

import React from "react";
import { RolesAdminView } from "./modules/RolesAdminView";
import { InmobiliariaBanner } from "./inmobiliaria-banner";
import { InmobiliariaProvider, useInmobiliaria } from "./inmobiliaria-context";

function RolesClientInner() {
  const {
    rolePermissions,
    advisors,
    onTogglePermission,
    onAssignUserRole,
    onResetDemo,
  } = useInmobiliaria();

  const handleToggleUserActive = (_advisorId: string) => {
    // Implementación client-side de alternar estado activo
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <InmobiliariaBanner />
      <RolesAdminView
        rolePermissions={rolePermissions}
        advisors={advisors}
        onTogglePermission={onTogglePermission}
        onAssignUserRole={onAssignUserRole}
        onToggleUserActive={handleToggleUserActive}
        onResetPermissions={onResetDemo}
      />
    </div>
  );
}

export function RolesClient() {
  return (
    <InmobiliariaProvider>
      <RolesClientInner />
    </InmobiliariaProvider>
  );
}
