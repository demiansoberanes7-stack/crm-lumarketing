"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Copy, Info, Unlink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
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
import { cn } from "@/lib/utils";

type Source = "zernio" | "meta";

type Connection = {
  source: Source;
  igUserId: string | null;
  username: string | null;
  accountRef: string | null;
  status: "connected" | "reconnect_required";
  tokenLast4: string;
};

type WebhookInfo = {
  instagramUrl: string | null;
  verifyToken: string;
  isHttps: boolean;
  signatureLayer: boolean;
};

const HELP: Record<Source, { title: string; items: string[] }> = {
  zernio: {
    title: "Conecta la cuenta de Instagram en Zernio y pega aquí su cuenta y tu API key",
    items: [
      "La cuenta de Instagram se vincula en el panel de Zernio, no desde Zorro Tech. Copia de ahí el accountId de la cuenta conectada.",
      "La API key se crea en Zernio → Settings → API Keys y se muestra una sola vez (empieza con sk_).",
      "El mismo webhook de Zernio entrega WhatsApp, Messenger y X si esas cuentas están conectadas; Zorro Tech filtra por plataforma y solo ingesta lo de Instagram aquí.",
      "El secreto del webhook es opcional pero recomendado: con él se verifica la firma de cada entrega.",
    ],
  },
  meta: {
    title: "Crea una app en developers.facebook.com con el producto Instagram",
    items: [
      "El IG_USER_ID es el ID de Instagram del perfil profesional vinculado a tu página de Facebook.",
      "Genera ahí el token con los permisos instagram_basic, instagram_manage_messages y instagram_manage_comments.",
      "Sin App Review, solo recibes mensajes de cuentas con un rol en la app (administradores, desarrolladores, testers).",
    ],
  },
};

export function InstagramClient() {
  const [connection, setConnection] = useState<Connection | null>(null);
  const [webhook, setWebhook] = useState<WebhookInfo | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [source, setSource] = useState<Source>("zernio");
  const [igUserId, setIgUserId] = useState("");
  const [accountRef, setAccountRef] = useState("");
  const [token, setToken] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [copied, setCopied] = useState<"url" | "token" | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);

  const refetch = useCallback(async () => {
    const [c, w] = await Promise.all([
      fetch("/api/settings/instagram").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/settings/webhook").then((r) => (r.ok ? r.json() : null)),
    ]).catch(() => [null, null]);
    if (c) {
      setConnection(c.connection);
      if (c.connection) {
        setSource(c.connection.source);
        setIgUserId(c.connection.igUserId ?? "");
        setAccountRef(c.connection.accountRef ?? "");
      }
    }
    if (w) setWebhook(w);
    setLoaded(true);
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  async function save() {
    if (saving || disconnecting) return;
    setSaving(true);
    setError(null);
    setSaved(null);
    const res = await fetch("/api/settings/instagram", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        source,
        igUserId: source === "meta" ? igUserId.trim() : null,
        accountRef: source === "zernio" ? accountRef.trim() : null,
        token: token.trim(),
        webhookSecret: webhookSecret.trim() || null,
      }),
    }).catch(() => null);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setError(data?.error?.message ?? "No se pudo conectar Instagram");
      setSaving(false);
      return;
    }
    const data = (await res.json().catch(() => null)) as { username?: string | null } | null;
    setToken("");
    setWebhookSecret("");
    setSaved(data?.username ? `Instagram conectado: @${data.username}` : "Conexión guardada");
    await refetch();
    setSaving(false);
  }

  async function copy(text: string, what: "url" | "token") {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      // sin portapapeles
    }
  }

  async function disconnect() {
    if (saving || disconnecting) return;
    setDisconnecting(true);
    setError(null);
    setSaved(null);
    const res = await fetch("/api/settings/instagram", { method: "DELETE" }).catch(() => null);
    setDisconnecting(false);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setError(data?.error?.message ?? "No se pudo desconectar Instagram. Intenta de nuevo.");
      return;
    }
    setConnection(null);
    setToken("");
    setAccountRef("");
    setIgUserId("");
    setWebhookSecret("");
    setSaved("Instagram desvinculado del CRM. Ya puedes conectar otra cuenta de Zernio.");
  }

  if (!loaded) return <p className="text-sm text-muted-foreground">Cargando…</p>;

  const help = HELP[source];
  const canSave =
    token.trim().length > 0 &&
    ((source === "zernio" && accountRef.trim().length > 0) ||
     (source === "meta" && igUserId.trim().length > 0));

  return (
    <div className="max-w-3xl space-y-6">
      {connection?.status === "reconnect_required" && (
        <div className="flex items-start gap-2 rounded-lg border border-danger-soft bg-danger-tint p-4 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-danger-text" />
          <div>
            <p className="font-medium text-danger-text">
              El token expiró o fue revocado.
            </p>
            <p className="text-danger-text opacity-80">
              Los envíos por Instagram están pausados. Pega uno nuevo abajo para
              reconectar.
            </p>
          </div>
        </div>
      )}

      {connection?.status === "connected" && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-success-soft bg-success-tint p-4">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-success" />
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-medium text-success-text">
              Conectado por {connection.source === "zernio" ? "Zernio" : "Meta"}
              {connection.username ? `: @${connection.username}` : ""}
            </p>
            <p className="text-success-text opacity-80">
              {connection.source === "zernio"
                ? `Cuenta ${connection.accountRef}`
                : `IG User ${connection.igUserId}`}{" "}
              · token que termina en ····{connection.tokenLast4}
            </p>
          </div>
          <Badge variant="success" className="shrink-0">Instagram activo</Badge>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>
            {connection ? "Editar conexión de Instagram" : "Conectar Instagram"}
          </CardTitle>
          <CardDescription>
            Los mensajes de Instagram entran a la misma bandeja que WhatsApp y
            Messenger, con su distintivo de canal. {help.title}.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label>¿De dónde llegan los mensajes?</Label>
            <div className="flex flex-wrap gap-2">
              {(["zernio", "meta"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSource(s)}
                  aria-pressed={source === s}
                  className={cn(
                    "rounded-full border px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors",
                    source === s
                      ? "border-primary bg-primary-tint text-primary-text"
                      : "border-border-strong bg-card text-text-2 hover:bg-hover hover:text-foreground"
                  )}
                >
                  {s === "zernio" ? "Zernio (API unificada)" : "App propia de Meta"}
                </button>
              ))}
            </div>
          </div>

          <ul className="list-disc space-y-1 pl-5 text-xs text-text-2">
            {help.items.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>

          <div className="grid gap-4 sm:grid-cols-2">
            {source === "zernio" ? (
              <div className="space-y-1.5">
                <Label htmlFor="ig-account">accountId de Zernio</Label>
                <Input
                  id="ig-account"
                  value={accountRef}
                  onChange={(e) => setAccountRef(e.target.value)}
                  placeholder="665f1c2e8b3a4d0012345678"
                  autoComplete="off"
                />
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="ig-user-id">IG User ID</Label>
                <Input
                  id="ig-user-id"
                  value={igUserId}
                  onChange={(e) => setIgUserId(e.target.value)}
                  placeholder="17841400123456789"
                  autoComplete="off"
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="ig-token">
                {source === "zernio" ? "API key de Zernio" : "Token de Instagram"}
              </Label>
              <Input
                id="ig-token"
                type="password"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder={source === "zernio" ? "sk_…" : "IGQVJ…"}
                autoComplete="off"
              />
            </div>
            {source === "zernio" && (
              <div className="space-y-1.5">
                <Label htmlFor="ig-secret">Secreto del webhook (opcional)</Label>
                <Input
                  id="ig-secret"
                  type="password"
                  value={webhookSecret}
                  onChange={(e) => setWebhookSecret(e.target.value)}
                  placeholder="el mismo que pusiste en Zernio"
                  autoComplete="off"
                />
              </div>
            )}
          </div>

          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>{error}</p>
            </div>
          )}
          {saved && (
            <p role="status" className="rounded-lg border border-success-soft bg-success-tint px-3 py-2 text-sm text-success-text">{saved} ✓</p>
          )}

          <Button disabled={saving || disconnecting || !canSave} onClick={() => void save()}>
            {saving ? "Probando…" : "Probar y guardar"}
          </Button>
          {connection && (
            <div className="space-y-2 border-t pt-4">
              <p className="text-sm text-muted-foreground">
                Desvincula esta cuenta del CRM para conectar otro Instagram que tengas en Zernio.
                Se conserva el historial; la cuenta sigue conectada en Zernio.
              </p>
              <Button
                variant="outline"
                className="border-danger-soft text-danger-text hover:border-danger hover:bg-danger-tint hover:text-danger-text"
                disabled={saving || disconnecting}
                onClick={() => void disconnect()}
              >
                <Unlink className="mr-1.5 h-3.5 w-3.5" />
                {disconnecting ? "Desconectando…" : "Desconectar Instagram"}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {webhook?.instagramUrl && (
        <Card>
          <CardHeader>
            <CardTitle>Webhook de Instagram</CardTitle>
            <CardDescription>
              {source === "zernio" ? (
                <>
                  En Zernio, da de alta este endpoint con el evento{" "}
                  <code>message.received</code> y <code>comment.received</code> (si
                  activas Comentarios), y, si usas secreto, el mismo que pegaste
                  arriba.
                </>
              ) : (
                <>
                  En tu app de Meta: Instagram → Configuración → Webhooks. Objeto{" "}
                  <code>instagram</code>, campo <code>messages</code>. Pega esta URL y
                  este token de verificación.
                </>
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1.5">
              <Label>URL de callback</Label>
              <div className="flex min-w-0 gap-2">
                <Input readOnly value={webhook.instagramUrl} className="min-w-0 font-mono text-xs" />
                <Button
                  variant="outline"
                  size="icon"
                  className="shrink-0"
                  aria-label="Copiar la URL"
                  onClick={() => void copy(webhook.instagramUrl!, "url")}
                >
                  {copied === "url" ? <CheckCircle2 className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                </Button>
              </div>
            </div>
            {source === "meta" && (
              <div className="space-y-1.5">
                <Label>Token de verificación</Label>
                <div className="flex min-w-0 gap-2">
                  <Input readOnly value={webhook.verifyToken} className="min-w-0 font-mono text-xs" />
                  <Button
                    variant="outline"
                    size="icon"
                    className="shrink-0"
                    aria-label="Copiar el token de verificación"
                    onClick={() => void copy(webhook.verifyToken, "token")}
                  >
                    {copied === "token" ? <CheckCircle2 className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  </Button>
                </div>
              </div>
            )}
            <p className="flex items-start gap-2 text-xs text-text-2">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-info" />
              {source === "zernio"
                ? "Con secreto configurado, cada entrega se verifica con su firma HMAC; sin él, la protección es el segmento secreto de la URL."
                : webhook.signatureLayer
                  ? "Cada entrega se verifica con la firma del App Secret de tu app."
                  : "Define META_APP_SECRET en la instancia para que además se verifique la firma de cada entrega."}
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
