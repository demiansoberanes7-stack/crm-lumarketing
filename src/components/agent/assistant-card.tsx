"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CAPABILITIES, CAPABILITY_KEYS, LEVEL_LABEL, levelsFor, type CapabilityKey, type CapabilityLevels, type Level } from "@/lib/assistant/capabilities";

const ENDPOINT = "/api/settings/assistant";

/** Qué puede hacer la IA de Inicio. No aparece si la función está apagada en la instancia. */
export function AssistantCard() {
  const [levels, setLevels] = useState<CapabilityLevels | null>(null);
  const [saving, setSaving] = useState<CapabilityKey | null>(null);
  const [error, setError] = useState("");
  const [failed, setFailed] = useState(false);

  const load = () => {
    setFailed(false);
    void fetch(ENDPOINT).then(async (response) => {
      if (response.ok) setLevels(((await response.json()) as { levels: CapabilityLevels }).levels);
      else if (response.status !== 404) setFailed(true);
    }).catch(() => setFailed(true));
  };
  useEffect(load, []);

  async function change(capability: CapabilityKey, level: Level) {
    setSaving(capability);
    setError("");
    const response = await fetch(ENDPOINT, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ capability, level }) }).catch(() => null);
    const data = response?.ok ? await response.json().catch(() => null) as { levels: CapabilityLevels } | null : null;
    if (data) setLevels(data.levels);
    else setError(`No se guardó el cambio en «${CAPABILITIES[capability].label}». Inténtalo de nuevo.`);
    setSaving(null);
  }

  if (failed) return <Card><CardContent className="p-4 text-sm"><p role="alert" className="text-danger-text">No se pudo leer qué puede hacer la IA de Inicio. <button type="button" className="min-h-11 underline" onClick={load}>Reintentar</button></p></CardContent></Card>;
  if (!levels) return null;
  return (
    <Card data-assistant>
      <CardHeader>
        <CardTitle>Qué puede hacer la IA de Inicio</CardTitle>
        <CardDescription>
          Es la que ayuda a tu equipo, no la que contesta a los clientes. Cada persona solo puede pedirle lo que su cuenta ya permite, y el cambio aplica de inmediato.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {CAPABILITY_KEYS.map((key) => (
            <li key={key} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
              <label htmlFor={`ia-${key}`} className="min-w-0">
                <span className="block text-sm font-semibold">{CAPABILITIES[key].label}</span>
                <span className="block text-xs text-text-2">{CAPABILITIES[key].description}</span>
              </label>
              <select id={`ia-${key}`} value={levels[key]} disabled={saving !== null} onChange={(event) => void change(key, event.target.value as Level)}
                className="min-h-11 w-full shrink-0 rounded-md border bg-background px-3 text-sm disabled:opacity-60 sm:w-36">
                {levelsFor(key).map((level) => <option key={level} value={level}>{LEVEL_LABEL[level]}</option>)}
              </select>
            </li>
          ))}
        </ul>
        {error && <p role="alert" className="mt-2 text-sm text-danger-text">{error}</p>}
      </CardContent>
    </Card>
  );
}
