"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { signOut } from "@/lib/auth/client";
import { wipeDevice } from "@/lib/device-cache";
import { forgetThisDevice } from "@/lib/push-client";

/** Cierra la sesión y borra lo guardado en el dispositivo, igual que el menú del CRM. */
export function SignOutButton() {
  const [busy, setBusy] = useState(false);
  async function leave() {
    setBusy(true);
    await forgetThisDevice().catch(() => undefined);
    await signOut().catch(() => null);
    await wipeDevice();
    window.location.assign("/login");
  }
  return <Button className="h-11 w-full" disabled={busy} onClick={() => void leave()}>{busy ? "Cerrando…" : "Cerrar sesión"}</Button>;
}
