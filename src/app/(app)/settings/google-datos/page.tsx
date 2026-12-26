import { notFound } from "next/navigation";
import { GoogleAppSetup } from "@/components/settings/google-app-setup";
import { GoogleServices } from "@/components/settings/google-services";
import { requireSession } from "@/lib/auth/session";
import { GOOGLE_FAILURES } from "@/lib/google-services";
import { getInstanceGoogleApp, resolveGoogleApp } from "@/server/agenda/google-app";
import { googleOAuthRedirectUri } from "@/server/agenda/google-oauth";
import { isInstanceOwner } from "@/server/auth/on-signup";

export const dynamic = "force-dynamic";

const RESULTS: Record<string, string> = { ...GOOGLE_FAILURES, needs_reauth: "Google no entregó un permiso que se pueda renovar. Intenta conectar otra vez.", cancelado: "Cancelaste el permiso en Google. No se conectó nada.", vencido: "Ese intento venció o empezó en otra sesión. Vuelve a tocar Conectar." };

export default async function GoogleDataPage({ searchParams }: { searchParams: Promise<{ resultado?: string }> }) {
  const [session, { resultado }] = await Promise.all([requireSession(), searchParams]);
  if (session.role !== "owner") notFound();
  const [app, operator] = await Promise.all([resolveGoogleApp(session.organizationId), isInstanceOwner(session.userId)]);
  const own = operator ? await getInstanceGoogleApp() : null;
  return (
    <div className="max-w-3xl space-y-5">
      {!app && (operator ? <GoogleAppSetup clientId={null} redirectUri={googleOAuthRedirectUri()} /> : null)}
      <GoogleServices ready={Boolean(app)} result={resultado === "ok" ? { ok: true, text: "Cuenta conectada. Ahora elige qué quieres ver." } : resultado ? { ok: false, text: RESULTS[resultado] ?? RESULTS.vencido! } : null} />
      {own && <GoogleAppSetup clientId={own.clientId} redirectUri={googleOAuthRedirectUri()} />}
    </div>
  );
}
