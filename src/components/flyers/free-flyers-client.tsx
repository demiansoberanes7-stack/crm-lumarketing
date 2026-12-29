"use client";

import { useRemembered } from "@/lib/remembered";
import { Loading } from "@/components/ui/loading";
import { EmptyState } from "@/components/ui/empty-state";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Copy, Megaphone, Pencil, Trash2 } from "lucide-react";
import { request } from "@/components/catalog/flyer-editor-shell";
import { FlyerPreview } from "@/components/catalog/flyer-preview";
import { FreeFlyerEditor, freeFlyerPhotoUrl } from "@/components/flyers/free-flyer-editor";
import { LoadError } from "@/components/load-error";
import { ModuleSearch } from "@/components/module-search";
import { PageHeader } from "@/components/page-header";
import { AddButton } from "@/components/ui/add-button";
import { Button } from "@/components/ui/button";
import { FREE_FLYER_NAME_MAX, type SavedFreeFlyer } from "@/lib/flyer/free";
import { freeArt } from "@/lib/flyer/layout";
import type { FlyerLogo } from "@/lib/flyer/pen";
import { matchesAllTerms } from "@/lib/search";

export function FreeFlyersClient() {
  const [flyers, setFlyers] = useRemembered<SavedFreeFlyer[] | null>("volantes", null);
  const [business, setBusiness] = useRemembered<{ name: string; logo: FlyerLogo | null }>("volantes-empresa", { name: "", logo: null });
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<SavedFreeFlyer | "new" | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const data = await request<{ flyers: SavedFreeFlyer[]; business: { name: string; logo: FlyerLogo | null } }>("/api/volantes");
      setBusiness(data.business);
      setFlyers(data.flyers);
    }
    catch { setFailed(true); }
  }, [setBusiness, setFlyers]);
  useEffect(() => { void load(); }, [load]);

  const filtered = useMemo(() => (flyers ?? []).filter((flyer) =>
    matchesAllTerms(query, { text: [flyer.name, ...flyer.designs.flatMap((design) => [design.title, design.brand, design.adv])], phone: flyer.designs[0]?.tel })
  ), [flyers, query]);

  const put = (flyer: SavedFreeFlyer) => setFlyers((previous) => [flyer, ...(previous ?? []).filter((item) => item.id !== flyer.id)]);

  async function act(action: () => Promise<void>) {
    setBusy(true); setError("");
    try { await action(); } catch (cause) { setError((cause as Error).message); } finally { setBusy(false); }
  }

  const duplicate = (flyer: SavedFreeFlyer) => act(async () => {
    const name = `${flyer.name.slice(0, FREE_FLYER_NAME_MAX - 8)} (copia)`;
    put((await request<{ flyer: SavedFreeFlyer }>("/api/volantes", "POST", { name, designs: flyer.designs })).flyer);
  });
  const remove = (id: string) => act(async () => {
    await request(`/api/volantes/${id}`, "DELETE");
    setFlyers((previous) => previous?.filter((flyer) => flyer.id !== id) ?? null);
    setDeleting(null);
  });

  return <div className="flex h-full flex-col">
    <PageHeader module="Comercial · Publicidad" title="Volantes" description="Diseña volantes de cualquier tema con tus textos, colores y foto. El QR abre el WhatsApp que escribas."
      actions={<AddButton disabled={flyers === null} onClick={() => setEditing("new")}>Crear volante</AddButton>} />
    <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
      {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
      {failed ? <LoadError message="No se pudieron cargar los volantes." detail="Reintenta para ver los que tienes guardados." onRetry={() => void load()} />
        : flyers === null ? <Loading kind="cards" rows={3} label="Cargando volantes…" />
        : flyers.length === 0 ? <EmptyState icon={Megaphone} title="Aún no hay volantes" description="Los de propiedades se crean desde Inventario, en Descargar." action={<AddButton onClick={() => setEditing("new")}>Crear volante</AddButton>} /> : <>
          <ModuleSearch value={query} onChange={setQuery} placeholder="Buscar por nombre, título o contacto…" resultCount={filtered.length} />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filtered.map((flyer) => <article key={flyer.id} data-volante-id={flyer.id} className="overflow-hidden rounded-xl border bg-card">
              <button type="button" onClick={() => setEditing(flyer)} aria-label={`Abrir ${flyer.name}`} className="block w-full border-b bg-subtle p-4">
                <FlyerPreview arts={flyer.designs.slice(0, 1).map((design) => freeArt(design, business.logo))} selected={0} only onSelect={() => undefined} photoUrl={freeFlyerPhotoUrl} className="mx-auto h-56 w-auto" />
              </button>
              <div className="space-y-2 p-3">
                <div><p className="truncate text-sm font-semibold">{flyer.name}</p><p className="text-xs text-muted-foreground">{new Date(flyer.updatedAt).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" })}</p></div>
                {deleting === flyer.id ? <div className="flex items-center gap-2"><span className="mr-auto text-xs">¿Eliminar?</span><Button size="sm" variant="ghost" onClick={() => setDeleting(null)} disabled={busy}>No</Button><Button size="sm" variant="destructive" onClick={() => void remove(flyer.id)} disabled={busy}>Sí, eliminar</Button></div>
                  : <div className="flex items-center gap-1"><Button size="sm" variant="outline" className="mr-auto" onClick={() => setEditing(flyer)}><Pencil className="h-3.5 w-3.5" /> Editar</Button>
                    <Button size="sm" variant="ghost" title="Duplicar" aria-label={`Duplicar ${flyer.name}`} onClick={() => void duplicate(flyer)} disabled={busy}><Copy className="h-4 w-4" /></Button>
                    <Button size="sm" variant="ghost" title="Eliminar" aria-label={`Eliminar ${flyer.name}`} onClick={() => setDeleting(flyer.id)} disabled={busy}><Trash2 className="h-4 w-4" /></Button></div>}
              </div>
            </article>)}
          </div>
        </>}
    </div>
    {editing && <FreeFlyerEditor business={business} initial={editing === "new" ? null : editing} onSaved={put} onClose={() => setEditing(null)} />}
  </div>;
}
