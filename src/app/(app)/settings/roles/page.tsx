import { ClientBusinessesCard } from "@/components/settings/client-businesses-card";
import { RolesPermissionsClient } from "@/components/settings/roles-permissions-client";
import { TeamClient } from "@/components/settings/team-client";
import { getSessionOrNull } from "@/lib/auth/session";
import { isInstanceOwner } from "@/server/auth/on-signup";

export const dynamic = "force-dynamic";

export default async function RolesSettingsPage() {
  const session = await getSessionOrNull();
  const canProvision =
    !!session && session.role === "owner" && (await isInstanceOwner(session.userId));

  return (
    <div data-module="roles-y-permisos" className="space-y-6">
      <RolesPermissionsClient />
      <TeamClient />
      {canProvision ? <ClientBusinessesCard /> : null}
    </div>
  );
}
