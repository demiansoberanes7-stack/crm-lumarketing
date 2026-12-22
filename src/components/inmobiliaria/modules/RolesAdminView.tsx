import React, { useState } from 'react';
import { Check, Lock, ShieldCheck, UserCog } from 'lucide-react';
import type {
  Advisor,
  ModuleId,
  PermissionAction,
  RoleId,
  RolePermissionsMatrix,
} from '@/types/crm';
import { MODULE_METADATA, ROLE_DEFINITIONS } from '@/lib/crm/mockData';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';

export interface RolesAdminViewProps {
  advisors: Advisor[];
  currentUserId: string;
  rolePermissions: RolePermissionsMatrix;
  permissionsPersisted: boolean;
  permissionsLoading: boolean;
  permissionsError: string | null;
  permissionsSaving: boolean;
  roleSavingUserId: string | null;
  canEditPermissions: boolean;
  canAssignRoles: boolean;
  onAssignUserRole: (advisorId: string, newRole: RoleId) => Promise<void>;
  onToggleMemberSuspension: (advisorId: string, suspended: boolean, reason: string) => Promise<void>;
  onTogglePermission: (role: RoleId, module: ModuleId, action: PermissionAction) => Promise<void>;
  onResetPermissions: () => Promise<void>;
}

const ACTIONS: { id: PermissionAction; label: string }[] = [
  { id: 'view', label: 'Ver' },
  { id: 'create', label: 'Crear' },
  { id: 'edit', label: 'Editar' },
  { id: 'delete', label: 'Eliminar' },
  { id: 'assign', label: 'Asignar' },
];

const MODULE_LIST: ModuleId[] = [
  'dashboard',
  'propiedades',
  'prospectos',
  'agenda',
  'rentas',
  'expedientes',
  'mensajeria',
  'reportes',
  'roles',
  'configuracion',
];

export const RolesAdminView: React.FC<RolesAdminViewProps> = ({
  advisors,
  currentUserId,
  rolePermissions,
  permissionsPersisted,
  permissionsLoading,
  permissionsError,
  permissionsSaving,
  roleSavingUserId,
  canEditPermissions,
  canAssignRoles,
  onAssignUserRole,
  onToggleMemberSuspension,
  onTogglePermission,
  onResetPermissions,
}) => {
  const [selectedRoleTab, setSelectedRoleTab] = useState<RoleId>('asesor');
  const [statusTarget, setStatusTarget] = useState<Advisor | null>(null);
  const [statusReason, setStatusReason] = useState('');
  const [statusError, setStatusError] = useState<string | null>(null);
  const matrixLocked = permissionsLoading || !permissionsPersisted || !canEditPermissions || permissionsSaving;

  return (
    <div className="space-y-6">
      {permissionsLoading && (
        <div role="status" className="rounded-xl border border-info-soft bg-info-tint px-4 py-3 text-sm text-info-text">
          Cargando la matriz de permisos de la organización…
        </div>
      )}
      {permissionsError && (
        <div role="alert" className="rounded-xl border border-danger-soft bg-danger-tint px-4 py-3 text-sm text-danger-text">
          No se pudo cargar la matriz: {permissionsError}. Los controles permanecen bloqueados para no simular cambios.
        </div>
      )}
      {!permissionsLoading && !permissionsError && !permissionsPersisted && (
        <div role="status" className="rounded-xl border border-warning-soft bg-warning-tint px-4 py-3 text-sm text-warning-text">
          La migración <code>0108_rbac_organizacion</code> aún no está aplicada. Se muestran los permisos por defecto, pero la edición está deshabilitada hasta aplicarla.
        </div>
      )}
      {!permissionsLoading && permissionsPersisted && !canEditPermissions && (
        <div role="status" className="rounded-xl border border-border bg-subtle px-4 py-3 text-sm text-text-2">
          Puedes consultar la matriz, pero tu rol no tiene permiso para editarla.
        </div>
      )}

      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {ROLE_DEFINITIONS.map((roleDef) => {
          const membersCount = advisors.filter((a) => a.role === roleDef.id).length;
          const visibleModsCount = MODULE_LIST.filter(
            (m) => rolePermissions[roleDef.id][m]?.view,
          ).length;

          return (
            <div key={roleDef.id} className="ui-panel p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-tint text-primary-text">
                    <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base font-bold text-foreground">
                      {roleDef.name}
                    </h2>
                    <span className="text-xs font-medium text-text-3">
                      {roleDef.scopeLabel} · {membersCount} usuarios · {visibleModsCount} módulos visibles
                    </span>
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={selectedRoleTab === roleDef.id ? 'default' : 'outline'}
                  aria-pressed={selectedRoleTab === roleDef.id}
                  onClick={() => setSelectedRoleTab(roleDef.id)}
                  className="min-h-11 self-start"
                >
                  Configurar permisos
                </Button>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-text-2">
                {roleDef.description}
              </p>
            </div>
          );
        })}
      </section>

      <section className="ui-panel p-4 sm:p-5">
        <div className="mb-4">
          <h3 className="flex items-center gap-2 text-base font-semibold text-foreground">
            <UserCog className="h-5 w-5 shrink-0 text-primary-text" aria-hidden="true" />
            <span>Asignación de roles por integrante</span>
          </h3>
          <p className="text-xs text-text-3">
            El propietario conserva el control del negocio. No puedes cambiar tu propio rol ni el del propietario.
          </p>
        </div>

        {advisors.length === 0 && !permissionsLoading ? (
          <p className="ui-empty px-3 py-6 text-sm text-text-3">
            No hay integrantes para mostrar.
          </p>
        ) : (
          <div className="ui-table-shell">
            <table className="w-full min-w-[720px] border-collapse text-left text-sm">
              <thead className="bg-subtle">
                <tr className="border-b border-border text-xs font-semibold text-text-3">
                  <th scope="col" className="px-4 py-3">Integrante</th>
                  <th scope="col" className="px-4 py-3">Correo</th>
                  <th scope="col" className="px-4 py-3">Rol asignado</th>
                  <th scope="col" className="px-4 py-3">Membresía</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {advisors.map((member) => {
                  const protectedMember = member.isOwner || member.id === currentUserId;
                  const disabled = !canAssignRoles || protectedMember || roleSavingUserId !== null;
                  return (
                    <tr key={member.id} className="hover:bg-subtle">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <span
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold text-overlay-foreground"
                            style={{ backgroundColor: member.avatarColor }}
                          >
                            {member.avatarInitials}
                          </span>
                          <p className="text-xs font-semibold text-foreground">
                            {member.name}{member.id === currentUserId ? ' (tú)' : ''}
                          </p>
                        </div>
                      </td>
                      <td className="break-words px-4 py-3 text-xs text-text-2">
                        {member.email}
                      </td>
                      <td className="px-4 py-3">
                        <select
                          aria-label={`Rol de ${member.name}`}
                          value={member.role}
                          disabled={disabled}
                          onChange={(e) => {
                            void onAssignUserRole(member.id, e.target.value as RoleId).catch(() => undefined);
                          }}
                          className="ui-control h-11 w-full min-w-[180px] text-xs font-semibold disabled:opacity-60"
                        >
                          {member.isOwner && <option value="owner">Propietario</option>}
                          <option value="administrador">Administrador</option>
                          <option value="asesor">Asesor Inmobiliario</option>
                        </select>
                        {roleSavingUserId === member.id && (
                          <span role="status" className="ml-2 text-[11px] text-text-3">Guardando…</span>
                        )}
                        {protectedMember && (
                          <p className="mt-1 text-[11px] text-text-3">
                            {member.isOwner ? 'Rol protegido del propietario' : 'No puedes cambiar tu propio rol'}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={member.isOwner ? 'info' : member.active ? 'success' : 'destructive'}>
                            {member.isOwner ? 'Propietario' : member.active ? 'Miembro activo' : 'Suspendido'}
                          </Badge>
                          {!protectedMember && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={!canAssignRoles || roleSavingUserId !== null}
                              onClick={() => {
                                setStatusTarget(member);
                                setStatusReason('');
                                setStatusError(null);
                              }}
                              className="min-h-11"
                            >
                              {member.active ? 'Suspender' : 'Reactivar'}
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="ui-panel p-4 sm:p-5">
        <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h3 className="text-base font-semibold text-foreground">
              Matriz de permisos del rol:{' '}
              <span className="text-primary-text">
                {selectedRoleTab === 'administrador' ? 'Administrador' : 'Asesor Inmobiliario'}
              </span>
            </h3>
            <p className="text-xs text-text-3">
              Cada cambio se guarda en PostgreSQL y se registra en la bitácora. Ocultar un módulo desactiva todas sus acciones.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={matrixLocked}
            onClick={() => {
              void onResetPermissions().catch(() => undefined);
            }}
            className="min-h-11 w-full shrink-0 sm:w-auto"
          >
            {permissionsSaving ? 'Guardando…' : 'Restaurar valores por defecto'}
          </Button>
        </div>

        <div className="ui-table-shell">
          <table className="w-full min-w-[680px] border-collapse text-left text-sm">
            <thead className="bg-subtle">
              <tr className="border-b border-border text-xs font-semibold text-text-3">
                <th scope="col" className="px-4 py-3">Módulo del sistema</th>
                {ACTIONS.map((act) => (
                  <th scope="col" key={act.id} className="px-4 py-3 text-center">
                    {act.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {MODULE_LIST.map((mod) => {
                const modPerms = rolePermissions[selectedRoleTab][mod];
                const isProtectedAdminRoles =
                  selectedRoleTab === 'administrador' && mod === 'roles';

                return (
                  <tr key={mod} className="hover:bg-subtle">
                    <td className="px-4 py-3">
                      <p className="text-xs font-semibold text-foreground">
                        {MODULE_METADATA[mod].label}
                      </p>
                      <p className="text-[11px] text-text-3">
                        {MODULE_METADATA[mod].description}
                      </p>
                    </td>
                    {ACTIONS.map((act) => {
                      const enabled = modPerms?.[act.id] ?? false;
                      const locked = isProtectedAdminRoles && act.id === 'view';
                      return (
                        <td key={act.id} className="px-3 py-2 text-center">
                          <button
                            type="button"
                            disabled={matrixLocked || locked}
                            aria-label={`${act.label} en ${MODULE_METADATA[mod].label} para ${selectedRoleTab}`}
                            aria-pressed={enabled}
                            onClick={() => {
                              void onTogglePermission(selectedRoleTab, mod, act.id).catch(() => undefined);
                            }}
                            className={`inline-flex h-11 w-11 items-center justify-center rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card ${
                              locked || matrixLocked
                                ? 'cursor-not-allowed border-border bg-panel text-text-4'
                                : enabled
                                  ? 'border-primary bg-primary text-primary-foreground hover:border-primary-hover hover:bg-primary-hover'
                                  : 'border-border-strong bg-card text-transparent hover:border-primary hover:bg-primary-tint'
                            }`}
                          >
                            {locked ? (
                              <Lock className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Check className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {statusTarget && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-overlay p-4">
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="member-status-title"
            className="my-auto max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-xl border border-border bg-card p-5 text-card-foreground shadow-pop"
            onSubmit={(event) => {
              event.preventDefault();
              const suspended = statusTarget.active;
              void onToggleMemberSuspension(statusTarget.id, suspended, statusReason)
                .then(() => {
                  setStatusTarget(null);
                  setStatusReason('');
                  setStatusError(null);
                })
                .catch((error: unknown) => {
                  setStatusError(error instanceof Error ? error.message : 'No se pudo cambiar el estado.');
                });
            }}
          >
            <h3 id="member-status-title" className="text-base font-bold text-foreground">
              {statusTarget.active ? 'Suspender membresía' : 'Reactivar membresía'}
            </h3>
            <p className="mt-2 text-sm text-text-2">
              {statusTarget.active
                ? `Se revocarán las sesiones de ${statusTarget.name} en esta organización. La cuenta y otros negocios no se modifican.`
                : `${statusTarget.name} podrá volver a iniciar sesión en esta organización.`}
            </p>
            {statusTarget.active && (
              <label className="mt-4 block text-xs font-semibold text-text-2">
                Motivo de la suspensión
                <Textarea
                  value={statusReason}
                  onChange={(event) => setStatusReason(event.target.value)}
                  required
                  maxLength={500}
                  rows={3}
                  className="mt-1.5 text-sm font-normal"
                  placeholder="Ej. Solicitud del responsable o cierre de acceso"
                />
              </label>
            )}
            {statusError && (
              <p role="alert" className="mt-3 rounded-lg border border-danger-soft bg-danger-tint px-3 py-2 text-xs text-danger-text">
                {statusError}
              </p>
            )}
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={roleSavingUserId !== null}
                onClick={() => setStatusTarget(null)}
                className="min-h-11 w-full sm:w-auto"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={roleSavingUserId !== null || (statusTarget.active && !statusReason.trim())}
                className="min-h-11 w-full sm:w-auto"
              >
                {roleSavingUserId === statusTarget.id
                  ? 'Guardando…'
                  : statusTarget.active ? 'Confirmar suspensión' : 'Reactivar membresía'}
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
