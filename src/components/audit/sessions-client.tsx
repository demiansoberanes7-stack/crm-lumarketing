"use client";

import { useCallback, useEffect, useState } from "react";
import { DataFields } from "@/components/ui/data-fields";
import Link from "next/link";
import { Laptop, Smartphone } from "lucide-react";
import { LoadError } from "@/components/load-error";
import { request, when } from "@/components/notifications/api";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm";
import { teamRoleLabel } from "@/lib/auth/team-roles";
import { Loading } from "@/components/ui/loading";

type OpenSession = {
  id: string; userId: string; name: string; role: string; browser: string; system: string; ip: string | null;
  startedAt: string; lastSeenAt: string; current: boolean; canClose: boolean; unusual: boolean;
};
const API = "/api/settings/sessions";

/** Equipos con la cuenta abierta. Cerrar una la saca del CRM en su siguiente clic. */
export function SessionsClient() {
  const [sessions, setSessions] = useState<OpenSession[] | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const result = await request<{ sessions: OpenSession[] }>(API);
    if (result.ok) { setSessions(result.data.sessions); setError(""); } else setError(result.message);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function close(body: { sessionId: string } | { userId: string }, title: string, done: string) {
    if (!(await confirmAction({ title, description: "Tendrá que volver a entrar con su contraseña. Lo que no haya guardado se pierde.", confirmLabel: "Cerrar sesión", tone: "danger" }))) return;
    setBusy(true);
    const result = await request<{ closed: number }>(API, "DELETE", body);
    await load();
    setBusy(false);
    if (result.ok) setNotice(done); else { setNotice(""); setError(result.message); }
  }

  if (!sessions) return error ? <LoadError message={error} onRetry={() => void load()} /> : <Loading kind="list" rows={4} label="Cargando…" />;
  const people = [...new Set(sessions.map((session) => session.userId))].map((userId) => sessions.filter((session) => session.userId === userId));
  return (
    <div className="max-w-3xl space-y-4" data-sessions>
      <p className="text-sm text-text-2">Equipos con la cuenta abierta. Si no reconoces uno, ciérralo y pide a esa persona que cambie su contraseña. <Link href="/settings/activity" className="font-semibold underline underline-offset-4">Ver accesos anteriores</Link></p>
      {error && <p role="alert" className="text-sm font-medium text-danger-text">{error}</p>}
      {notice && <p role="status" className="text-sm font-medium text-success-text">{notice}</p>}
      {people.map((own) => {
        const { userId, name, role } = own[0]!;
        const closable = own.filter((session) => session.canClose && !session.current);
        return (
          <section key={userId} className="rounded-lg border bg-card" data-session-person={name}>
            <header className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
              <h2 className="min-w-0 break-words text-sm font-bold">{name} <span className="font-normal text-text-2">{teamRoleLabel(role)}</span></h2>
              {closable.length > 1 && <Button size="sm" variant="ghost" className="min-h-11 text-danger-text md:min-h-8" disabled={busy} onClick={() => void close({ userId }, `¿Cerrar ${closable.length} sesiones de ${name}?`, `Se cerraron las sesiones de ${name}.`)}>Cerrar todas</Button>}
            </header>
            <ul className="divide-y">
              {own.map((session) => {
                const Icon = ["iPhone", "Android", "iPad"].includes(session.system) ? Smartphone : Laptop;
                return (
                  <li key={session.id} className="flex items-center gap-3 px-3 py-2">
                    <Icon className="h-5 w-5 shrink-0 text-text-3" aria-hidden />
                    <div className="min-w-0 flex-1 text-sm">
                      <p className="font-semibold">{session.system} · {session.browser} {session.current && <span className="rounded-full bg-success-tint px-2 py-0.5 text-[11px] text-success-text">Esta sesión</span>} {session.unusual && <span className="rounded-full bg-warning-tint px-2 py-0.5 text-[11px] text-warning-text">Equipo nuevo</span>}</p>
                      <DataFields layout="lines" className="mt-0.5" items={[
                        { label: "Entró", value: when(session.startedAt) },
                        { label: "Vista", value: when(session.lastSeenAt) },
                        session.ip && { label: "IP", value: session.ip },
                      ]} />
                    </div>
                    {session.canClose && !session.current && <Button size="sm" variant="outline" className="min-h-11 shrink-0 md:min-h-8" disabled={busy} aria-label={`Cerrar ${session.system} · ${session.browser} de ${name}`} onClick={() => void close({ sessionId: session.id }, `¿Cerrar la sesión de ${name} en ${session.system}?`, "Sesión cerrada.")}>Cerrar</Button>}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
