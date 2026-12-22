import type { RoleId, RolePermissionsMatrix } from "@/types/crm";
import { apiRequest } from "@/lib/crm/property-api";

export type RolePermissionsSnapshot = {
  matrix: RolePermissionsMatrix;
  persisted: boolean;
  updatedAt: string | null;
};

export type AssignRoleResult = {
  ok: true;
  changed: boolean;
  role: RoleId;
};

export type MemberStatusResult = {
  ok: true;
  changed: boolean;
  suspended: boolean;
};

export function loadRolePermissions(): Promise<RolePermissionsSnapshot> {
  return apiRequest<RolePermissionsSnapshot>("/api/settings/roles");
}

export function saveRolePermissions(
  matrix: RolePermissionsMatrix,
): Promise<RolePermissionsSnapshot> {
  return apiRequest<RolePermissionsSnapshot>("/api/settings/roles", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(matrix),
  });
}

export function resetRolePermissions(role?: RoleId): Promise<RolePermissionsSnapshot> {
  return apiRequest<RolePermissionsSnapshot>("/api/settings/roles", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(role ? { role } : {}),
  });
}

export function assignMemberRole(
  userId: string,
  role: RoleId,
): Promise<AssignRoleResult> {
  return apiRequest<AssignRoleResult>(
    `/api/members/${encodeURIComponent(userId)}/role`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role }),
    },
  );
}

export function setMemberSuspension(
  userId: string,
  suspended: boolean,
  reason: string,
): Promise<MemberStatusResult> {
  return apiRequest<MemberStatusResult>(
    `/api/members/${encodeURIComponent(userId)}/status`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ suspended, reason }),
    },
  );
}
