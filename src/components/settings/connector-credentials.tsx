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
import { CONNECTOR_META, type ConnectorId } from "@/lib/agenda-connectors";
import { confirmAction } from "@/components/ui/confirm";

/**
 * 015 — Las credenciales de un conector externo que se pegan a mano. Google no
 * está aquí: se conecta con un botón (`google-calendar-card.tsx`).
 *
 * Se guardan por su cuenta, no con el botón de la pantalla: primero se validan
 * CONTRA EL PROVEEDOR y solo entonces tocan la base. Unas credenciales que no
 * sirven no llegan a guardarse — el mismo trato que el wizard de WhatsApp.
 *
 * Hacia fuera nunca vuelve un secreto: solo sus últimos 4 y el estado.
 */

type ExternalConnector = Exclude<ConnectorId, "enlace-fijo" | "google">;

type Field = {
  name: string;
  label: string;
  placeholder?: string;
  secret?: boolean;
  help?: string;
};

const FIELDS: Record<ExternalConnector, Field[]> = {
  zoom: [
    { name: "accountId", label: "Account ID", placeholder: "abc123..." },
    { name: "clientId", label: "Client ID" },
    { name: "clientSecret", label: "Client Secret", secret: true },
  ],
};

/** Lo que hay que saber ANTES de pegar nada. Son los tropiezos reales. */
const HELP: Record<ExternalConnector, { title: string; items: string[] }> = {
  zoom: {
    title: "Crea una app Server-to-Server OAuth en el Marketplace de Zoom",
    items: [
      "Copia de ahí el Account ID, el Client ID y el Client Secret.",
      "Dale los cuatro permisos: crear, actualizar y borrar reunión, y leer el usuario (meeting:write, meeting:update, meeting:delete y user:read).",
      "El de leer usuario es el que usa el botón «Probar»: sin él la conexión falla aunque las credenciales sean correctas.",
    ],
  },
};

type Connection = {
  status: "connected" | "error";
  secretLast4: string | null;
  fields: Record<string, string>;
};

export function ConnectorCredentials({
  connector,
}: {
  connector: ExternalConnector;
}) {
  const meta = CONNECTOR_META[connector];
  const fields = FIELDS[connector];
  const help = HELP[connector];

  const [connection, setConnection] = useState<Connection | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [message, setMessage] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  const reload = useCallback(async () => {
    const res = await fetch(`/api/settings/${connector}`).catch(() => null);
    const data = res?.ok
      ? ((await res.json().catch(() => null)) as {
          connection?: Connection | null;
        } | null)
      : null;
    if (!data) {
      // Connection=false y "no se pudo leer" se pintaban idéntico: el dueño
      // veía los campos vacíos y re-pegaba secretos que ya estaban guardados.
      setLoadFailed(true);
      return;
    }
    setLoadFailed(false);
    setConnection(data.connection ?? null);
    if (data.connection) setValues({ ...data.connection.fields });
  }, [connector]);

  useEffect(() => {
    setConnection(null);
    setValues({});
    setMessage(null);
    setLoadFailed(false);
    void reload();
  }, [connector, reload]);

  async function submit(mode: "test" | "save") {
    setBusy(true);
    setMessage(null);
    const url =
      mode === "test"
        ? `/api/settings/${connector}/test`
        : `/api/settings/${connector}`;
    const res = await fetch(url, {
      method: mode === "test" ? "POST" : "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(values),
    }).catch(() => null);
    setBusy(false);

    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setMessage({
        kind: "error",
        text:
          data?.error?.message ??
          `No se pudo conectar con ${meta.label}. Revisa las credenciales.`,
      });
      return;
    }
    if (mode === "test") {
      setMessage({ kind: "ok", text: "Conexión correcta" });
      return;
    }
    const data = (await res.json()) as { connection: Connection };
    setConnection(data.connection);
    setMessage({ kind: "ok", text: `${meta.label} conectado` });
  }

  async function disconnect() {
    if (!(await confirmAction({ title: `¿Desconectar ${meta.label}?`, description: "Las citas nuevas se agendarán sin enlace.", confirmLabel: "Desconectar", tone: "danger" }))) return;
    setBusy(true);
    const res = await fetch(`/api/settings/${connector}`, { method: "DELETE" }).catch(
      () => null
    );
    setBusy(false);
    if (!res?.ok) {
      setMessage({ kind: "error", text: `No se pudo desconectar ${meta.label}. La conexión sigue activa.` });
      return;
    }
    setConnection(null);
    setValues({});
    setMessage(null);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Conectar {meta.label}</CardTitle>
        <CardDescription>{help.title}.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ul className="list-disc space-y-1 pl-5 text-xs text-text-2">
          {help.items.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ul>

        {loadFailed && (
          <p className="rounded-sm border border-warning-soft bg-warning-tint px-3 py-2 text-sm text-warning-text">
            No se pudo leer la conexión de {meta.label}. Los campos aparecen vacíos
            porque la lectura falló, NO porque falten credenciales: reintenta antes de
            volver a pegar un secreto encima.
            {" "}
            <button
              type="button"
              className="font-medium underline"
              onClick={() => void reload()}
            >
              Reintentar
            </button>
          </p>
        )}

        {connection?.status === "error" && (
          <p className="rounded-sm border border-danger-soft bg-danger-tint px-3 py-2 text-sm text-danger-text">
            {meta.label} rechazó las últimas credenciales. Las citas se siguen
            agendando, pero sin enlace, hasta que vuelvas a conectar.
          </p>
        )}

        <div className="space-y-3">
          {fields.map((f) => (
            <div key={f.name} className="space-y-1.5">
              <Label htmlFor={`${connector}-${f.name}`}>{f.label}</Label>
              <Input
                id={`${connector}-${f.name}`}
                type={f.secret ? "password" : "text"}
                value={values[f.name] ?? ""}
                placeholder={
                  f.secret && connection?.secretLast4
                    ? `•••• ${connection.secretLast4}`
                    : f.placeholder
                }
                onChange={(e) =>
                  setValues((v) => ({ ...v, [f.name]: e.target.value }))
                }
              />
              {f.help && <p className="text-xs text-text-3">{f.help}</p>}
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" onClick={() => submit("test")} disabled={busy}>
            Probar
          </Button>
          <Button onClick={() => submit("save")} disabled={busy}>
            {connection ? "Actualizar" : "Conectar"}
          </Button>
          {connection && (
            <button
              type="button"
              onClick={disconnect}
              disabled={busy}
              className="text-sm text-text-3 hover:text-foreground"
            >
              Desconectar
            </button>
          )}
          {message && (
            <span
              className={
                message.kind === "ok"
                  ? "text-sm text-brand-text"
                  : "text-sm text-destructive"
              }
            >
              {message.text}
            </span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
