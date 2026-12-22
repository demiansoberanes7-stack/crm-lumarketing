"use client";

import { RolesAdminView } from "./modules/RolesAdminView";
import { InmobiliariaBanner } from "./inmobiliaria-banner";
import { InmobiliariaProvider, useInmobiliaria } from "./inmobiliaria-context";

function RolesClientInner() {
  const {
    activeAdvisorId,
    rolePermissions,
    permissionsPersisted,
    permissionsLoading,
    permissionsError,
    permissionsSaving,
    roleSavingUserId,
    canEditPermissions,
    canAssignRoles,
    advisors,
    onTogglePermission,
    onAssignUserRole,
    onToggleMemberSuspension,
    onResetPermissions,
  } = useInmobiliaria();

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <InmobiliariaBanner />
      <RolesAdminView
        rolePermissions={rolePermissions}
        advisors={advisors}
        currentUserId={activeAdvisorId}
        permissionsPersisted={permissionsPersisted}
        permissionsLoading={permissionsLoading}
        permissionsError={permissionsError}
        permissionsSaving={permissionsSaving}
        roleSavingUserId={roleSavingUserId}
        canEditPermissions={canEditPermissions}
        canAssignRoles={canAssignRoles}
        onTogglePermission={onTogglePermission}
        onAssignUserRole={onAssignUserRole}
        onToggleMemberSuspension={onToggleMemberSuspension}
        onResetPermissions={onResetPermissions}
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
