import Link from "next/link";
import { notFound } from "next/navigation";
import { GoogleAppSetup } from "@/components/settings/google-app-setup";
import { GoogleCalendarCard } from "@/components/settings/google-calendar-card";
import { GoogleOAuthBanner } from "@/components/settings/google-oauth-banner";
import { googleOAuthMessage } from "@/lib/agenda-oauth";
import { requireSession } from "@/lib/auth/session";
import { agendaEnabled } from "@/server/agenda/flag";
import { getInstanceGoogleApp } from "@/server/agenda/google-app";
import { googleOAuthRedirectUri } from "@/server/agenda/google-oauth";
import { isInstanceOwner } from "@/server/auth/on-signup";

export const dynamic = "force-dynamic";

/**
 * 015 · B2 — Google Calendar: un botón por calendario.
 *
 *  · **El del negocio** (solo del dueño): recibe las citas de los clientes.
 *  · **El de cada persona** (todos los roles): sus Pendientes y sus tareas.
 *
 * La app de Google la registra una sola vez quien opera la instancia; mientras
 * falte, su formulario va primero, y después queda plegado al final.
 *
 * El resultado de Google se pinta aquí porque hay fallos que se producen antes
 * de saber de qué calendario iban.
 */
export default async function GoogleCalendarSettingsPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<{ connected?: string; error?: string; scope?: string }>;
}>) {
  if (!agendaEnabled()) notFound();
  const [session, params] = await Promise.all([requireSession(), searchParams]);
  const owner = session.role === "owner";
  const banner = googleOAuthMessage(params);
  const operator = owner && (await isInstanceOwner(session.userId));
  const clientId = operator ? ((await getInstanceGoogleApp())?.clientId ?? null) : null;
  // La clave rehace las tarjetas al guardar la app: así aparece el botón.
  const appKey = clientId ?? "sin-app";
  const setup = operator && (
    <GoogleAppSetup key="setup" clientId={clientId} redirectUri={googleOAuthRedirectUri()} />
  );

  return (
    <div className="max-w-2xl space-y-5">
      {banner && <GoogleOAuthBanner kind={banner.kind} text={banner.text} />}

      {!clientId && setup}

      {owner ? (
        <>
          <GoogleCalendarCard key={`business-${appKey}`} scope="business" />
          <p className="text-sm text-text-2">
            Para que cada cita lleve su enlace de Meet, elige Google Calendar + Meet en{" "}
            <Link href="/settings/calendar" className="text-brand-text underline">
              Agenda
            </Link>
            {" "}y guarda.
          </p>
        </>
      ) : (
        <p className="text-sm text-text-2">
          El calendario de la empresa, al que llegan las citas de los clientes, lo conecta quien
          tiene la cuenta. Aquí solo enlazas el tuyo, para tus tareas.
        </p>
      )}

      <GoogleCalendarCard key={`personal-${appKey}`} scope="personal" />

      {clientId && setup}
    </div>
  );
}
