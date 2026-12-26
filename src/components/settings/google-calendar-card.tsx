"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { confirmAction } from "@/components/ui/confirm";

/**
 * 015 — Conectar un Google Calendar: un botón y elegir la cuenta.
 *
 * La misma tarjeta para los dos calendarios, que no son lo mismo:
 *  · `business`: el de la empresa, donde llegan las citas con su Meet (dueño).
 *  · `personal`: el de quien mira la pantalla, solo para sus tareas.
 *
 * Nadie pega credenciales aquí: la app de Google es la de la instancia y se
 * registra una sola vez (`google-app-setup.tsx`).
 */
type Scope = "business" | "personal";

const COPY: Record<Scope, {
  api: string;
  title: string;
  description: string;
  connect: string;
  calendarHelp: string;
  account: string;
  broken: string;
  sync: string;
  syncHelp: string;
  confirmDisconnect: string | null;
}> = {
  business: {
    api: "/api/settings/google",
    title: "Google Calendar de la empresa",
    description:
      "Las citas de tus clientes llegan a este calendario, con su enlace de Meet si lo activas en Agenda.",
    connect: "Conectar con Google",
    calendarHelp: "Déjalo vacío para usar el calendario principal de la cuenta.",
    account: "tu calendario principal",
    broken:
      "Google retiró el permiso. Las citas se siguen agendando, pero no llegan a tu calendario hasta que vuelvas a conectar.",
    sync: "Sincronizar también los Pendientes y las tareas de proyecto",
    syncHelp:
      "Cada tarea con fecha se crea como evento; editarla lo mueve y borrarla lo quita. Apagarlo no borra los eventos ya creados.",
    confirmDisconnect:
      "¿Desconectar el Google Calendar de la empresa? Las citas nuevas dejarán de llegar a ese calendario.",
  },
  personal: {
    api: "/api/settings/google/personal",
    title: "Mi calendario",
    description:
      "Tus Pendientes y tus tareas de proyecto con fecha, en tu Google Calendar personal. Las citas que reservan los clientes siguen yendo al calendario de la empresa.",
    connect: "Conectar mi calendario",
    calendarHelp: "Déjalo vacío para usar tu calendario principal.",
    account: "tu calendario principal",
    broken:
      "Google retiró el permiso. Tus tareas siguen guardadas en el CRM, pero dejan de crear eventos hasta que vuelvas a conectar.",
    sync: "Sincronizar mis Pendientes y tareas de proyecto",
    syncHelp:
      "Solo tus tareas: cada una con fecha se crea como evento en tu calendario y editarla mueve ese mismo evento. Google avisa 30 minutos antes; las fechas límite de proyecto, a las 9:00 del día. Apagarlo no borra los eventos ya creados.",
    confirmDisconnect: null,
  },
};

type CalendarState = {
  connection: { status: "connected" | "error"; calendarId: string } | null;
  syncTasks: boolean;
  canConnect: boolean;
};

export function GoogleCalendarCard({ scope }: { scope: Scope }) {
  const copy = COPY[scope];
  const API = copy.api;
  const [data, setData] = useState<CalendarState | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(true);
  const [calendarId, setCalendarId] = useState("");
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const [calendars, setCalendars] = useState<{ id: string; name: string; timeZone: string | null }[] | null>(null);

  const reload = useCallback(async () => {
    setBusy(true);
    const res = await fetch(API).catch(() => null);
    const payload = res?.ok
      ? ((await res.json().catch(() => null)) as CalendarState | null)
      : null;
    setBusy(false);
    if (!payload) {
      // Igual que en las credenciales del negocio: una lectura que falla no es
      // «no tienes calendario conectado», y pintarla así invita a reconectar
      // encima de una conexión que sí funciona.
      setLoadFailed(true);
      setData(null);
      return;
    }
    setLoadFailed(false);
    setData(payload);
  }, [API]);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function connectWithGoogle() {
    setBusy(true);
    setMessage(null);
    const res = await fetch(`${API}/oauth/start`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ calendarId: calendarId.trim() || undefined }),
    }).catch(() => null);
    const payload = (await res?.json().catch(() => null)) as
      | { url?: string; error?: { message?: string } }
      | null;
    if (!res?.ok || !payload?.url) {
      setBusy(false);
      setMessage({
        kind: "error",
        text:
          payload?.error?.message ??
          "No se pudo abrir la autorización de Google. Inténtalo de nuevo.",
      });
      return;
    }
    window.location.assign(payload.url);
  }

  async function toggleSync(next: boolean) {
    setBusy(true);
    setMessage(null);
    const res = await fetch(API, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ syncTasks: next }),
    }).catch(() => null);
    const payload = (await res?.json().catch(() => null)) as
      | { backfilled?: { synced: number; failed: number }; error?: { message?: string } }
      | null;
    setBusy(false);
    if (!res?.ok) {
      setMessage({
        kind: "error",
        text:
          payload?.error?.message ??
          "No se pudo cambiar la sincronización de tareas.",
      });
      return;
    }
    setData((d) => (d ? { ...d, syncTasks: next } : d));
    const synced = next ? (payload?.backfilled?.synced ?? 0) : 0;
    const failed = next ? (payload?.backfilled?.failed ?? 0) : 0;
    if (failed > 0) {
      setMessage({
        kind: "error",
        text: `${failed} tarea(s) no se pudieron enviar a Google. Repite la conexión si el problema persiste.`,
      });
      return;
    }
    setMessage({
      kind: "ok",
      text: !next
        ? "Sincronización apagada"
        : synced > 0
          ? `Sincronización encendida — ${synced} tarea(s) en el calendario`
          : "Sincronización encendida",
    });
  }

  async function test() {
    setBusy(true);
    setMessage(null);
    const res = await fetch(`${API}/test`, { method: "POST" }).catch(() => null);
    const payload = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
    setBusy(false);
    setMessage(
      res?.ok
        ? { kind: "ok", text: "La conexión funciona" }
        : { kind: "error", text: payload?.error?.message ?? "No se pudo probar la conexión." }
    );
  }

  async function disconnect() {
    if (copy.confirmDisconnect && !(await confirmAction({ title: "¿Desconectar el calendario?", description: copy.confirmDisconnect, confirmLabel: "Desconectar", tone: "danger" }))) return;
    setBusy(true);
    setMessage(null);
    const res = await fetch(API, { method: "DELETE" }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      setMessage({ kind: "error", text: "No se pudo desconectar el calendario." });
      return;
    }
    setData((d) => (d ? { ...d, connection: null, syncTasks: false } : d));
    setMessage({ kind: "ok", text: "Calendario desconectado" });
  }

  const connection = data?.connection ?? null;

  const calendarField = (
    <details onToggle={(event) => {
      if (!event.currentTarget.open || calendars || !connection) return;
      void fetch(`/api/settings/google/calendars?scope=${scope}`).then((res) => (res.ok ? res.json() : null)).then((found: { calendars?: typeof calendars } | null) => setCalendars(found?.calendars ?? null)).catch(() => undefined);
    }}>
      <summary className="cursor-pointer text-xs text-text-3">Usar otro calendario</summary>
      {calendars && calendars.length > 0 ? (
        <div className="mt-2 space-y-1.5">
          <Label htmlFor={`${scope}-calendar-list`}>Calendario</Label>
          <select id={`${scope}-calendar-list`} className="h-11 w-full rounded-md border bg-background px-3 text-sm" value={calendarId || connection?.calendarId} disabled={busy} onChange={(e) => setCalendarId(e.target.value)}>
            {!calendars.some((item) => item.id === (connection?.calendarId ?? "")) && <option value={connection?.calendarId}>{connection?.calendarId}</option>}
            {calendars.map((item) => <option key={item.id} value={item.id}>{item.name}{item.timeZone ? ` (${item.timeZone.split("/").at(-1)?.replace(/_/g, " ")})` : ""}</option>)}
          </select>
          <p className="text-xs text-text-3">Se aplica al volver a conectar.</p>
        </div>
      ) : (
      <div className="mt-2 space-y-1.5">
        <Label htmlFor={`${scope}-calendarId`}>ID del calendario</Label>
        <Input
          id={`${scope}-calendarId`}
          value={calendarId}
          placeholder={connection?.calendarId ?? "primary"}
          onChange={(e) => setCalendarId(e.target.value)}
          disabled={busy}
        />
        <p className="text-xs text-text-3">
          {copy.calendarHelp} El ID está en Google Calendar, en la configuración de cada calendario.
          Se aplica al {connection ? "volver a conectar" : "conectar"}.
        </p>
      </div>
      )}
    </details>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.title}</CardTitle>
        <CardDescription>{copy.description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {loadFailed && (
          <p className="rounded-sm border border-warning-soft bg-warning-tint px-3 py-2 text-sm text-warning-text">
            No se pudo leer la conexión. Eso no significa que esté desconectada.{" "}
            <button type="button" className="font-medium underline" onClick={() => void reload()}>
              Reintentar
            </button>
          </p>
        )}

        {!data && !loadFailed && <p className="text-sm text-text-3">Comprobando la conexión…</p>}

        {connection?.status === "error" && (
          <p className="rounded-sm border border-danger-soft bg-danger-tint px-3 py-2 text-sm text-danger-text">
            {copy.broken}
          </p>
        )}

        {data && !data.canConnect && !connection && (
          <p className="rounded-sm border border-border px-3 py-2 text-sm text-text-2">
            Todavía no se puede conectar: falta que quien administra el sistema configure Google una
            sola vez en Ajustes → Google.
          </p>
        )}

        {data?.canConnect && !connection && (
          <div className="space-y-3">
            <Button variant="outline" onClick={() => void connectWithGoogle()} disabled={busy}>
              <GoogleMark />
              {busy ? "Abriendo Google…" : copy.connect}
            </Button>
            {calendarField}
          </div>
        )}

        {connection && (
          <div className="space-y-3">
            {connection.status === "connected" && (
              <p className="text-sm">
                Conectado a{" "}
                <span className="font-semibold">
                  {connection.calendarId === "primary" ? copy.account : connection.calendarId}
                </span>
                .
              </p>
            )}

            <div className="space-y-1.5 rounded-sm border border-border px-3 py-2.5">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="accent-primary"
                  checked={Boolean(data?.syncTasks)}
                  disabled={busy || connection.status === "error"}
                  onChange={(e) => void toggleSync(e.target.checked)}
                />
                {copy.sync}
              </label>
              <p className="text-xs text-text-3">{copy.syncHelp}</p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button variant="outline" onClick={() => void connectWithGoogle()} disabled={busy}>
                <GoogleMark />
                {connection.status === "error" ? "Volver a conectar" : "Cambiar de cuenta"}
              </Button>
              {scope === "business" && (
                <Button variant="outline" onClick={() => void test()} disabled={busy}>
                  Probar
                </Button>
              )}
              <button
                type="button"
                onClick={() => void disconnect()}
                disabled={busy}
                className="text-sm text-text-3 hover:text-foreground"
              >
                Desconectar
              </button>
            </div>
            {calendarField}
          </div>
        )}

        {message && (
          <p
            className={
              message.kind === "ok"
                ? "text-sm text-brand-text"
                : "text-sm text-destructive"
            }
          >
            {message.text}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

/** La «G» de Google, con sus colores oficiales. */
function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="size-4 shrink-0" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59a14.5 14.5 0 0 1 0-9.18l-7.98-6.19a24 24 0 0 0 0 21.56l7.98-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}
