import Link from "next/link";
import { ClientBusinessesCard } from "@/components/settings/client-businesses-card";
import { RolesPermissionsClient } from "@/components/settings/roles-permissions-client";
import { TeamClient } from "@/components/settings/team-client";
import { getSessionOrNull } from "@/lib/auth/session";
import { canManageTeam } from "@/lib/auth/team-roles";
import { isInstanceOwner } from "@/server/auth/on-signup";
import { featureOn } from "@/server/features";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function RolesSettingsPage() {
  const session = await getSessionOrNull();
  if (!session || !canManageTeam(session.role)) notFound();
  const canProvision =
    session.role === "owner" && (await isInstanceOwner(session.userId));

  return (
    <div data-module="roles-y-permisos" className="space-y-6">
      <RolesPermissionsClient />
      <TeamClient />
      {canProvision ? (
        <>
          {/* Con el Panel SaaS, los negocios se crean y administran allá. */}
          {!featureOn("saas") && <ClientBusinessesCard />}
          <Link href="/settings/performance" className="inline-flex rounded-lg border px-4 py-2 text-sm font-medium hover:bg-accent">
            Abrir panel de rendimiento y recursos
          </Link>
        </>
      ) : null}
    </div>
  );
}
