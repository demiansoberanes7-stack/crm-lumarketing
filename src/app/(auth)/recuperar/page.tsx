import { authMailConfigured } from "@/lib/auth";
import { RecoverForm } from "./recover-form";

export const dynamic = "force-dynamic";

/**
 * Recuperar el acceso. Con el buzón de la instancia configurado (`AUTH_SMTP_*`)
 * se manda un enlace; sin él, el camino es Ajustes → Equipo, y se dice.
 */
export default async function RecoverPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; error?: string }>;
}) {
  const { token, error } = await searchParams;
  return <RecoverForm mail={authMailConfigured()} token={token} expired={Boolean(error)} />;
}
