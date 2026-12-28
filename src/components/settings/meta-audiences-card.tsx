"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm";
import { DataFields } from "@/components/ui/data-fields";
import { Label } from "@/components/ui/label";
import type { AudiencesView } from "@/server/meta-audiences/service";

const URL_BASE = "/api/settings/meta-audiences";
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" }) : "Pendiente");

/** Un segmento del CRM como público de Meta, solo con quien dio permiso para anuncios. */
export function MetaAudiencesCard() {
  const [view, setView] = useState<AudiencesView | null>(null);
  const [segmentId, setSegmentId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async (method: "GET" | "POST" | "PUT" | "DELETE", id?: string) => {
    setBusy(true);
    setError(null);
    const res = await fetch(URL_BASE, { method, ...(id ? { headers: { "content-type": "application/json" }, body: JSON.stringify({ segmentId: id }) } : {}) }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (res?.ok && data) { setView(data as AudiencesView); setSegmentId(""); }
    else setError(data?.error?.message ?? "No se pudo conectar con el CRM. Inténtalo de nuevo.");
    setBusy(false);
  };
  useEffect(() => { void load("GET"); }, []);

  const free = view?.segments.filter((segment) => !view.audiences.some((audience) => audience.segmentId === segment.id)) ?? [];
  const chosen = free.find((segment) => segment.id === segmentId);
  const create = async () => {
    if (!chosen) return;
    if (await confirmAction({
      title: `¿Mandar «${chosen.name}» a Meta?`,
      description: "Van el teléfono y el correo, cifrados, de quienes dieron permiso para anuncios. No van nombres, presupuesto ni crédito.",
      confirmLabel: "Mandar a Meta",
    })) await load("POST", chosen.id);
  };
  const remove = async (id: string, name: string) => {
    if (await confirmAction({ title: `¿Quitar «${name}» de Meta?`, description: "El público se borra de tu cuenta publicitaria y los anuncios que lo usen dejan de alcanzarlo. El segmento del CRM se queda.", confirmLabel: "Quitar de Meta", tone: "danger" })) await load("DELETE", id);
  };

  return (
    <section aria-labelledby="meta-audiences-title" className="space-y-4 rounded-xl border bg-card p-4 shadow-sm sm:p-6">
      <h3 id="meta-audiences-title" className="flex items-center gap-2 font-semibold text-info-text">
        <span className="rounded-md bg-info-tint p-1"><UsersRound className="h-4 w-4" aria-hidden /></span>
        Públicos de Meta
      </h3>
      <p className="text-sm text-text-2">Muestra tus anuncios a la gente de un segmento. Solo entra quien aceptó ver tus anuncios, y sale si retira su permiso.</p>
      {error && <p role="alert" className="text-sm text-danger-text">{error} {!view && <button type="button" className="min-h-11 font-semibold underline" onClick={() => void load("GET")}>Reintentar</button>}</p>}
      {view && !view.ready && <p className="text-sm text-text-2">Primero guarda el token y la cuenta en la tarjeta de Meta Ads, aquí arriba.</p>}

      {view && view.audiences.length > 0 && (
        <>
          <ul className="divide-y rounded-lg border">
            {view.audiences.map((audience) => (
              <li key={audience.segmentId} className="space-y-2 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="min-w-0 break-words text-sm font-semibold">{audience.name}</p>
                  <Button variant="ghost" disabled={busy} aria-label={`Quitar ${audience.name} de Meta`} onClick={() => void remove(audience.segmentId, audience.name)}>Quitar</Button>
                </div>
                <DataFields columns={2} items={[{ label: "Personas enviadas", value: audience.sent.toLocaleString("es-MX") }, { label: "Última actualización", value: when(audience.syncedAt) }]} />
                {audience.error && <p role="alert" className="text-sm text-danger-text">{audience.error}</p>}
              </li>
            ))}
          </ul>
          <Button variant="outline" disabled={busy || !view.ready} onClick={() => void load("PUT")}>{busy ? "Actualizando…" : "Actualizar ahora"}</Button>
        </>
      )}

      {view?.ready && (free.length > 0 ? (
        <div className="space-y-3">
          <div>
            <Label htmlFor="meta-audience-segment">Segmento</Label>
            <select id="meta-audience-segment" className="h-11 w-full rounded-md border bg-background px-3 text-sm sm:h-10" value={segmentId} onChange={(event) => setSegmentId(event.target.value)}>
              <option value="">Elige un segmento</option>
              {free.map((segment) => <option key={segment.id} value={segment.id}>{segment.name}</option>)}
            </select>
            {chosen && <p className="mt-1 text-sm text-text-2">{chosen.allowed.toLocaleString("es-MX")} de {chosen.people.toLocaleString("es-MX")} {chosen.people === 1 ? "persona dio" : "personas dieron"} permiso para anuncios.</p>}
          </div>
          <Button disabled={busy || !chosen || chosen.allowed === 0} onClick={() => void create()}>{busy ? "Enviando…" : "Crear público en Meta"}</Button>
        </div>
      ) : view.segments.length === 0 && <p className="text-sm text-text-2">Primero guarda un segmento en <Link href="/segmentos" className="underline underline-offset-4">Segmentos</Link>.</p>)}
      <p className="text-xs text-text-2">El permiso se pide con la casilla de <Link href="/settings/reparto" className="underline">Reparto de prospectos</Link> o se registra en <Link href="/settings/consents" className="underline">Consentimientos</Link>. Un anuncio de vivienda hacia Estados Unidos, Canadá o Europa tiene reglas especiales de Meta.</p>
    </section>
  );
}
