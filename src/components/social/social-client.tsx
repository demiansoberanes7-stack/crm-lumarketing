"use client";

import { Loading } from "@/components/ui/loading";
import { useRemembered } from "@/lib/remembered";
import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Clapperboard, CopyPlus, ExternalLink, Pencil, RotateCcw, Share2, Trash2, X } from "lucide-react";
import { LoadError } from "@/components/load-error";
import { PageHeader } from "@/components/page-header";
import { taskRequest } from "@/components/tasks/api";
import { AddButton } from "@/components/ui/add-button";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { confirmAction, showProblem } from "@/components/ui/confirm";
import { EmptyState } from "@/components/ui/empty-state";
import { addMonthsISO, dayLabelFullISO, monthDaysISO, monthLabelISO } from "@/lib/agenda/view-model";
import { reminderMoment } from "@/lib/reminders";
import { POST_STATES, SOCIAL_CHANNELS, SOCIAL_KINDS, type PostState, type SocialBoard, type SocialChannel, type SocialPostDto } from "@/lib/social-posts";
import { dayIsoInTz, timeInTz } from "@/lib/time/slots";
import { cn } from "@/lib/utils";
import { SocialConnectionCard } from "./social-connection";
import { AdsPanel } from "./ads-panel";
import { SocialPostDialog } from "./social-post-dialog";

const URL_BASE = "/api/publicaciones";
const FILTERS = [
  { id: "todas", label: "Todas" },
  { id: "programada", label: "Programadas" },
  { id: "borrador", label: "Borradores" },
  { id: "publicada", label: "Publicadas" },
  { id: "error", label: "Con error" },
] as const;
type Filter = (typeof FILTERS)[number]["id"];
const STATE_BADGE: Record<PostState, "default" | "secondary" | "success" | "warning" | "destructive"> = {
  error: "destructive", enviando: "warning", programada: "default", borrador: "secondary", publicada: "success",
};
/** Color del punto en el calendario; el texto dice lo mismo. */
const STATE_DOT: Record<PostState, string> = {
  error: "bg-danger-text", enviando: "bg-warning-text", programada: "bg-brand", borrador: "bg-text-3", publicada: "bg-success-text",
};
const CHANNEL_STATUS = { off: "", draft: "", waiting: "en espera", sending: "enviando", scheduled: "programada", published: "publicada", failed: "no salió" } as const;

const title = (post: SocialPostDto) => post.body.split("\n")[0]?.trim() || post.productName || (post.kind === "post" ? "Publicación sin texto" : SOCIAL_KINDS[post.kind].label);
const moment = (post: SocialPostDto) => post.scheduledAt ?? post.createdAt;

export function SocialClient() {
  const [board, setBoard] = useRemembered<SocialBoard | null>("publicaciones", null);
  const [view, setView] = useState<"contenido" | "anuncios">("contenido");
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<Filter>("todas");
  const [month, setMonth] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [editing, setEditing] = useState<SocialPostDto | "new" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setBoard(await taskRequest<SocialBoard>(URL_BASE));
      setFailed(false);
    } catch { setFailed(true); }
  }, [setBoard]);

  // Mientras algo se está enviando se revisa seguido; si no, cada minuto.
  const sending = board?.posts.some((post) => post.state === "enviando") ?? false;
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === "visible") void load(); };
    const timer = window.setInterval(refresh, sending ? 3_000 : 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [load, sending]);

  async function act(post: SocialPostDto, run: () => Promise<unknown>) {
    setBusy(post.id);
    try { await run(); } catch (error) { void showProblem("No se pudo completar", error instanceof Error ? error.message : undefined); }
    await load();
    setBusy(null);
  }
  const send = (post: SocialPostDto, action: string) => taskRequest(`${URL_BASE}/${post.id}/${action}`, { method: "POST" });

  async function cancel(post: SocialPostDto) {
    if (await confirmAction({ title: "¿Cancelar la programación?", description: "No se publicará. Se queda aquí como borrador.", confirmLabel: "Cancelar programación" })) await act(post, () => send(post, "cancelar"));
  }
  async function retry(post: SocialPostDto) {
    const names = (Object.keys(SOCIAL_CHANNELS) as SocialChannel[]).filter((channel) => post.channels[channel].status === "failed").map((channel) => SOCIAL_CHANNELS[channel]).join(" y ");
    if (await confirmAction({ title: `¿Volver a enviar a ${names}?`, description: "Antes revisa que no haya salido ya, para no publicarla dos veces.", confirmLabel: "Reintentar" })) await act(post, () => send(post, "reintentar"));
  }
  /** Abre la copia lista para cambiarla: otra red, otro texto u otra fecha. */
  async function reuse(post: SocialPostDto) {
    setBusy(post.id);
    try {
      const requestKey = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 14)}`;
      const { id } = await taskRequest<{ id: string }>(`${URL_BASE}/${post.id}/reusar`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ requestKey }) });
      const fresh = await taskRequest<SocialBoard>(URL_BASE);
      setBoard(fresh);
      setEditing(fresh.posts.find((item) => item.id === id) ?? null);
    } catch (error) { void showProblem("No se pudo copiar", error instanceof Error ? error.message : undefined); }
    setBusy(null);
  }
  async function remove(post: SocialPostDto) {
    const out = Object.values(post.channels).some((channel) => channel.status === "published");
    if (await confirmAction({
      title: "¿Eliminar esta publicación?",
      description: out ? "Se quita del CRM. En Facebook e Instagram se queda publicada." : "Se borra del CRM y ya no se publicará.",
      confirmLabel: "Eliminar", tone: "danger",
    })) await act(post, () => taskRequest(`${URL_BASE}/${post.id}`, { method: "DELETE" }));
  }

  const timezone = board?.timezone ?? "America/Mexico_City";
  const today = dayIsoInTz(new Date(), timezone);
  const anchor = month ?? today;
  const dayOf = (post: SocialPostDto) => dayIsoInTz(new Date(moment(post)), timezone);
  const matching = (id: Filter) => (board?.posts ?? []).filter((post) => id === "todas" || post.state === id || (id === "programada" && post.state === "enviando"));
  const inFilter = matching(filter);
  const visible = day ? inFilter.filter((post) => dayOf(post) === day) : inFilter;

  return <>
    {editing && board ? (
      <SocialPostDialog post={editing === "new" ? null : editing} board={board} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load(); }} />
    ) : null}
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        module="Comercial"
        title="ADS"
        description="Publicaciones, reels e historias de tu Facebook e Instagram, y los resultados de tus anuncios"
        actions={<AddButton full disabled={!board} onClick={() => setEditing("new")}>Crear publicación</AddButton>}
      />
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="mx-auto max-w-5xl space-y-5">
          {failed && !board ? <LoadError message="No se pudieron cargar las publicaciones." onRetry={() => void load()} /> : !board ? <Loading kind="cards" rows={4} label="Cargando publicaciones…" /> : <>
            {board.canPublish ? (
              <div role="group" aria-label="Qué ver" className="grid grid-cols-2 gap-1 rounded-xl border bg-card p-1 sm:w-fit">
                {([["contenido", "Contenido"], ["anuncios", "Anuncios de paga"]] as const).map(([id, label]) => (
                  <button key={id} type="button" data-ads-view={id} aria-pressed={view === id} onClick={() => setView(id)} className={cn("min-h-11 rounded-lg px-4 text-sm font-medium sm:min-h-9", view === id ? "bg-brand text-brand-fg" : "text-text-2 hover:text-foreground")}>{label}</button>
                ))}
              </div>
            ) : null}
            {view === "anuncios" && board.canPublish ? <AdsPanel /> : <>
            <SocialConnectionCard board={board} onChange={() => void load()} />
            <MonthGrid anchor={anchor} today={today} selected={day} posts={inFilter} dayOf={dayOf} timezone={timezone}
              onSelect={(value) => setDay(value === day ? null : value)} onMove={(delta) => { setMonth(addMonthsISO(anchor, delta)); setDay(null); }} onToday={() => { setMonth(null); setDay(today); }} />
            <div role="group" aria-label="Filtrar publicaciones" className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
              {FILTERS.map(({ id, label }) => (
                <button key={id} type="button" data-social-filter={id} aria-pressed={filter === id} onClick={() => setFilter(id)}
                  className={cn("min-h-11 rounded-xl border px-3 text-[13px] font-medium first:col-span-2 sm:min-h-9 sm:px-3.5", filter === id ? "border-brand bg-brand text-brand-fg" : "border-input bg-card text-text-2 hover:text-foreground")}>
                  {label} <span className="tabular-nums">{matching(id).length}</span>
                </button>
              ))}
            </div>
            {day ? (
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm font-semibold first-letter:uppercase">{dayLabelFullISO(day)}</h2>
                <Button variant="outline" size="sm" className="max-md:h-11" onClick={() => setDay(null)}>Ver todos los días</Button>
              </div>
            ) : null}
            {visible.length > 0 ? (
              <ul className="grid gap-3 lg:grid-cols-2">
                {visible.map((post) => <PostCard key={post.id} post={post} board={board} busy={busy === post.id} onEdit={() => setEditing(post)} onReuse={() => void reuse(post)} onCancel={() => void cancel(post)} onRetry={() => void retry(post)} onRemove={() => void remove(post)} />)}
              </ul>
            ) : board.posts.length === 0 ? (
              <EmptyState icon={Share2} title="Todavía no hay publicaciones" description="Una publicación con fotos, un reel o una historia. Si eliges una propiedad te proponemos el texto y las fotos; tú decides qué cambiar y cuándo sale." action={<AddButton onClick={() => setEditing("new")}>Preparar la primera</AddButton>} />
            ) : (
              <EmptyState icon={Share2} title={day ? "No hay publicaciones ese día" : "No hay nada en este filtro"} action={<Button size="sm" variant="outline" onClick={() => { setFilter("todas"); setDay(null); }}>Ver todas</Button>} />
            )}
            </>}
          </>}
        </div>
      </div>
    </div>
  </>;
}

function MonthGrid({ anchor, today, selected, posts, dayOf, timezone, onSelect, onMove, onToday }: {
  anchor: string;
  today: string;
  selected: string | null;
  posts: SocialPostDto[];
  dayOf: (post: SocialPostDto) => string;
  timezone: string;
  onSelect: (day: string) => void;
  onMove: (delta: number) => void;
  onToday: () => void;
}) {
  const month = anchor.slice(0, 7);
  const days = monthDaysISO(anchor);
  // Las semanas que son enteras del mes siguiente sobran.
  const shown = days.filter((_, index) => days.slice(index - (index % 7), index - (index % 7) + 7).some((value) => value.startsWith(month)));
  return (
    <section aria-label="Calendario de publicaciones" data-social-calendar className="rounded-2xl border bg-card p-3 sm:p-4">
      <div className="flex items-center gap-1">
        <h2 className="min-w-0 flex-1 text-base font-semibold first-letter:uppercase">{monthLabelISO(anchor)}</h2>
        <Button type="button" variant="ghost" size="icon" className="max-md:h-11 max-md:w-11" aria-label="Mes anterior" onClick={() => onMove(-1)}><ChevronLeft className="h-5 w-5" aria-hidden /></Button>
        <Button type="button" variant="outline" size="sm" className="max-md:h-11" onClick={onToday}>Hoy</Button>
        <Button type="button" variant="ghost" size="icon" className="max-md:h-11 max-md:w-11" aria-label="Mes siguiente" onClick={() => onMove(1)}><ChevronRight className="h-5 w-5" aria-hidden /></Button>
      </div>
      <div className="mt-2 grid grid-cols-7 text-center text-xs font-semibold text-text-2" aria-hidden>
        {["L", "M", "M", "J", "V", "S", "D"].map((letter, index) => <span key={index} className="py-1.5">{letter}</span>)}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {shown.map((value) => {
          if (!value.startsWith(month)) return <span key={value} aria-hidden />;
          const own = posts.filter((post) => dayOf(post) === value).sort((a, b) => moment(a).localeCompare(moment(b)));
          return (
            <button key={value} type="button" data-day={value} aria-pressed={value === selected} aria-current={value === today ? "date" : undefined}
              aria-label={`${dayLabelFullISO(value)}, ${own.length === 0 ? "sin publicaciones" : own.length === 1 ? "1 publicación" : `${own.length} publicaciones`}`}
              onClick={() => onSelect(value)}
              className={cn("flex min-h-12 min-w-0 flex-col items-center gap-1 rounded-xl border p-1.5 text-sm tabular-nums sm:min-h-[72px] sm:items-stretch",
                value === selected ? "border-brand bg-brand-tint" : own.length > 0 ? "border-border bg-background hover:bg-accent" : "border-transparent hover:bg-accent")}>
              <span className={cn("grid h-6 w-6 place-items-center rounded-full leading-none", value === today && "bg-brand font-bold text-brand-fg")}>{Number(value.slice(8))}</span>
              <span className="flex gap-[3px] sm:hidden" aria-hidden>{own.slice(0, 3).map((post) => <span key={post.id} className={cn("h-1.5 w-1.5 rounded-full", STATE_DOT[post.state])} />)}</span>
              <span className="hidden min-w-0 flex-col gap-1 sm:flex" aria-hidden>
                {own.slice(0, 2).map((post) => (
                  <span key={post.id} className="flex min-w-0 items-center gap-1 rounded-md bg-secondary px-1.5 py-0.5 text-[11px] font-medium">
                    <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", STATE_DOT[post.state])} />
                    <span className="truncate">{timeInTz(moment(post), timezone)}</span>
                  </span>
                ))}
                {own.length > 2 ? <span className="px-1.5 text-left text-[11px] text-text-2">{own.length - 2} más</span> : null}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function PostCard({ post, board, busy, onEdit, onReuse, onCancel, onRetry, onRemove }: {
  post: SocialPostDto;
  board: SocialBoard;
  busy: boolean;
  onEdit: () => void;
  onReuse: () => void;
  onCancel: () => void;
  onRetry: () => void;
  onRemove: () => void;
}) {
  const channels = (Object.keys(SOCIAL_CHANNELS) as SocialChannel[]).filter((channel) => post.channels[channel].status !== "off");
  const when = reminderMoment(moment(post), board.timezone);
  const label = post.state === "borrador" ? `Creada el ${when}` : post.state === "programada" ? `Sale el ${when}` : post.state === "publicada" ? `Salió el ${when}` : when;
  const removable = post.canEdit || (board.canPublish && post.state !== "enviando");
  return (
    <li data-social-post={post.id} data-state={post.state} className="flex flex-col rounded-2xl border bg-card p-3 sm:p-4">
      <div className="flex items-start gap-3">
        {post.photos[0] ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={post.photos[0].url} alt="" loading="lazy" className="h-20 w-20 shrink-0 rounded-xl object-cover" />
        ) : post.video ? (
          <video src={`${post.video.url}#t=0.1`} muted playsInline preload="metadata" aria-hidden className="h-20 w-20 shrink-0 rounded-xl bg-overlay object-cover" />
        ) : (
          <span className="grid h-20 w-20 shrink-0 place-items-center rounded-xl bg-brand text-brand-fg"><Share2 className="h-6 w-6" aria-hidden /></span>
        )}
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 font-medium leading-snug [overflow-wrap:anywhere]">{title(post)}</p>
          <p className="mt-0.5 text-sm text-text-2">{label}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {post.kind !== "post" ? <Badge variant="outline" data-kind={post.kind}>{post.kind === "reel" ? <Clapperboard className="h-3 w-3" aria-hidden /> : null}{SOCIAL_KINDS[post.kind].label}</Badge> : null}
            <Badge variant={STATE_BADGE[post.state]}>{POST_STATES[post.state]}</Badge>
            {channels.map((channel) => {
              const status = CHANNEL_STATUS[post.channels[channel].status];
              return <Badge key={channel} variant="outline">{SOCIAL_CHANNELS[channel]}{status && post.state !== "programada" && post.state !== "publicada" ? ` ${status}` : ""}</Badge>;
            })}
          </div>
        </div>
      </div>
      {post.productGone ? <p className="mt-3 rounded-lg border border-warning-soft bg-warning-tint p-2.5 text-sm text-warning-text">Esta propiedad ya no está disponible. Revisa si todavía quieres publicarla.</p> : null}
      {channels.map((channel) => post.channels[channel].status === "failed" && post.channels[channel].error ? (
        <p key={channel} role="alert" className="mt-3 rounded-lg border border-danger-soft bg-danger-tint p-2.5 text-sm text-danger-text [overflow-wrap:anywhere]"><strong className="block font-semibold">{SOCIAL_CHANNELS[channel]}</strong>{post.channels[channel].error}</p>
      ) : null)}
      <div className="mt-auto flex flex-wrap items-center justify-end gap-2 pt-3">
        {removable ? <Button type="button" variant="ghost" size="icon" className="max-md:h-11 max-md:w-11" aria-label={`Eliminar ${title(post)}`} disabled={busy} onClick={onRemove}><Trash2 className="h-4 w-4" aria-hidden /></Button> : null}
        {post.state !== "borrador" ? <Button type="button" variant="outline" className="max-md:h-11" disabled={busy} onClick={onReuse}><CopyPlus className="h-4 w-4" aria-hidden />Usar de nuevo</Button> : null}
        {channels.map((channel) => post.channels[channel].url ? (
          <a key={channel} href={post.channels[channel].url!} target="_blank" rel="noreferrer" className={cn(buttonVariants({ variant: "outline" }), "max-md:h-11")}><ExternalLink className="h-4 w-4" aria-hidden />Ver en {SOCIAL_CHANNELS[channel]}</a>
        ) : null)}
        {board.canPublish && post.state === "programada" ? <Button type="button" variant="outline" className="max-md:h-11" disabled={busy} onClick={onCancel}><X className="h-4 w-4" aria-hidden />Cancelar envío</Button> : null}
        {post.canEdit ? <Button type="button" variant="outline" className="max-md:h-11" disabled={busy} onClick={onEdit}><Pencil className="h-4 w-4" aria-hidden />{post.state === "borrador" && board.canPublish ? "Editar o publicar" : "Editar"}</Button> : null}
        {board.canPublish && post.state === "error" ? <Button type="button" className="max-md:h-11" disabled={busy} onClick={onRetry}><RotateCcw className="h-4 w-4" aria-hidden />Reintentar</Button> : null}
      </div>
    </li>
  );
}
