import { ContratosClient } from "@/components/contratos/contratos-client";
import { requireSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function ContratosPage() {
  const session = await requireSession();
  return <ContratosClient organizationId={session.organizationId} />;
}
