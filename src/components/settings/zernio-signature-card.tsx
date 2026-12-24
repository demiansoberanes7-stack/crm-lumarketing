"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type Channel = { channel: "messenger" | "instagram" | "tiktok"; signed: boolean };
type Rejected = { channel: Channel["channel"]; tokenLast4: string };
const NAMES: Record<Channel["channel"], string> = { messenger: "Messenger", instagram: "Instagram", tiktok: "TikTok" };

/**
 * Firma de las entregas de Zernio, para los tres canales a la vez.
 *
 * Sustituye al campo «Secreto del webhook»: escribirlo solo en el CRM hacía que
 * se rechazaran todos los mensajes hasta ponerlo también en Zernio.
 */
export function ZernioSignatureCard() {
  const [channels, setChannels] = useState<Channel[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const [rejected, setRejected] = useState<Rejected[]>([]);

  const load = useCallback(async () => {
    const res = await fetch("/api/settings/zernio/signature", { cache: "no-store" }).catch(() => null);
    const data = res?.ok ? ((await res.json().catch(() => null)) as { channels: Channel[] } | null) : null;
    setFailed(!data);
    if (data) setChannels(data.channels);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function activate() {
    setBusy(true);
    setMessage(null);
    setRejected([]);
    const res = await fetch("/api/settings/zernio/signature", { method: "POST" }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { rejected?: Rejected[]; error?: { message?: string } } | null;
    setBusy(false);
    const failedKeys = data?.rejected ?? [];
    setRejected(failedKeys);
    if (!failedKeys.length) setMessage(
      res?.ok
        ? { ok: true, text: "Firma activada en Zernio y en el CRM." }
        : { ok: false, text: data?.error?.message ?? "No se pudo contactar con el CRM." }
    );
    await load();
  }

  if (failed && !channels) {
    return (
      <p role="alert" className="text-sm text-destructive">
        No se pudo comprobar la firma de Zernio.{" "}
        <button type="button" className="font-medium underline" onClick={() => void load()}>Reintentar</button>
      </p>
    );
  }
  if (!channels || channels.length === 0) return null;
  const signed = channels.every((c) => c.signed);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {signed ? <ShieldCheck className="h-5 w-5 text-success" /> : <ShieldAlert className="h-5 w-5 text-warning-text" />}
          {signed ? "Mensajes verificados con firma" : "Falta verificar la firma de los mensajes"}
        </CardTitle>
        <CardDescription>
          Con la firma, el CRM comprueba que cada mensaje viene de verdad de Zernio. La clave se crea sola y
          queda puesta en los dos lados; no tienes que copiar nada.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {channels.map((c) => (
            <li key={c.channel}>
              {NAMES[c.channel]}: <strong className="font-medium">{c.signed ? "con firma" : "sin firma"}</strong>
            </li>
          ))}
        </ul>
        {message && (
          <p role={message.ok ? "status" : "alert"} className={`text-sm ${message.ok ? "text-success-text" : "text-destructive"}`}>
            {message.text}
          </p>
        )}
        {rejected.map((r) => (
          <p key={r.channel} role="alert" className="text-sm text-destructive">
            Zernio ya no acepta la API key guardada en {NAMES[r.channel]} (termina en {r.tokenLast4}): fue revocada o
            venció. Crea una en Zernio → Settings → API Keys, pégala en{" "}
            <Link href={`/settings/${r.channel}`} className="font-medium underline">la conexión de {NAMES[r.channel]}</Link>{" "}
            y vuelve a pulsar «Activar firma».
          </p>
        ))}
        <Button variant={signed ? "outline" : "default"} disabled={busy} onClick={() => void activate()}>
          {busy ? "Activando…" : signed ? "Cambiar la clave" : "Activar firma"}
        </Button>
      </CardContent>
    </Card>
  );
}
