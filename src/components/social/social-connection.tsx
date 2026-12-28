"use client";

import Link from "next/link";
import { useState } from "react";
import { Link2 } from "lucide-react";
import { taskRequest } from "@/components/tasks/api";
import { Button, buttonVariants } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm";
import type { SocialBoard, SocialConnection } from "@/lib/social-posts";
import { cn } from "@/lib/utils";

const URL_BASE = "/api/settings/social";

/** Dónde se publica. Solo el propietario lo conecta o lo cambia. */
export function SocialConnectionCard({ board, onChange }: { board: SocialBoard; onChange: () => void }) {
  const [pages, setPages] = useState<SocialConnection[] | null>(null);
  const [pageId, setPageId] = useState("");
  const [instagram, setInstagram] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { connection } = board;
  const chosen = pages?.find((page) => page.pageId === pageId) ?? null;

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await task(); } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo conectar."); }
    setBusy(false);
  }
  const choose = () => run(async () => {
    const found = await taskRequest<{ pages: SocialConnection[] }>(URL_BASE);
    setPages(found.pages);
    setPageId(connection?.pageId ?? found.pages[0]?.pageId ?? "");
    setInstagram(connection ? connection.instagramId !== null : true);
  });
  const save = () => run(async () => {
    await taskRequest(URL_BASE, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ pageId, instagram: instagram && Boolean(chosen?.instagramId) }) });
    setPages(null);
    onChange();
  });
  async function disconnect() {
    if (!(await confirmAction({ title: "¿Desconectar la página?", description: "Ya no se podrá publicar desde el CRM. Lo que ya salió se queda en Facebook e Instagram.", confirmLabel: "Desconectar" }))) return;
    await run(async () => { await taskRequest(URL_BASE, { method: "DELETE" }); onChange(); });
  }

  return (
    <section data-social-connection aria-label="Conexión con Meta" className="rounded-2xl border bg-card p-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand text-brand-fg"><Link2 className="h-5 w-5" aria-hidden /></span>
        <div className="min-w-0 flex-1">
          {connection ? (
            <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
              <div><dt className="text-text-2">Página de Facebook</dt><dd className="font-medium [overflow-wrap:anywhere]">{connection.pageName}</dd></div>
              <div><dt className="text-text-2">Instagram</dt><dd className="font-medium [overflow-wrap:anywhere]">{connection.instagramId ? `@${connection.instagramName ?? connection.instagramId}` : "Sin conectar"}</dd></div>
            </dl>
          ) : (
            <>
              <p className="font-medium">Conecta tu página para publicar</p>
              <p className="text-sm text-text-2">{!board.canConnect ? "Lo hace el propietario del negocio. Mientras tanto puedes preparar borradores." : board.ready ? "Elige la página y revisa su cuenta de Instagram. Mientras tanto puedes preparar borradores." : "Primero guarda la clave de Meta en la tarjeta de Meta Ads. Mientras tanto puedes preparar borradores."}</p>
            </>
          )}
        </div>
        {board.canConnect && !pages ? (
          <div className="flex flex-wrap gap-2 max-sm:w-full">
            {!board.ready ? <Link href="/settings/marketing" className={cn(buttonVariants(), "max-md:h-11")}>Ir a Marketing</Link> : (
              <Button type="button" variant={connection ? "outline" : "default"} className="max-md:h-11" disabled={busy} onClick={() => void choose()}>{busy ? "Consultando a Meta…" : connection ? "Cambiar" : "Conectar página"}</Button>
            )}
            {connection ? <Button type="button" variant="ghost" className="max-md:h-11" disabled={busy} onClick={() => void disconnect()}>Desconectar</Button> : null}
          </div>
        ) : null}
      </div>
      {pages ? (
        <div className="mt-4 space-y-4 border-t pt-4">
          {pages.length === 0 ? <p className="text-sm">La clave de Meta no tiene páginas asignadas. Asígnale tu página al usuario del sistema en Meta Business y vuelve a intentarlo.</p> : <>
            <div>
              <label htmlFor="social-page" className="text-sm font-medium">Página de Facebook</label>
              <select id="social-page" className="mt-1 h-11 w-full rounded-md border bg-background px-3 text-sm" value={pageId} onChange={(event) => setPageId(event.target.value)}>
                {pages.map((page) => <option key={page.pageId} value={page.pageId}>{page.pageName}</option>)}
              </select>
            </div>
            {chosen?.instagramId ? (
              <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-primary" checked={instagram} onChange={(event) => setInstagram(event.target.checked)} /><span>Publicar también en Instagram <strong className="[overflow-wrap:anywhere]">@{chosen.instagramName ?? chosen.instagramId}</strong></span></label>
            ) : <p className="text-sm text-text-2">Esta página no muestra una cuenta de Instagram. Debe ser profesional, estar ligada a la página y la clave necesita permiso de Instagram.</p>}
          </>}
          <div className="flex flex-wrap gap-2">
            {pages.length > 0 ? <Button type="button" className="max-md:h-11" disabled={busy || !pageId} onClick={() => void save()}>{busy ? "Conectando…" : "Guardar conexión"}</Button> : null}
            <Button type="button" variant="outline" className="max-md:h-11" disabled={busy} onClick={() => setPages(null)}>Volver</Button>
          </div>
        </div>
      ) : null}
      {error ? <p role="alert" className="mt-3 text-sm text-danger-text">{error}</p> : null}
    </section>
  );
}
