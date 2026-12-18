"use client";

import { useRouter } from "next/navigation";

export function IntegrationModeSelector({ mode, wordpressAllowed = true }: { mode: "wordpress" | "web"; wordpressAllowed?: boolean }) {
  const router = useRouter();
  return <label className="flex items-center gap-2 text-sm font-medium">
    <span>Integración</span>
    <select value={mode} onChange={(event) => router.push(event.target.value === "web" ? "/settings/portales" : "/settings/integrations")} className="h-10 rounded-md border bg-card px-3 text-sm">
      {wordpressAllowed && <option value="wordpress">WordPress Connect</option>}
      <option value="web">Vinculación de Web</option>
    </select>
  </label>;
}
