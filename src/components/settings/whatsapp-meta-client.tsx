"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type MetaConnection = {
  wabaId: string;
  phoneNumberId: string;
  displayPhoneNumber: string;
  verifiedName: string;
  status: string;
  tokenLast4: string;
};

type WebhookSettings = {
  url: string;
  verifyToken: string;
  signatureLayer: boolean;
  signatureRequired: boolean;
  signatureWarning: string | null;
};

function errorMessage(payload: { error?: { message?: string } } | null, fallback: string) {
  return payload?.error?.message || fallback;
}

export function WhatsappMetaClient() {
  const [connection, setConnection] = useState<MetaConnection | null>(null);
  const [wabaId, setWabaId] = useState("");
  const [phoneNumberId, setPhoneNumberId] = useState("");
  const [token, setToken] = useState("");
  const [webhook, setWebhook] = useState<WebhookSettings | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    void Promise.all([
      fetch("/api/settings/whatsapp", { cache: "no-store" }),
      fetch("/api/settings/webhook", { cache: "no-store" }),
    ]).then(async ([connectionResponse, webhookResponse]) => {
      const connectionData = await connectionResponse.json().catch(() => null) as { connection?: MetaConnection | null; error?: { message?: string } } | null;
      const webhookData = webhookResponse.ok
        ? await webhookResponse.json().catch(() => null) as WebhookSettings | null
        : null;
      if (!alive) return;
      if (!connectionResponse.ok) {
        setError(errorMessage(connectionData, "No se pudo consultar la configuración de Meta."));
        return;
      }
      const current = connectionData?.connection ?? null;
      setConnection(current);
      setWabaId(current?.wabaId ?? "");
      setPhoneNumberId(current?.phoneNumberId ?? "");
      setWebhook(webhookData);
    }).catch(() => {
      if (alive) setError("No se pudo consultar la configuración de WhatsApp Meta.");
    });
    return () => { alive = false; };
  }, []);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/settings/whatsapp", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wabaId, phoneNumberId, token }),
      });
      const data = await response.json().catch(() => null) as {
        displayPhoneNumber?: string;
        wabaStatus?: string;
        error?: { message?: string };
      } | null;
      if (!response.ok) throw new Error(errorMessage(data, "No se pudo guardar la conexión de Meta."));
      setConnection({ wabaId, phoneNumberId, displayPhoneNumber: data?.displayPhoneNumber ?? "", verifiedName: "", status: data?.wabaStatus ?? "connected", tokenLast4: token.slice(-4) });
      setToken("");
      setNotice(`WhatsApp Meta quedó validado y guardado${data?.displayPhoneNumber ? ` para ${data.displayPhoneNumber}` : ""}.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "No se pudo guardar la conexión de Meta.");
    } finally {
      setBusy(false);
    }
  }

  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setNotice(`${label} copiado.`);
    } catch {
      setNotice(`No se pudo copiar ${label.toLowerCase()}; selecciónalo y cópialo manualmente.`);
    }
  }

  return <div className="mx-auto max-w-3xl space-y-5">
    <header>
      <p className="kicker">CONEXIONES · WHATSAPP</p>
      <h1 className="mt-1 text-xl font-semibold">WhatsApp · Meta</h1>
      <p className="mt-1 max-w-2xl text-sm text-text-2">Conecta WhatsApp Business Platform (Cloud API) directamente con Meta. El token se valida antes de guardarse y se conserva cifrado en el CRM.</p>
    </header>

    {error && <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">{error}</p>}
    {notice && <p role="status" className="rounded-md border border-success-soft bg-success-tint p-3 text-sm text-success-text">{notice}</p>}

    <section className="space-y-4 rounded-xl border bg-card p-4 shadow-sm sm:p-5">
      {connection && <div className="rounded-lg border border-success-soft bg-success-tint p-3 text-sm text-success-text">
        Conexión guardada: <strong>{connection.displayPhoneNumber || connection.verifiedName || connection.phoneNumberId}</strong>
        {connection.tokenLast4 && <span className="ml-1">· token terminado en {connection.tokenLast4}</span>}
      </div>}

      <form className="space-y-4" onSubmit={(event) => void save(event)}>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="meta-waba-id">WhatsApp Business Account ID (WABA ID)</Label>
            <Input id="meta-waba-id" required value={wabaId} onChange={(event) => setWabaId(event.target.value)} placeholder="ID de la cuenta de WhatsApp Business" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="meta-phone-number-id">Phone Number ID</Label>
            <Input id="meta-phone-number-id" required value={phoneNumberId} onChange={(event) => setPhoneNumberId(event.target.value)} placeholder="ID del número en Meta Developers" />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="meta-access-token">Token de acceso de WhatsApp Cloud API</Label>
          <Input id="meta-access-token" required type="password" autoComplete="new-password" value={token} onChange={(event) => setToken(event.target.value)} placeholder={connection ? `Pega el token nuevo · guardado termina en ${connection.tokenLast4}` : "Token de acceso permanente o de sistema"} />
          <p className="text-xs text-text-3">El token no se vuelve a mostrar después de guardarlo. Para renovar la conexión, pega el token nuevo.</p>
        </div>
        <Button disabled={busy}>{busy ? "Validando con Meta…" : "Validar y guardar conexión"}</Button>
      </form>
    </section>

    {webhook && <section className="space-y-3 rounded-xl border bg-card p-4 shadow-sm sm:p-5">
      <h2 className="font-semibold">Webhook de Meta</h2>
      <p className="text-sm text-text-2">En Meta Developers → WhatsApp → Webhooks, registra esta URL y el token de verificación. Suscribe el campo <code>messages</code>.</p>
      <div className="space-y-1.5">
        <Label htmlFor="meta-webhook-url">Callback URL</Label>
        <div className="flex gap-2"><Input id="meta-webhook-url" readOnly value={webhook.url} className="min-w-0 font-mono text-xs" /><Button type="button" variant="outline" onClick={() => void copy(webhook.url, "URL del webhook")}>Copiar</Button></div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="meta-verify-token">Verify token</Label>
        <div className="flex gap-2"><Input id="meta-verify-token" readOnly value={webhook.verifyToken} className="min-w-0 font-mono text-xs" /><Button type="button" variant="outline" onClick={() => void copy(webhook.verifyToken, "Verify token")}>Copiar</Button></div>
      </div>
      {webhook.signatureWarning && <p role="status" className="rounded-md border border-warning-soft bg-warning-tint p-3 text-sm text-warning-text">{webhook.signatureWarning} Añade <code>META_APP_SECRET</code> y activa <code>REQUIRE_META_SIGNATURE=true</code> en el entorno del servidor para verificar cada entrega.</p>}
    </section>}

    <p className="text-xs text-text-3">El proveedor directo de Meta y Zernio se seleccionan por organización; solo uno queda activo a la vez. Esta configuración selecciona Meta al guardarse correctamente.</p>
  </div>;
}
