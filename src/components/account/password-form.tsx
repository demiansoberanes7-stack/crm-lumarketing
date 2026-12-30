"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function PasswordForm() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSaved(false);
    if (next.length < 8) return setError("La contraseña nueva debe tener al menos 8 caracteres.");
    if (next !== repeat) return setError("Las dos contraseñas nuevas no coinciden.");
    setError(null);
    setSaving(true);
    const res = await fetch("/api/account/password", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ currentPassword: current, newPassword: next }),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "No se pudo cambiar la contraseña.");
      return;
    }
    setCurrent("");
    setNext("");
    setRepeat("");
    setSaved(true);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Cambiar contraseña</CardTitle>
        <CardDescription>Al guardarla se cierran tus sesiones en otros dispositivos y se desconectan los asistentes de IA (con sus tokens) y los sitios de WordPress que usan tu clave personal: tendrás que generar una clave nueva en Ajustes → Integraciones.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="current-password">Contraseña actual</Label>
            <Input id="current-password" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="new-password">Contraseña nueva</Label>
            <Input id="new-password" type="password" autoComplete="new-password" required maxLength={128} placeholder="mínimo 8 caracteres" value={next} onChange={(e) => setNext(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="repeat-password">Repite la contraseña nueva</Label>
            <Input id="repeat-password" type="password" autoComplete="new-password" required maxLength={128} value={repeat} onChange={(e) => setRepeat(e.target.value)} />
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {saved && <p role="status" className="text-sm text-success-text">Contraseña cambiada.</p>}
          <Button type="submit" disabled={saving}>{saving ? "Guardando…" : "Guardar contraseña"}</Button>
        </form>
      </CardContent>
    </Card>
  );
}
