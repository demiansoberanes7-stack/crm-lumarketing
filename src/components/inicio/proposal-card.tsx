"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { Proposal, ProposalStatus } from "@/lib/assistant/capabilities";

const ENDED: Record<Exclude<ProposalStatus, "propuesta">, { text: string; tone: string }> = {
  ejecutando: { text: "Se está haciendo. Vuelve a abrir la conversación para ver cómo terminó.", tone: "text-text-2" },
  hecha: { text: "Hecho.", tone: "text-success-text" },
  descartada: { text: "Descartado. No se hizo ningún cambio.", tone: "text-text-2" },
  fallida: { text: "No se pudo hacer.", tone: "text-danger-text" },
  vencida: { text: "Pasó más de un día sin respuesta. Pídelo otra vez si aún lo necesitas.", tone: "text-text-2" },
};

/** Lo que la IA quiere hacer y espera permiso. Nada ocurre hasta pulsar «Hacer». */
export function ProposalCard({ initial }: { initial: Proposal }) {
  const [proposal, setProposal] = useState(initial);
  const [busy, setBusy] = useState<"hacer" | "descartar" | null>(null);
  const [error, setError] = useState("");

  async function decide(decision: "hacer" | "descartar") {
    if (busy) return;
    setBusy(decision);
    setError("");
    const res = await fetch(`/api/inicio/acciones/${proposal.id}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ decision }),
    }).catch(() => null);
    const data = await res?.json().catch(() => null) as { proposal?: Proposal; error?: { message?: string } } | null;
    if (res?.ok && data?.proposal) setProposal(data.proposal);
    // Repetir es seguro: el servidor nunca hace dos veces la misma propuesta.
    else setError(data?.error?.message ?? "No hubo respuesta. Vuelve a intentarlo: no se hará dos veces.");
    setBusy(null);
  }

  const ended = proposal.status === "propuesta" ? null : ENDED[proposal.status];
  return (
    <div className="flex justify-start" data-proposal={proposal.status}>
      <div className="w-full max-w-[85%] space-y-3 rounded-2xl border bg-card p-4 text-sm">
        <p className="text-xs font-semibold text-text-2">{proposal.label}</p>
        <p className="whitespace-pre-wrap break-words">{proposal.summary}</p>
        {ended ? <p role="status" className={ended.tone}>{proposal.result ?? ended.text}</p> : (
          <div className="flex flex-wrap gap-2">
            <Button className="min-h-11" disabled={busy !== null} onClick={() => void decide("hacer")}>{busy === "hacer" ? "Haciendo…" : "Hacer"}</Button>
            <Button className="min-h-11" variant="outline" disabled={busy !== null} onClick={() => void decide("descartar")}>Descartar</Button>
          </div>
        )}
        {error && <p role="alert" className="text-danger-text">{error}</p>}
      </div>
    </div>
  );
}
