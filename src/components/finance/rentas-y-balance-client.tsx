"use client";

import { useEffect, useState } from "react";
import { BalanceClient } from "./balance-client";
import { RentasClient } from "./rentas-client";

type Tab = "rentas" | "balance" | "resumen";

interface ResumenData {
  rentas: {
    contratos: number;
    rentaMensual: number;
    cobrado: number;
    porCobrar: number;
  };
  balance: { ingresos: number; egresos: number; balance: number };
}

function Resumen() {
  const [data, setData] = useState<ResumenData | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    void (async () => {
      try {
        const [rentasRes, balanceRes] = await Promise.all([
          fetch("/api/rentas/contratos"),
          fetch("/api/finances/balance"),
        ]);
        if (!rentasRes.ok || !balanceRes.ok) throw new Error("No se pudo cargar el resumen");
        const rentas = (await rentasRes.json()) as { resumen: ResumenData["rentas"] };
        const balance = (await balanceRes.json()) as { balance: ResumenData["balance"] };
        setData({ rentas: rentas.resumen, balance: balance.balance });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Error desconocido");
      }
    })();
  }, []);

  return (
    <div data-module="resumen">
      {error && <p role="alert">{error}</p>}
      {data && (
        <dl data-resumen-rentas-y-balance>
          <div><dt>Contratos de renta</dt><dd>{data.rentas.contratos}</dd></div>
          <div><dt>Renta mensual</dt><dd>{data.rentas.rentaMensual}</dd></div>
          <div><dt>Rentas cobradas</dt><dd>{data.rentas.cobrado}</dd></div>
          <div><dt>Rentas por cobrar</dt><dd>{data.rentas.porCobrar}</dd></div>
          <div><dt>Ingresos del periodo</dt><dd>{data.balance.ingresos}</dd></div>
          <div><dt>Egresos del periodo</dt><dd>{data.balance.egresos}</dd></div>
          <div><dt>Balance</dt><dd>{data.balance.balance}</dd></div>
        </dl>
      )}
    </div>
  );
}

export function RentasYBalanceClient() {
  const [tab, setTab] = useState<Tab>("rentas");

  return (
    <div data-module="rentas-y-balance">
      <nav role="tablist" aria-label="Secciones de Rentas y Balance" data-rentas-tabs>
        <button type="button" role="tab" aria-selected={tab === "rentas"} data-rentas-tab="rentas" onClick={() => setTab("rentas")}>
          Rentas
        </button>
        <button type="button" role="tab" aria-selected={tab === "balance"} data-rentas-tab="balance" onClick={() => setTab("balance")}>
          Balance
        </button>
        <button type="button" role="tab" aria-selected={tab === "resumen"} data-rentas-tab="resumen" onClick={() => setTab("resumen")}>
          Resumen
        </button>
      </nav>
      <section role="tabpanel" data-rentas-panel={tab}>
        {tab === "rentas" ? <RentasClient /> : tab === "balance" ? <BalanceClient /> : <Resumen />}
      </section>
    </div>
  );
}
