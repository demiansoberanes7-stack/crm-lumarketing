"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound, ShieldCheck, UserPlus, Trash2 } from "lucide-react";
import { AdvisorApplications } from "./advisor-applications";
import { ContactAvatar } from "@/components/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { confirmAction } from "@/components/ui/confirm";

type Member = {
  id: string;
  role: string;
  name: string;
  email: string;
  createdAt: string;
  canDelete: boolean;
  canResetPassword: boolean;
  canChangeRole: boolean;
};

export function TeamClient() {
  /** Solicitud que se está convirtiendo en cuenta. */
  const [application, setApplication] = useState<{ id: string; email: string } | null>(null);
  const [version, setVersion] = useState(0);
  const [members, setMembers] = useState<Member[]>([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"member" | "admin">("member");
  const [tempPassword, setTempPassword] = useState("");
  const [created, setCreated] = useState<{ email: string; password: string; reset?: boolean } | null>(null);
  const [changingRole, setChangingRole] = useState<string | null>(null);
  const [resetting, setResetting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    const res = await fetch("/api/settings/team").catch(() => null);
    if (!res?.ok) {
      // Un 500 aquí dejaba «Miembros» vacío y parecía que no había equipo.
      setError("No se pudo leer la lista del equipo.");
      return;
    }
    const data = (await res.json()) as { members: Member[] };
    setMembers(data.members);
    setError(null);
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  function randomPassword() {
    const alphabet =
      "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const bytes = new Uint32Array(14);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
  }

  async function resetPassword(member: Member) {
    if (!(await confirmAction({ title: `¿Poner una contraseña nueva a ${member.name}?`, description: "Se cerrarán sus sesiones abiertas y dejarán de servir su clave personal de WordPress y sus asistentes de IA conectados.", confirmLabel: "Poner contraseña nueva" }))) return;
    const password = randomPassword();
    setResetting(member.id);
    setError(null);
    setCreated(null);
    const res = await fetch("/api/settings/team", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ memberId: member.id, password }),
    }).catch(() => null);
    setResetting(null);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "No se pudo cambiar la contraseña");
      return;
    }
    setCreated({ email: member.email, password, reset: true });
  }

  async function changeRole(member: Member) {
    const promote = member.role !== "admin";
    const confirmed = await confirmAction(
      promote
        ? {
            title: `¿Hacer administrador a ${member.name}?`,
            description: "Verá toda la información del negocio y podrá gestionar el equipo. Solo el propietario puede quitarle el cargo.",
            confirmLabel: "Hacer administrador",
          }
        : {
            title: `¿Quitar el cargo de administrador a ${member.name}?`,
            description: "Volverá a ser miembro y solo verá lo que tiene asignado.",
            confirmLabel: "Quitar cargo",
          },
    );
    if (!confirmed) return;
    setChangingRole(member.id);
    setError(null);
    const res = await fetch("/api/settings/team", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ memberId: member.id, role: promote ? "admin" : "member" }),
    }).catch(() => null);
    setChangingRole(null);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "No se pudo cambiar el rol");
      return;
    }
    await refetch();
  }

  async function create() {
    setSaving(true);
    setError(null);
    setCreated(null);
    const res = await fetch("/api/settings/team", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name, email, password: tempPassword, role, ...(application ? { applicationId: application.id } : {}) }),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setError(data?.error?.message ?? "No se pudo crear la cuenta");
      return;
    }
    setCreated({ email, password: tempPassword });
    setApplication(null);
    setVersion((current) => current + 1);
    setName("");
    setEmail("");
    setTempPassword("");
    setRole("member");
    void refetch();
  }

  async function remove(member: Member) {
    setDeleting(member.id);
    setError(null);
    const res = await fetch("/api/settings/team", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ memberId: member.id }),
    }).catch(() => null);
    setDeleting(null);
    setConfirming(null);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setError(data?.error?.message ?? "No se pudo eliminar el miembro");
      return;
    }
    await refetch();
  }

  return (
    <div className="max-w-2xl space-y-6">
      <AdvisorApplications version={version} onAccept={(item) => {
        setApplication({ id: item.id, email: item.email });
        setName(item.name); setEmail(item.email); setRole("member"); setTempPassword(randomPassword()); setCreated(null); setError(null);
        const field = document.getElementById("team-name");
        field?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      }} />
      <Card>
        <CardHeader>
          <CardTitle>Agregar persona al equipo</CardTitle>
          <CardDescription>
            Sin correos ni invitaciones: comparte tú mismo la contraseña
            temporal con tu compañero (se muestra UNA sola vez).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="team-name">Nombre</Label>
              <Input
                id="team-name"
                name="name"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="team-email">Correo</Label>
              <Input
                id="team-email"
                name="email"
                type="email"
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nombre@empresa.com"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="team-role">Rol de la cuenta</Label>
            <select
              id="team-role"
              value={role}
              onChange={(event) => setRole(event.target.value as typeof role)}
              className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
            >
              <option value="member">Miembro</option>
              <option value="admin">Administrador</option>
            </select>
            <p className="text-xs text-muted-foreground">Los administradores pueden gestionar cuentas y roles del equipo.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="team-password">Contraseña temporal</Label>
            <div className="flex gap-2">
              <Input
                id="team-password"
                name="new-password"
                autoComplete="new-password"
                value={tempPassword}
                onChange={(e) => setTempPassword(e.target.value)}
                placeholder="mínimo 8 caracteres"
              />
              <Button variant="outline" onClick={() => setTempPassword(randomPassword())}>
                Generar
              </Button>
            </div>
          </div>
          <Button
            disabled={
              saving || !name.trim() || !email.trim() || tempPassword.length < 8
            }
            onClick={() => void create()}
          >
            <UserPlus className="h-4 w-4" />
            {saving ? "Creando…" : "Agregar persona"}
          </Button>
        </CardContent>
      </Card>

      <div className="space-y-2">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Miembros
        </p>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {created && (
          <div role="status" className="rounded-md border border-success-soft bg-success-tint p-3 text-sm">
            <p className="font-medium text-success-text">
              {created.reset ? "Contraseña nueva lista ✓" : "Cuenta creada ✓"}
            </p>
            <p className="mt-1 text-success-text opacity-90">
              Comparte estos datos ahora (no se volverán a mostrar):
              <br />
              <code>{created.email}</code> · contraseña{" "}
              <code>{created.password}</code>
            </p>
          </div>
        )}
        {members.map((m) => (
          <div
            key={m.id}
            className="flex flex-wrap items-center gap-3 rounded-lg border bg-card px-4 py-3"
          >
            <ContactAvatar name={m.name} seed={m.id} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{m.name}</p>
              <p className="truncate text-xs text-muted-foreground">{m.email}</p>
            </div>
            <Badge variant={m.role === "owner" ? "default" : m.role === "admin" ? "warning" : "secondary"}>
              {m.role === "owner" ? "Propietario" : m.role === "admin" ? "Administrador" : "Miembro"}
            </Badge>
            {(m.canChangeRole || m.canResetPassword || m.canDelete) && (
              <div className="flex w-full flex-wrap justify-end gap-2">
                {m.canChangeRole && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={changingRole === m.id}
                    onClick={() => void changeRole(m)}
                    aria-label={m.role === "admin" ? `Quitar administrador a ${m.name}` : `Hacer administrador a ${m.name}`}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {changingRole === m.id ? "Guardando…" : m.role === "admin" ? "Quitar administrador" : "Hacer administrador"}
                  </Button>
                )}
                {m.canResetPassword && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={resetting === m.id}
                    onClick={() => void resetPassword(m)}
                    aria-label={`Contraseña nueva para ${m.name}`}
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    {resetting === m.id ? "Guardando…" : "Contraseña nueva"}
                  </Button>
                )}
                {m.canDelete && (
                  confirming === m.id ? (
                    <span className="flex items-center gap-1.5">
                      <Button
                        variant="destructive"
                        size="sm"
                        disabled={deleting === m.id}
                        onClick={() => void remove(m)}
                      >
                        {deleting === m.id ? "Eliminando…" : "Confirmar baja"}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={deleting === m.id}
                        onClick={() => setConfirming(null)}
                      >
                        Cancelar
                      </Button>
                    </span>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-danger-text"
                      onClick={() => setConfirming(m.id)}
                      aria-label={`Eliminar a ${m.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Eliminar
                    </Button>
                  )
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
