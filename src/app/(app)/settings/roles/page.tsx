import { RolesPermissionsClient } from "@/components/settings/roles-permissions-client";
import { TeamClient } from "@/components/settings/team-client";

export const dynamic = "force-dynamic";

export default function RolesSettingsPage() {
  return (
    <div data-module="roles-y-permisos">
      <RolesPermissionsClient />
      <TeamClient />
    </div>
  );
}
