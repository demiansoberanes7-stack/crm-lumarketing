"use client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useEffect, useState } from "react";
export function WhatsappZernioClient() {
  const [accountId, setAccountId] = useState("");
  const [token, setToken] = useState("");
  const [secret, setSecret] = useState("");
  const [last4, setLast4] = useState("");
  const [phone, setPhone] = useState("");
  const [webhook, setWebhook] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { void fetch("/api/settings/whatsapp/zernio").then(async (res) => {
    if (!res.ok) throw new Error("No se pudo consultar Zernio. Se requiere una sesión de propietario.");
    const data = await res.json();
    setWebhook(data.webhookUrl);
    if (data.connection) { setAccountId(data.connection.accountId); setLast4(data.connection.tokenLast4); setPhone(data.connection.displayPhone); }
  }).catch((err: Error) => setNotice(err.message)); }, []);
  async function save(testOnly: boolean) {
    setBusy(true); setNotice("");
    try {
      const res = await fetch("/api/settings/whatsapp/zernio", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ accountId, token, webhookSecret: secret, testOnly }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error?.message ?? "No se pudo conectar Zernio");
      setPhone(data.displayPhone);
      if (!testOnly) { if (token) setLast4(token.slice(-4)); setToken(""); setSecret(""); }
      setNotice(testOnly ? "Número verificado en Zernio" : "Conexión guardada. Configura el webhook en el panel de Zernio con la URL de abajo.");
    } catch (err) { setNotice(err instanceof Error ? err.message : "Error de conexión"); }
    finally { setBusy(false); }
  }
  return <section className="max-w-3xl space-y-4">
    <h2 className="text-xl font-semibold">WhatsApp mediante Zernio</h2>
    <p className="text-sm text-text-2">Conecta tu número de WhatsApp Business en Zernio y copia aquí el Account ID, tu API key y el secreto de firma de su webhook.</p>
    <form className="space-y-3 rounded-xl border bg-card p-4 shadow-xs" onSubmit={(e) => { e.preventDefault(); void save(false); }}>
      <label className="block text-[13px] font-medium">Account ID de WhatsApp<Input required className="mt-1" value={accountId} onChange={(e) => setAccountId(e.target.value)} /></label>
      <label className="block text-[13px] font-medium">API key de Zernio<Input type="password" autoComplete="new-password" className="mt-1" placeholder={last4 ? `Guardada · …${last4}; vacío para conservar` : "API key de Zernio"} value={token} onChange={(e) => setToken(e.target.value)} /></label>
      <label className="block text-[13px] font-medium">Secreto de firma del webhook<Input type="password" autoComplete="new-password" className="mt-1" placeholder={last4 ? "Guardado; vacío para conservar" : "El mismo signing secret configurado en Zernio"} value={secret} onChange={(e) => setSecret(e.target.value)} /></label>
       <div className="flex flex-wrap gap-3"><Button size="sm" variant="outline" type="button" disabled={busy} onClick={() => void save(true)}>Probar Zernio</Button><Button size="sm" disabled={busy} >Guardar conexión Zernio</Button></div>
    </form>
    {phone && <p className="text-sm text-success-text">Número verificado: <strong>{phone}</strong></p>}
    <label className="block text-[13px] font-medium">URL del webhook en Zernio<Input readOnly className="mt-1" value={webhook} /></label>
    <p className="text-sm text-text-2">Suscribe: message.received, message.sent, message.delivered, message.read y message.failed. Filtra por este Account ID. Usa el mismo secreto de firma; el CRM verifica X-Zernio-Signature.</p>
    {notice && <p role="status" className="rounded-lg border bg-subtle p-3 text-sm">{notice}</p>}
  </section>;
}
