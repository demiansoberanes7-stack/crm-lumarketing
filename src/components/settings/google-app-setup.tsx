"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * 015 — La app de Google de la instancia. Solo la ve quien opera el sistema, y
 * una vez guardada queda plegada: el resto del mundo solo ve el botón.
 */
const GOOGLE_APIS = [["Analytics Data", "analyticsdata"], ["Analytics Admin", "analyticsadmin"], ["Search Console", "searchconsole"], ["Calendar", "calendar-json"]] as const;
const GOOGLE_SCOPES = ["analytics.readonly", "webmasters.readonly", "calendar.events", "calendar.calendarlist.readonly"].map((scope) => `https://www.googleapis.com/auth/${scope}`).join("\n");

export function GoogleAppSetup({ clientId, redirectUri }: { clientId: string | null; redirectUri: string }) {
  const router = useRouter();
  const [id, setId] = useState(clientId ?? "");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  async function save() {
    setBusy(true);
    setMessage(null);
    const res = await fetch("/api/settings/google/app", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ clientId: id, clientSecret: secret }),
    }).catch(() => null);
    const payload = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
    setBusy(false);
    if (!res?.ok) {
      setMessage({ kind: "error", text: payload?.error?.message ?? "No se pudo guardar. Inténtalo de nuevo." });
      return;
    }
    setSecret("");
    setMessage({ kind: "ok", text: "Guardado. Ya puedes conectar tu cuenta con el botón." });
    router.refresh();
  }

  const form = (
    <div className="space-y-4">
      <ol className="list-decimal space-y-1 pl-5 text-sm text-text-2">
        <li>
          En Google Cloud, activa{" "}
          {GOOGLE_APIS.map(([name, id], index) => (
            <span key={id}>
              {index > 0 && ", "}
              <ConsoleLink href={`https://console.cloud.google.com/apis/library/${id}.googleapis.com`}>{name}</ConsoleLink>
            </span>
          ))}
          .
        </li>
        <li>
          En <ConsoleLink href="https://console.cloud.google.com/auth/branding">Marca</ConsoleLink>, escribe el
          nombre del CRM, tu correo y tu dominio.
        </li>
        <li>
          En <ConsoleLink href="https://console.cloud.google.com/auth/scopes">Acceso a los datos</ConsoleLink>, pega
          estos permisos:
          <code className="mt-1 block select-all whitespace-pre-wrap break-all rounded-md bg-subtle p-2 text-xs">{GOOGLE_SCOPES}</code>
        </li>
        <li>
          En{" "}
          <ConsoleLink href="https://console.cloud.google.com/auth/audience">Público</ConsoleLink>, elige
          «Externo» y publica la app. En modo de prueba, Google corta la conexión a los 7 días.
        </li>
        <li>
          En <ConsoleLink href="https://console.cloud.google.com/auth/clients">Clientes</ConsoleLink>, crea
          uno de tipo «Aplicación web» con esta URI de redireccionamiento autorizada:
        </li>
      </ol>
      <div className="flex gap-2">
        <Input readOnly value={redirectUri} aria-label="URI de redireccionamiento" />
        <Button
          variant="outline"
          onClick={() =>
            void navigator.clipboard.writeText(redirectUri).then(
              () => setCopied(true),
              () => setMessage({ kind: "error", text: "No se pudo copiar. Selecciona el texto y cópialo a mano." })
            )
          }
        >
          {copied ? "Copiada" : "Copiar"}
        </Button>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="google-app-id">ID de cliente</Label>
        <Input
          id="google-app-id"
          value={id}
          placeholder="….apps.googleusercontent.com"
          onChange={(e) => setId(e.target.value)}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="google-app-secret">Secreto del cliente</Label>
        <Input
          id="google-app-secret"
          type="password"
          autoComplete="off"
          value={secret}
          placeholder={clientId ? "Guardado. Pega otro solo para cambiarlo" : undefined}
          onChange={(e) => setSecret(e.target.value)}
        />
        <p className="text-xs text-text-3">
          Google lo muestra completo una sola vez, al crear el cliente. Aquí se guarda cifrado.
        </p>
      </div>
      <Button onClick={() => void save()} disabled={busy || !id.trim() || !secret.trim()}>
        {busy ? "Comprobando con Google…" : "Guardar"}
      </Button>
    </div>
  );

  const status = message && (
    <p role="status" className={message.kind === "ok" ? "text-sm text-brand-text" : "text-sm text-destructive"}>
      {message.text}
    </p>
  );

  if (clientId) {
    return (
      <div className="space-y-3">
        {status}
        <details className="rounded-md border border-border px-4 py-3">
          <summary className="cursor-pointer text-sm text-text-2">Configuración de Google del sistema</summary>
          <div className="mt-4">{form}</div>
        </details>
      </div>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Preparar Google (una sola vez)</CardTitle>
        <CardDescription>
          Solo tú ves este paso. Al terminar, tú y los demás negocios conectarán su cuenta con un botón.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {form}
        {status}
      </CardContent>
    </Card>
  );
}

function ConsoleLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="text-brand-text underline">
      {children}
    </a>
  );
}
