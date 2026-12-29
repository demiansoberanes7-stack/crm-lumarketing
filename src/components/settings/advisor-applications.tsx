"use client";

import { useCallback, useEffect, useState } from "react";
import { UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { confirmAction } from "@/components/ui/confirm";
import type { AdvisorApplicationDto } from "@/lib/advisor-application";
import { whatsappLink } from "@/lib/whatsapp-link";

/** Quienes pidieron ser asesores desde la página del inventario. Sin ninguno, no ocupa lugar. */
export function AdvisorApplications({ version, onAccept }: { /** Cambia al crear una cuenta: la solicitud aceptada sale de la lista. */ version: number; onAccept: (application: AdvisorApplicationDto) => void }) {
  const [items, setItems] = useState<AdvisorApplicationDto[]>([]);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const res = await fetch("/api/settings/team/solicitudes").catch(() => null);
    const data = res?.ok ? await res.json().catch(() => null) as { applications?: AdvisorApplicationDto[] } | null : null;
    if (data?.applications) setItems(data.applications);
  }, []);
  useEffect(() => { void load(); }, [load, version]);

  async function discard(item: AdvisorApplicationDto) {
    if (!(await confirmAction({ title: `¿Descartar la solicitud de ${item.name}?`, description: "Sale de esta lista y no se crea ninguna cuenta.", confirmLabel: "Descartar", tone: "danger" }))) return;
    const res = await fetch(`/api/settings/team/solicitudes/${item.id}`, { method: "DELETE" }).catch(() => null);
    setError(res?.ok ? "" : "No se pudo descartar. Inténtalo de nuevo.");
    await load();
  }

  if (items.length === 0) return null;
  return (
    <Card data-advisor-applications>
      <CardHeader>
        <CardTitle>Quieren ser asesores ({items.length})</CardTitle>
        <CardDescription>Llegaron desde la página del inventario. Todavía no tienen cuenta.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
        <ul className="space-y-3">{items.map((item) => {
          const chat = whatsappLink(item.phone);
          return (
            <li key={item.id} className="rounded-lg border p-3 text-sm">
              <p className="font-semibold">{item.name}</p>
              <p className="break-words text-text-2">{item.phone} · {item.email}</p>
              {(item.zone || item.experience) && <p className="text-text-2">{[item.zone, item.experience].filter(Boolean).join(" · ")}</p>}
              {item.message && <p className="mt-1 whitespace-pre-wrap break-words">{item.message}</p>}
              <div className="mt-2 flex flex-wrap gap-2">
                <Button className="h-11" onClick={() => onAccept(item)}><UserPlus className="h-4 w-4" aria-hidden />Agregar al equipo</Button>
                {chat && <a href={chat} target="_blank" rel="noreferrer" className="inline-flex h-11 items-center rounded-lg border border-border-strong px-4 font-semibold hover:border-foreground">WhatsApp</a>}
                <Button variant="ghost" className="h-11 text-danger-text" onClick={() => void discard(item)}>Descartar</Button>
              </div>
            </li>
          );
        })}</ul>
      </CardContent>
    </Card>
  );
}
