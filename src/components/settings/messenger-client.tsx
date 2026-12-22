"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Copy, Info } from "lucide-react";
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

/**
 * 017 — Conexión del canal de Messenger.
 *
 * Dos fuentes, como Instagram: la API unificada de Zernio o una app propia de
 * Meta. Misma forma que el wizard de WhatsApp: se prueba contra la plataforma
 * ANTES de guardar, el token se cifra y hacia fuera solo se enseña su cola. Y
 * la misma regla que los demás canales: la pantalla solo existe si el canal
 * está encendido con `CHANNELS` (ADR-001).
 */

type Source = "zernio" | "meta";

type Connection = {
  source: Source;
  pageId: string | null;
  pageName: string | null;
  accountRef: string | null;
  status: "connected" | "reconnect_required";
  tokenLast4: string;
};

type WebhookInfo = {
  messengerUrl: string | null;
  verifyToken: string;
  isHttps: boolean;
  signatureLayer: boolean;
};

/** Lo que Zernio tiene REGISTRADO, consultado desde el servidor. */
type DeliveryLog = {
  event: string | null;
  test: boolean;
  status: "success" | "failed" | null;
  statusCode: number | null;
  errorMessage: string | null;
};

type DeliveryEndpoint = {
  id: string;
  name: string;
  url: string;
  events: string[];
  isActive: boolean;
  failureCount: number;
  lastFiredAt: string | null;
};

type DeliveryInfo = {
  source: Source;
  supported: boolean;
  checked?: boolean;
  error?: string;
  expectedUrl?: string;
  state?: "missing" | "wrong_url" | "inactive" | "ok";
  endpoint?: DeliveryEndpoint | null;
  lastInbound?: DeliveryLog | null;
  recent?: DeliveryLog[];
};

type RepairInfo = {
  repaired: boolean;
  error?: string;
  action?: "created" | "updated";
  endpoint?: DeliveryEndpoint;
  previousUrl?: string | null;
  fixed?: string[];
  test?: {
    ok: boolean;
    statusCode: number | null;
    errorMessage: string | null;
    responseTime: number | null;
  };
};

const DELIVERY_STATE: Record<
  "missing" | "wrong_url" | "inactive" | "ok",
  { label: string; variant: "success" | "warning" | "destructive"; hint: string }
> = {
  missing: {
    label: "Sin registrar",
    variant: "destructive",
    hint: "Zernio no tiene ninguna URL de este CRM: los mensajes se quedan en Zernio y nunca llegan a la bandeja.",
  },
  wrong_url: {
    label: "Apuntando a otra dirección",
    variant: "destructive",
    hint: "La URL registrada no es la de esta instalación. Las entregas fallan, y por eso la bandeja queda vacía.",
  },
  inactive: {
    label: "Desactivado por fallos",
    variant: "warning",
    hint: "Zernio desactivó la entrega tras varios intentos fallidos seguidos. Hay que reactivarla.",
  },
  ok: {
    label: "Registrado y activo",
    variant: "success",
    hint: "Zernio entrega a la URL correcta.",
  },
};

const HELP: Record<Source, { title: string; items: string[] }> = {
  zernio: {
    title: "Conecta la página en Zernio y pega aquí su cuenta y tu API key",
    items: [
      "La página se vincula en el panel de Zernio, no desde Zorro Tech. Copia de ahí el accountId de la cuenta de Facebook conectada.",
      "La API key se crea en Zernio → Settings → API Keys y se muestra una sola vez (empieza con sk_).",
      "El mismo webhook de Zernio entrega Instagram, WhatsApp y X si esas cuentas están conectadas; Zorro Tech filtra por plataforma y solo ingiere lo de Facebook aquí.",
      "El secreto del webhook es opcional pero recomendado: con él se verifica la firma de cada entrega.",
    ],
  },
  meta: {
    title: "Crea una app en developers.facebook.com con el producto Messenger",
    items: [
      "El ID de la página está en la sección «Información» de la página, o en Messenger → Configuración → Tokens de acceso.",
      "Genera ahí el token de la página con el permiso pages_messaging. Uno de larga duración evita reconectar cada dos meses.",
      "Sin App Review, la página solo recibe mensajes de cuentas con un rol en la app (administradores, desarrolladores, testers).",
    ],
  },
};

export function MessengerClient() {
  const [connection, setConnection] = useState<Connection | null>(null);
  const [webhook, setWebhook] = useState<WebhookInfo | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [source, setSource] = useState<Source>("zernio");
  const [pageId, setPageId] = useState("");
  const [accountRef, setAccountRef] = useState("");
  const [token, setToken] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [copied, setCopied] = useState<"url" | "token" | null>(null);
  const [delivery, setDelivery] = useState<DeliveryInfo | null>(null);
  const [repairing, setRepairing] = useState(false);
  const [repairResult, setRepairResult] = useState<RepairInfo | null>(null);

  const refetch = useCallback(async () => {
    const [c, w] = await Promise.all([
      fetch("/api/settings/messenger").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/settings/webhook").then((r) => (r.ok ? r.json() : null)),
    ]).catch(() => [null, null]);
    if (c) {
      setConnection(c.connection);
      if (c.connection) {
        setSource(c.connection.source);
        if (c.connection.pageId) setPageId(c.connection.pageId);
        if (c.connection.accountRef) setAccountRef(c.connection.accountRef);
      }
    }
    if (w) setWebhook(w);
    setLoaded(true);
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  const checkDelivery = useCallback(async () => {
    const res = await fetch("/api/settings/messenger/webhook").catch(() => null);
    if (!res?.ok) {
      setDelivery({
        source: "zernio",
        supported: true,
        checked: false,
        error: res
          ? `El CRM devolvió una respuesta inesperada (HTTP ${res.status}).`
          : "No se pudo contactar con el CRM.",
      });
      return;
    }
    setDelivery((await res.json().catch(() => null)) as DeliveryInfo | null);
  }, []);

  useEffect(() => {
    if (connection?.source === "zernio") void checkDelivery();
  }, [connection?.source, checkDelivery]);

  /**
   * Registra o corrige la URL en Zernio y manda una entrega de prueba. Se hace
   * contra Zernio, con la llave guardada: si el endpoint quedó apuntando al
   * host viejo, esto es lo que lo arregla — la URL a mano no basta, porque
   * nadie la revisa cuando deja de llegar correo.
   */
  const repair = useCallback(async () => {
    setRepairing(true);
    setRepairResult(null);
    const res = await fetch("/api/settings/messenger/webhook", {
      method: "POST",
    }).catch(() => null);
    const data = res
      ? ((await res.json().catch(() => null)) as RepairInfo | null)
      : null;
    setRepairing(false);
    setRepairResult(
      data ?? { repaired: false, error: "No se pudo contactar con el CRM." }
    );
    await checkDelivery();
  }, [checkDelivery]);

  async function save() {
    setSaving(true);
    setError(null);
    setSaved(null);
    const res = await fetch("/api/settings/messenger", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        source,
        pageId: pageId.trim() || null,
        accountRef: accountRef.trim() || null,
        token: token.trim(),
        webhookSecret: webhookSecret.trim() || null,
      }),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setError(data?.error?.message ?? (res
        ? `El servidor del CRM devolvió una respuesta inesperada (HTTP ${res.status}). Recarga la página e intenta de nuevo.`
        : "No se pudo contactar con el CRM. Comprueba tu conexión e intenta de nuevo."));
      return;
    }
    const data = (await res.json()) as { pageName?: string | null };
    setToken("");
    setWebhookSecret("");
    setSaved(data.pageName ? `Página conectada: ${data.pageName}` : "Conexión guardada");
    void refetch();
    // Guardar la conexión no sirve de nada si Zernio entrega a otra dirección:
    // se registra y se prueba en el acto.
    if (source === "zernio") void repair();
  }

  async function copy(text: string, what: "url" | "token") {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      // sin portapapeles (contexto no seguro): el texto sigue visible
    }
  }

  if (!loaded) return <p className="text-sm text-muted-foreground">Cargando…</p>;

  const help = HELP[source];
  const canSave =
    token.trim().length > 0 &&
    (source === "zernio" ? accountRef.trim().length > 0 : pageId.trim().length > 0);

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
              Los envíos por Messenger están pausados. Pega uno nuevo abajo para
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
              {connection.pageName ? `: ${connection.pageName}` : ""}
            </p>
            <p className="text-success-text opacity-80">
              {connection.source === "zernio"
                ? `Cuenta ${connection.accountRef}`
                : `Página ${connection.pageId}`}{" "}
              · token que termina en ····{connection.tokenLast4}
            </p>
          </div>
          <Badge variant="success" className="shrink-0">Messenger activo</Badge>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>
            {connection ? "Reconectar Messenger" : "Conectar Messenger"}
          </CardTitle>
          <CardDescription>
            Los mensajes que la gente le escribe a tu página entran a la misma
            bandeja que WhatsApp, con su distintivo de canal. {help.title}.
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
                <Label htmlFor="fb-account">accountId de Zernio</Label>
                <Input
                  id="fb-account"
                  value={accountRef}
                  onChange={(e) => setAccountRef(e.target.value)}
                  placeholder="665f1c2e8b3a4d0012345678"
                  autoComplete="off"
                />
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="fb-page-id">ID de la página</Label>
                <Input
                  id="fb-page-id"
                  value={pageId}
                  onChange={(e) => setPageId(e.target.value)}
                  placeholder="1234567890"
                  autoComplete="off"
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="fb-token">
                {source === "zernio" ? "API key de Zernio" : "Token de la página"}
              </Label>
              <Input
                id="fb-token"
                type="password"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder={source === "zernio" ? "sk_…" : "EAAG…"}
                autoComplete="off"
              />
            </div>
            {source === "zernio" && (
              <div className="space-y-1.5">
                <Label htmlFor="fb-secret">Secreto del webhook (opcional)</Label>
                <Input
                  id="fb-secret"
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
              <div>
                <p className="font-medium">Error al conectar Messenger</p>
                <p className="opacity-80">{error}</p>
              </div>
            </div>
          )}
          {saved && (
            <div role="status" className="flex items-center gap-2 rounded-lg border border-success-soft bg-success-tint p-3 text-sm text-success-text">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <p className="font-medium">{saved} ✓</p>
            </div>
          )}

          <Button disabled={saving || !canSave} onClick={() => void save()}>
            {saving ? "Probando…" : "Probar y guardar"}
          </Button>
        </CardContent>
      </Card>

      {webhook?.messengerUrl && (
        <Card>
          <CardHeader>
            <CardTitle>Webhook de Messenger</CardTitle>
            <CardDescription>
              {source === "zernio" ? (
                <>
                  Zorro Tech registra este endpoint en tu cuenta de Zernio al
                  guardar la conexión, con los eventos{" "}
                  <code>message.received</code> y <code>comment.received</code>, y
                  el secreto de arriba si lo pusiste. Abajo puedes comprobar que
                  quedó bien.
                </>
              ) : (
                <>
                  En tu app de Meta: Messenger → Configuración → Webhooks. Objeto{" "}
                  <code>page</code>, campo <code>messages</code>. Pega esta URL y
                  este token de verificación, y suscribe la página a la app.
                </>
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1.5">
              <Label>URL de callback</Label>
              <div className="flex min-w-0 gap-2">
                <Input readOnly value={webhook.messengerUrl} className="min-w-0 font-mono text-xs" />
                <Button
                  variant="outline"
                  size="icon"
                  className="shrink-0"
                  aria-label="Copiar la URL"
                  onClick={() => void copy(webhook.messengerUrl!, "url")}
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

      {source === "zernio" && connection && (
        <Card>
          <CardHeader>
            <CardTitle>Entrega de mensajes</CardTitle>
            <CardDescription>
              Zernio entrega los mensajes a una URL registrada en tu cuenta. Aquí
              se consulta esa configuración y se manda una entrega de prueba: es
              la diferencia entre «el webhook está puesto» y «los mensajes entran».
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {!delivery && <p className="text-sm text-text-2">Comprobando…</p>}

            {delivery?.error && (
              <div role="alert" className="flex items-start gap-2 rounded-lg border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-medium">No se pudo comprobar la entrega</p>
                  <p className="opacity-80">{delivery.error}</p>
                </div>
              </div>
            )}

            {delivery?.checked && delivery.state && (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={DELIVERY_STATE[delivery.state].variant}>
                    {DELIVERY_STATE[delivery.state].label}
                  </Badge>
                  {delivery.endpoint?.failureCount ? (
                    <span className="text-xs text-warning-text">
                      {delivery.endpoint.failureCount} fallos consecutivos
                    </span>
                  ) : null}
                </div>
                <p className="text-xs text-text-2">
                  {DELIVERY_STATE[delivery.state].hint}
                </p>

                <div className="space-y-1.5">
                  <Label>URL que debe estar registrada</Label>
                  <Input
                    readOnly
                    value={delivery.expectedUrl ?? ""}
                    className="font-mono text-xs"
                  />
                </div>

                {delivery.endpoint &&
                  delivery.expectedUrl &&
                  delivery.endpoint.url.trim() !== delivery.expectedUrl.trim() && (
                    <div className="space-y-1.5">
                      <Label>URL que entrega hoy</Label>
                      <Input
                        readOnly
                        value={delivery.endpoint.url}
                        className="font-mono text-xs"
                      />
                    </div>
                  )}

                {delivery.lastInbound && (
                  <p className="flex items-start gap-2 text-xs text-text-2">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-info" />
                    {delivery.lastInbound.status === "success"
                      ? `El último mensaje entrante se entregó bien (HTTP ${delivery.lastInbound.statusCode ?? 200}).`
                      : `El último mensaje entrante FALLÓ (HTTP ${delivery.lastInbound.statusCode ?? "?"})${
                          delivery.lastInbound.errorMessage
                            ? `: ${delivery.lastInbound.errorMessage}`
                            : "."
                        }`}
                  </p>
                )}

                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    disabled={repairing}
                    onClick={() => void checkDelivery()}
                  >
                    Volver a comprobar
                  </Button>
                  <Button disabled={repairing} onClick={() => void repair()}>
                    {repairing ? "Reparando…" : "Reparar y probar"}
                  </Button>
                </div>
              </>
            )}

            {repairResult && (
              <div
                className={cn(
                  "flex items-start gap-2 rounded-lg border p-3 text-sm",
                  repairResult.repaired && repairResult.test?.ok
                    ? "border-success-soft bg-success-tint text-success-text"
                    : "border-danger-soft bg-danger-tint text-danger-text"
                )}
              >
                {repairResult.repaired && repairResult.test?.ok ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                )}
                <div className="space-y-1">
                  <p className="font-medium">
                    {!repairResult.repaired
                      ? "No se pudo reparar"
                      : repairResult.test?.ok
                        ? "Webhook registrado y entrega de prueba recibida"
                        : "Registrado, pero la entrega de prueba falló"}
                  </p>
                  {repairResult.repaired && (
                    <p className="opacity-80">
                      {repairResult.action === "created"
                        ? "Se dio de alta el endpoint en Zernio."
                        : "Se corrigió el endpoint que ya existía."}
                      {repairResult.previousUrl
                        ? ` Antes apuntaba a ${repairResult.previousUrl}.`
                        : ""}
                    </p>
                  )}
                  {repairResult.test && !repairResult.test.ok && (
                    <p className="opacity-80">
                      HTTP {repairResult.test.statusCode ?? "?"}
                      {repairResult.test.errorMessage
                        ? ` · ${repairResult.test.errorMessage}`
                        : ""}
                    </p>
                  )}
                  {repairResult.error && (
                    <p className="opacity-80">{repairResult.error}</p>
                  )}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
