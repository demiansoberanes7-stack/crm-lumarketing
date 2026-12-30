"use client";

import { useCallback, useEffect, useState } from "react";
import { LoadError } from "@/components/load-error";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { confirmAction } from "@/components/ui/confirm";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loading } from "@/components/ui/loading";

type Scope = "crm:read" | "crm:write" | "crm:send";
type Access = {
  url: string;
  scopes: Scope[];
  tokens: { id: string; name: string; prefix: string; scopes: string[]; expiresAt: string | null; lastUsedAt: string | null }[];
  connections: { clientId: string; name: string; scopes: string[]; lastUsedAt: string | null }[];
};

const API = "/api/account/asistentes";
const SCOPES: Record<Scope, { label: string; short: string }> = {
  "crm:read": { label: "Ver mis datos del CRM", short: "Ver" },
  "crm:write": { label: "Crear y cambiar contactos, notas, tareas y conversaciones", short: "Cambiar" },
  "crm:send": { label: "Enviar mensajes reales a clientes", short: "Enviar" },
};
const EXPIRES = [["30", "30 días"], ["90", "90 días"], ["365", "1 año"], ["", "No vence"]] as const;

const scopeNames = (scopes: string[]) => scopes.map((scope) => SCOPES[scope as Scope]?.short ?? "Detallado").filter((name, i, all) => all.indexOf(name) === i).join(", ");
const day = (value: string | null) => (value ? new Date(value).toLocaleDateString("es-MX", { dateStyle: "medium" }) : null);

async function call<T>(method: string, body?: unknown): Promise<{ data: T } | { error: string }> {
  const response = await fetch(API, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).catch(() => null);
  const data = await response?.json().catch(() => null);
  return response?.ok ? { data: data as T } : { error: (data as { error?: { message?: string } } | null)?.error?.message ?? "No se pudo completar. Inténtalo de nuevo." };
}

/** Conectar ChatGPT, Claude, Cursor u otro asistente a la cuenta de esta persona. */
export function AssistantAccess() {
  const [access, setAccess] = useState<Access | null>(null);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<Scope[]>(["crm:read"]);
  const [expires, setExpires] = useState("90");
  const [token, setToken] = useState("");

  const load = useCallback(async () => {
    const result = await call<Access>("GET");
    setFailed("error" in result);
    if ("data" in result) setAccess(result.data);
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (failed) return <LoadError message="No se pudieron cargar tus asistentes." onRetry={() => void load()} />;

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setError("");
    const result = await call<{ token: string }>("POST", { name, scopes, expiresInDays: expires ? Number(expires) : null });
    setBusy(false);
    if ("error" in result) return setError(result.error);
    setToken(result.data.token);
    setName(""); setScopes(["crm:read"]);
    void load();
  }

  async function remove(target: { tokenId: string } | { clientId: string }, label: string) {
    if (!(await confirmAction({ title: `¿Desconectar «${label}»?`, description: "Deja de tener acceso en este momento.", confirmLabel: "Desconectar", tone: "danger" }))) return;
    setBusy(true); setError("");
    const result = await call("DELETE", target);
    setBusy(false);
    if ("error" in result) setError(result.error);
    void load();
  }

  return (
    <Card data-assistant-access>
      <CardHeader>
        <CardTitle>Asistentes de IA</CardTitle>
        <CardDescription>Conecta ChatGPT, Claude, Cursor u otro asistente compatible con MCP. Solo ve lo que tú ves en el CRM.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {!access ? <Loading kind="form" rows={3} label="Cargando…" /> : (
          <>
            <div className="space-y-1.5">
              <p className="text-sm font-semibold">Dirección para conectar</p>
              <Copyable value={access.url} />
              <p className="text-sm text-muted-foreground">Pégala en tu asistente como «conector» o «servidor MCP». Te pedirá entrar aquí y elegir los permisos.</p>
            </div>

            {(access.connections.length > 0 || access.tokens.length > 0) && (
              <ul className="divide-y rounded-lg border">
                {access.connections.map((item) => (
                  <Row key={item.clientId} name={item.name} detail={[scopeNames(item.scopes), item.lastUsedAt && `usado el ${day(item.lastUsedAt)}`]}
                    busy={busy} onRemove={() => void remove({ clientId: item.clientId }, item.name)} />
                ))}
                {access.tokens.map((item) => (
                  <Row key={item.id} name={item.name}
                    detail={[scopeNames(item.scopes), `${item.prefix}…`, item.expiresAt ? `vence el ${day(item.expiresAt)}` : "no vence", item.lastUsedAt ? `usado el ${day(item.lastUsedAt)}` : "sin usar"]}
                    busy={busy} onRemove={() => void remove({ tokenId: item.id }, item.name)} />
                ))}
              </ul>
            )}

            {token && (
              <div role="status" className="space-y-2 rounded-lg border border-warning-soft bg-warning-tint p-4">
                <p className="text-sm font-semibold">Copia tu token ahora. No se volverá a mostrar.</p>
                <Copyable value={token} />
                <Button size="sm" variant="outline" onClick={() => setToken("")}>Ya lo guardé</Button>
              </div>
            )}

            <details className="rounded-lg border p-4">
              <summary className="min-h-11 cursor-pointer content-center text-sm font-semibold">Mi asistente me pide un token</summary>
              <form onSubmit={(event) => void create(event)} className="mt-3 space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="token-name">Nombre del token</Label>
                  <Input id="token-name" required minLength={2} maxLength={80} value={name} onChange={(event) => setName(event.target.value)} placeholder="Asistente de mi computadora" />
                </div>
                <fieldset className="space-y-1">
                  <legend className="text-sm font-semibold">Permisos</legend>
                  {access.scopes.map((scope) => (
                    <label key={scope} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
                      <input type="checkbox" className="h-5 w-5 shrink-0" checked={scopes.includes(scope)}
                        onChange={(event) => setScopes(event.target.checked ? [...scopes, scope] : scopes.filter((item) => item !== scope))} />
                      {SCOPES[scope].label}
                    </label>
                  ))}
                </fieldset>
                <div className="space-y-1.5">
                  <Label htmlFor="token-expires">Vence en</Label>
                  <select id="token-expires" value={expires} onChange={(event) => setExpires(event.target.value)} className="h-11 w-full rounded-md border border-input bg-background px-3 text-base sm:text-sm">
                    {EXPIRES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </div>
                <Button type="submit" disabled={busy || scopes.length === 0}>{busy ? "Creando…" : "Crear token"}</Button>
              </form>
            </details>
          </>
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </CardContent>
    </Card>
  );
}

function Row({ name, detail, busy, onRemove }: { name: string; detail: (string | null | false)[]; busy: boolean; onRemove: () => void }) {
  return (
    <li className="flex items-center gap-3 p-3">
      <div className="min-w-0 flex-1">
        <p className="break-words text-sm font-medium">{name}</p>
        <p className="break-words text-xs text-muted-foreground">{detail.filter(Boolean).join(" · ")}</p>
      </div>
      <Button size="sm" variant="outline" disabled={busy} onClick={onRemove}>Desconectar</Button>
    </li>
  );
}

function Copyable({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2">
      <code className="min-w-0 flex-1 break-all rounded bg-muted px-2 py-1.5 text-sm">{value}</code>
      <Button type="button" size="sm" variant="outline" onClick={() => {
        void navigator.clipboard?.writeText(value).then(() => setCopied(true), () => undefined);
      }}>{copied ? "Copiado" : "Copiar"}</Button>
    </div>
  );
}
