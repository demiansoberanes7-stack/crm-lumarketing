"use client";

import { useCallback, useEffect, useState } from "react";
import { Mail, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { NewAccountDialog } from "./new-account-dialog";
import Link from "next/link";

type EmailAccount = {
  id: string;
  label: string | null;
  email: string;
  enabled: boolean;
  imapHost: string;
  imapPort: number;
  smtpHost: string;
  smtpPort: number;
  username: string;
};

function getInitials(name: string): string {
  return name
    .replace(/["<>]/g, "")
    .split(/[@\s]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

/**
 * Ajustes → Correo: alta, prueba y baja de cuentas IMAP/SMTP. Leer, redactar y
 * sincronizar viven en la Bandeja (`EmailChatClient`), no aquí.
 */
export function EmailClient() {
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [editing, setEditing] = useState<EmailAccount | undefined>();
  const [testing, setTesting] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<EmailAccount[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [showNewAccount, setShowNewAccount] = useState(false);

  const refetchAccounts = useCallback(async () => {
    const res = await fetch("/api/email/accounts").catch(() => null);
    if (!res?.ok) {
      setLoadFailed(true);
      return;
    }
    const data = (await res.json()) as { accounts: EmailAccount[] };
    setAccounts(data.accounts);
    setLoadFailed(false);
  }, []);

  useEffect(() => { void refetchAccounts(); }, [refetchAccounts]);

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex items-center gap-2 border-b px-4 py-2.5">
        <Mail className="h-5 w-5 text-muted-foreground" />
        <span className="text-sm font-semibold tracking-tight">Correo</span>
        <Button size="sm" className="ml-auto" onClick={() => { setEditing(undefined); setShowNewAccount(true); }}>
          Agregar cuenta
        </Button>
      </header>

      <div className="min-w-0 flex-1 space-y-3 overflow-y-auto p-4">
        <p className="text-sm text-muted-foreground">
          Configura tus cuentas IMAP/SMTP. Consulta y responde en{" "}
          <Link className="text-blue-600 underline" href="/inbox?channel=email">Bandeja → Buzón</Link>.
        </p>

        {error && (
          <div className="rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
            {error}
            <button aria-label="Cerrar aviso" onClick={() => setError("")} className="ml-2 text-red-500 hover:text-red-700"><X className="inline h-3 w-3" /></button>
          </div>
        )}
        {success && (
          <div className="rounded-lg bg-emerald-50 px-4 py-2 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
            {success}
            <button aria-label="Cerrar aviso" onClick={() => setSuccess("")} className="ml-2 text-emerald-700 hover:text-emerald-900"><X className="inline h-3 w-3" /></button>
          </div>
        )}

        {accounts.length === 0 && loadFailed && (
          <div className="rounded-xl border px-3 py-6 text-center">
            <p className="text-xs text-muted-foreground">
              No se pudieron leer las cuentas de correo: la lista no llegó, no
              es que no tengas ninguna.
            </p>
            <Button variant="outline" size="sm" className="mt-2 text-xs" onClick={() => { void refetchAccounts(); }}>
              Reintentar
            </Button>
          </div>
        )}
        {accounts.length === 0 && !loadFailed && (
          <p className="rounded-xl border px-3 py-6 text-center text-xs text-muted-foreground">Sin cuentas configuradas</p>
        )}

        {accounts.length > 0 && (
          <ul className="space-y-2">
            {accounts.map((acc) => (
              <li key={acc.id} className="rounded-xl border p-3">
                <div className="mb-2 flex items-center gap-2.5 text-sm">
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-100 text-[11px] font-bold text-blue-700 dark:bg-blue-900 dark:text-blue-300">
                    {getInitials(acc.email)}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate font-medium">{acc.label ?? acc.email.split("@")[0]}</p>
                    <p className="truncate text-xs text-muted-foreground">{acc.email}</p>
                  </div>
                  <Badge variant={acc.enabled ? "success" : "secondary"} className="ml-auto shrink-0 text-[10px]">
                    {acc.enabled ? "Encendida" : "Apagada"}
                  </Badge>
                </div>
                <div className="flex flex-wrap gap-1">
                  <Button variant="ghost" size="sm" className="text-xs" onClick={() => { setEditing(acc); setShowNewAccount(true); }}>Editar</Button>
                  <Button variant="ghost" size="sm" className="text-xs" disabled={!!testing} onClick={async () => {
                    setTesting(acc.id); setError(""); setSuccess("");
                    const res = await fetch(`/api/email/accounts/${acc.id}/test`, { method: "POST" }).catch(() => null);
                    const data = await res?.json().catch(() => null) as { message?: string; error?: { message?: string } } | null;
                    if (res?.ok) setSuccess(data?.message ?? "Conexión IMAP/SMTP verificada.");
                    else setError(data?.error?.message ?? "Falló la conexión IMAP/SMTP.");
                    setTesting(null);
                  }}>{testing === acc.id ? "Probando..." : "Probar"}</Button>
                  <Button variant="ghost" size="sm" className="text-xs" onClick={async () => {
                    const res = await fetch(`/api/email/accounts/${acc.id}`, {
                      method: "PATCH",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({ enabled: !acc.enabled }),
                    }).catch(() => null);
                    if (res?.ok) void refetchAccounts(); else setError("No se pudo cambiar el estado de la cuenta");
                  }}>{acc.enabled ? "Apagar" : "Encender"}</Button>
                  <Button variant="ghost" size="sm" className="text-xs text-destructive" onClick={async () => {
                    const res = await fetch(`/api/email/accounts/${acc.id}`, { method: "DELETE" }).catch(() => null);
                    if (res?.ok) void refetchAccounts(); else setError("No se pudo eliminar");
                  }}>Eliminar</Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {showNewAccount && (
        <NewAccountDialog
          key={editing?.id ?? "new"}
          initial={editing}
          open={showNewAccount}
          onClose={() => setShowNewAccount(false)}
          onCreated={() => { setShowNewAccount(false); void refetchAccounts(); }}
        />
      )}
    </div>
  );
}
