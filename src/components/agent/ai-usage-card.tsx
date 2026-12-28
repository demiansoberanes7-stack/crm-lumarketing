"use client";

import { useEffect, useState } from "react";
import { DataFields } from "@/components/ui/data-fields";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type Row = { source: string; label: string; model: string; calls: number; failures: number; inputTokens: number; outputTokens: number; averageMs: number };
const number = (value: number) => value.toLocaleString("en-US");

/** Cuánto se usó la IA y cuánto falló. No aparece si la función está apagada. */
export function AiUsageCard() {
  const [data, setData] = useState<{ days: number; rows: Row[] } | null>(null);
  useEffect(() => { void fetch("/api/settings/ai/usage").then((response) => (response.ok ? response.json() : null)).then(setData).catch(() => undefined); }, []);
  if (!data) return null;
  return (
    <div className="px-4 pb-6 sm:px-6"><Card data-ai-usage>
      <CardHeader><CardTitle>Consumo de IA</CardTitle><CardDescription>Últimos {data.days} días. Solo se guardan cuentas, no lo que se escribió.</CardDescription></CardHeader>
      <CardContent>
        {data.rows.length === 0 ? <p className="text-sm text-text-2">Sin uso todavía.</p> : (
          <ul className="divide-y rounded-md bg-subtle px-3 text-sm">{data.rows.map((row) => (
            <li key={`${row.source}-${row.model}`} className="py-3">
              <strong className="font-semibold">{row.label}</strong><span className="block break-all text-xs text-text-2">{row.model}</span>
              <DataFields className="mt-1.5" columns={4} items={[
                { label: "Respuestas", value: number(row.calls) },
                { label: "Tokens", value: number(row.inputTokens + row.outputTokens) },
                { label: "Tiempo promedio", value: `${(row.averageMs / 1000).toFixed(1)} s` },
                { label: "Fallas", value: number(row.failures), tone: row.failures > 0 ? "text-danger-text" : undefined },
              ]} />
            </li>
          ))}</ul>
        )}
      </CardContent>
    </Card></div>
  );
}
