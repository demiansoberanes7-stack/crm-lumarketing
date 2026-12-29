"use client";

import { useEffect, useRef, useState } from "react";
import { Check, CircleDashed, Clapperboard, Images, ImagePlus, Package, PencilLine, Trash2, Video } from "lucide-react";
import { taskRequest } from "@/components/tasks/api";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm";
import { ChoiceField } from "@/components/ui/choice-field";
import { Input } from "@/components/ui/input";
import { StepDialog } from "@/components/ui/step-dialog";
import { Textarea } from "@/components/ui/textarea";
import { reminderMoment } from "@/lib/reminders";
import { matchesAllTerms } from "@/lib/search";
import { publishProblem, scheduleProblem, SOCIAL_KINDS, SOCIAL_LIMITS, SOCIAL_VIDEO, videoProblem, type SocialBoard, type SocialKind, type SocialPhoto, type SocialPostDto } from "@/lib/social-posts";
import { dayIsoInTz, timeInTz, zonedWallClockToUtc } from "@/lib/time/slots";
import { cn } from "@/lib/utils";

const URL_BASE = "/api/publicaciones";
type Photo = { url: string } & ({ image: string } | { file: string });
type Product = { id: string; name: string; photo: string | null };
type Action = "borrador" | "publicar" | "programar";
const VISIBLE_PRODUCTS = 30;
const HOUR = 3_600_000;

const KIND_ICON = { post: Images, reel: Clapperboard, story: CircleDashed } as const;

/** Duración y tamaño del video, leídos en el teléfono. `null` = este navegador no lo puede abrir. */
function measureVideo(file: File): Promise<{ seconds: number; width: number; height: number } | null> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    const url = URL.createObjectURL(file);
    const done = (value: { seconds: number; width: number; height: number } | null) => { window.clearTimeout(timer); URL.revokeObjectURL(url); resolve(value); };
    const timer = window.setTimeout(() => done(null), 10_000);
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    video.onloadedmetadata = () => done(video.videoWidth ? { seconds: video.duration, width: video.videoWidth, height: video.videoHeight } : null);
    video.onerror = () => done(null);
    video.src = url;
  });
}

/** Sube el archivo tal cual y va diciendo cuánto lleva. */
function sendVideo(file: File, onProgress: (percent: number) => void): Promise<SocialPhoto> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", `${URL_BASE}/video`);
    request.setRequestHeader("content-type", "application/octet-stream");
    request.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(Math.floor((event.loaded / event.total) * 100)); };
    request.onerror = () => reject(new Error("Se cortó la conexión al subir el video. Inténtalo de nuevo."));
    request.onload = () => {
      let body: (SocialPhoto & { error?: { message?: string } }) | null = null;
      try { body = JSON.parse(request.responseText); } catch { /* sin respuesta legible */ }
      if (request.status < 300 && body?.file) resolve({ file: body.file, url: body.url });
      else reject(new Error(body?.error?.message ?? "No se pudo subir el video."));
    };
    request.send(file);
  });
}

/** Preparar una publicación: de qué trata, qué dice y cuándo sale. */
export function SocialPostDialog({ post, board, onClose, onSaved }: {
  post: SocialPostDto | null;
  board: SocialBoard;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { connection, canPublish, timezone } = board;
  const [requestKey] = useState(() => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 14)}`);
  const [kind, setKind] = useState<SocialKind>(post?.kind ?? "post");
  const [products, setProducts] = useState<Product[] | null>(null);
  const [search, setSearch] = useState("");
  const [productId, setProductId] = useState<string | null>(post?.productId ?? null);
  const [productName, setProductName] = useState(post?.productName ?? "");
  const [body, setBody] = useState(post?.body ?? "");
  const [proposed, setProposed] = useState("");
  /** La propuesta del CRM y las plantillas del negocio, ya llenas con la propiedad. */
  const [texts, setTexts] = useState<{ id: string; name: string; body: string }[]>([]);
  const [template, setTemplate] = useState("");
  const [ownInstagram, setOwnInstagram] = useState(Boolean(post?.instagramBody));
  const [instagramBody, setInstagramBody] = useState(post?.instagramBody ?? "");
  const [video, setVideo] = useState(post?.video ?? null);
  const [link, setLink] = useState(post?.link ?? "");
  const [pool, setPool] = useState<Photo[]>(post?.photos ?? []);
  const [chosen, setChosen] = useState<string[]>(post?.photos.map((photo) => photo.url) ?? []);
  const [facebook, setFacebook] = useState(post ? post.channels.facebook.status !== "off" : true);
  const [instagram, setInstagram] = useState(post ? post.channels.instagram.status !== "off" : Boolean(connection?.instagramId));
  const start = new Date(post?.scheduledAt ?? Date.now() + HOUR);
  const [action, setAction] = useState<Action>(post?.scheduledAt && canPublish ? "programar" : "borrador");
  const [day, setDay] = useState(dayIsoInTz(start, timezone));
  const [time, setTime] = useState(timeInTz(start.toISOString(), timezone));
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState("");
  const [error, setError] = useState("");
  const files = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const latest = useRef(productId);
  /** Una historia lleva una sola foto. */
  const limit = kind === "story" ? 1 : SOCIAL_LIMITS.photos;

  useEffect(() => {
    taskRequest<{ products: Product[] }>(`${URL_BASE}/propiedades`).then((data) => setProducts(data.products), () => setProducts([]));
  }, []);
  /** Al editar, lo elegido ya son copias; las demás fotos de la ficha se traen si hacen falta. */
  async function morePhotos() {
    setLoading("Trayendo las fotos…");
    try {
      const data = await taskRequest<{ photos: Photo[] }>(`${URL_BASE}/propiedades/${productId}`);
      setPool((now) => [...now, ...data.photos]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo leer la propiedad.");
    }
    setLoading("");
  }

  async function pick(product: Product | null) {
    latest.current = product?.id ?? null;
    setProductId(product?.id ?? null);
    setProductName(product?.name ?? "");
    setError("");
    setTexts([]);
    setTemplate("");
    // Las fotos de otra ficha se van con ella; las que subió la persona se quedan.
    const own = pool.filter((photo) => "file" in photo);
    setPool(own);
    setChosen((now) => now.filter((url) => own.some((photo) => photo.url === url)));
    if (body === proposed) { setBody(""); setLink(""); }
    if (!product) return;
    setLoading("Trayendo el texto y las fotos…");
    try {
      const data = await taskRequest<{ body: string; link: string | null; photos: Photo[]; templates: { id: string; name: string; body: string }[] }>(`${URL_BASE}/propiedades/${product.id}`);
      if (latest.current !== product.id) return;
      setPool([...own, ...data.photos]);
      setChosen((now) => [...now, ...data.photos.map((photo) => photo.url)].slice(0, limit));
      // Lo que la persona ya escribió no se pisa.
      setBody((now) => (!now.trim() || now === proposed ? data.body : now));
      setLink(data.link ?? "");
      setProposed(data.body);
      setTexts(data.templates.length > 0 ? [{ id: "", name: "Propuesta del CRM", body: data.body }, ...data.templates] : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo leer la propiedad.");
    } finally {
      if (latest.current === product.id) setLoading("");
    }
  }

  async function applyTemplate(id: string) {
    const next = texts.find((text) => text.id === id);
    if (!next) return;
    if (body.trim() && body !== proposed && !await confirmAction({ title: "¿Cambiar tu texto por la plantilla?", description: "Lo que escribiste se reemplaza.", confirmLabel: "Cambiar texto" })) return;
    setTemplate(id);
    setBody(next.body);
    setProposed(next.body);
  }

  async function upload(list: FileList | null) {
    if (!list?.length) return;
    setError("");
    for (const [index, file] of [...list].slice(0, SOCIAL_LIMITS.photos).entries()) {
      setLoading(`Subiendo foto ${index + 1} de ${Math.min(list.length, SOCIAL_LIMITS.photos)}…`);
      const form = new FormData();
      form.set("file", file);
      try {
        const photo = await taskRequest<Photo>(`${URL_BASE}/fotos${kind === "story" ? "?para=historia" : ""}`, { method: "POST", body: form });
        setPool((now) => [...now, photo]);
        setChosen((now) => (kind === "story" ? [photo.url] : now.length < SOCIAL_LIMITS.photos ? [...now, photo.url] : now));
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "No se pudo subir la foto.");
      }
    }
    setLoading("");
    if (files.current) files.current.value = "";
  }

  function chooseKind(next: SocialKind) {
    setKind(next);
    setError("");
    if (next === "story") setChosen((now) => now.slice(0, 1));
  }

  async function uploadVideo(file: File | undefined) {
    if (videoInput.current) videoInput.current.value = "";
    if (!file) return;
    setError("");
    setLoading("Revisando el video…");
    try {
      if (file.size > SOCIAL_LIMITS.videoBytes) throw new Error(`El video pesa más de ${SOCIAL_LIMITS.videoBytes / 1024 / 1024} MB. Recórtalo o bájale la calidad.`);
      // Si este navegador no lo puede abrir, lo revisan el servidor y Meta.
      const size = kind === "post" ? null : await measureVideo(file);
      const problem = size && videoProblem(kind, { bytes: file.size, ...size });
      if (problem) throw new Error(problem);
      setVideo(await sendVideo(file, (percent) => setLoading(percent < 100 ? `Subiendo el video: ${percent}%` : "Guardando el video…")));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo subir el video.");
    }
    setLoading("");
  }

  // Con video no van fotos; las elegidas se conservan por si lo quita.
  const photos = video || kind === "reel" ? [] : chosen.flatMap((url) => pool.find((photo) => photo.url === url) ?? []);
  const input = {
    requestKey, kind, body: kind === "story" ? "" : body, instagramBody: kind !== "story" && instagram && ownInstagram ? instagramBody : null, video: video?.file ?? null, link: kind === "post" ? link.trim() : "", productId, facebook, instagram, action, day, time,
    photos: photos.map((photo) => ("image" in photo ? { image: photo.image } : { file: photo.file })),
  };
  const at = zonedWallClockToUtc(day, time, timezone);
  const contentProblem = () => loading || (kind === "reel" ? (video ? null : "Sube el video del reel.")
    : kind === "story" ? (video || photos.length > 0 ? null : "Elige una foto o sube un video.")
    : !body.trim() && photos.length === 0 && !video ? "Escribe un texto o elige una foto o un video."
    : link.trim() && !/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(link.trim()) ? "El enlace debe empezar con https://" : null);
  const sendProblem = () => action === "borrador" ? null
    : !connection ? "Primero conecta tu página de Facebook. Por ahora guárdala como borrador."
      : publishProblem({ ...input, link: input.link || null }) ?? (action === "programar" ? scheduleProblem(at) : null);

  async function save() {
    setBusy(true);
    setError("");
    try {
      await taskRequest(post ? `${URL_BASE}/${post.id}` : URL_BASE, { method: post ? "PATCH" : "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) });
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo guardar la publicación.");
      setBusy(false);
    }
  }

  const found = (products ?? []).filter((product) => matchesAllTerms(search, { text: [product.name] }));
  const row = "flex min-h-14 w-full items-center gap-3 rounded-xl border p-2 text-left text-sm font-medium";
  const mark = (on: boolean) => on ? "border-brand bg-brand-tint" : "border-input bg-background hover:bg-accent";
  const submitLabel = { borrador: "Guardar borrador", publicar: "Publicar ahora", programar: "Programar publicación" }[action];

  return (
    <StepDialog
      title={post ? "Editar publicación" : "Crear publicación"}
      submitLabel={submitLabel}
      busy={busy}
      error={error}
      onClose={onClose}
      onSubmit={() => void save()}
      steps={[
        {
          title: "¿Qué quieres publicar?",
          hint: "Elige una propiedad y te proponemos el texto, el enlace y las fotos.",
          check: () => loading || null,
          content: <>
            <div role="group" aria-label="Qué publicar" className="grid grid-cols-3 gap-2">
              {(Object.keys(SOCIAL_KINDS) as SocialKind[]).map((id) => {
                const Icon = KIND_ICON[id];
                return (
                  <button key={id} type="button" data-social-kind={id} aria-pressed={kind === id} onClick={() => chooseKind(id)} className={cn("flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-xl border p-2 text-[13px] font-medium", mark(kind === id))}>
                    <Icon className="h-6 w-6 text-brand" aria-hidden />{SOCIAL_KINDS[id].label}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-text-2">{SOCIAL_KINDS[kind].help}.</p>
            <button type="button" data-social-free aria-pressed={productId === null} onClick={() => void pick(null)} className={cn(row, mark(productId === null))}>
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-brand text-brand-fg"><PencilLine className="h-5 w-5" aria-hidden /></span>Publicación libre
            </button>
            <label className="block text-sm">O una propiedad de tu inventario
              <Input type="search" className="mt-1" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar por nombre" />
            </label>
            {products === null ? <p role="status" className="text-sm text-text-2">Cargando inventario…</p> : found.length === 0 ? <p className="text-sm text-text-2">{search ? "Nada coincide con tu búsqueda." : "No hay propiedades disponibles en tu inventario."}</p> : (
              <ul className="space-y-2">
                {found.slice(0, VISIBLE_PRODUCTS).map((product) => (
                  <li key={product.id}>
                    <button type="button" data-social-product={product.id} aria-pressed={productId === product.id} onClick={() => void pick(product)} className={cn(row, mark(productId === product.id))}>
                      {product.photo ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={product.photo} alt="" loading="lazy" className="h-11 w-11 shrink-0 rounded-lg object-cover" />
                      ) : <span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-brand text-brand-fg"><Package className="h-5 w-5" aria-hidden /></span>}
                      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{product.name}</span>
                      {productId === product.id ? <Check className="h-5 w-5 shrink-0 text-brand" aria-hidden /> : null}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {found.length > VISIBLE_PRODUCTS ? <p className="text-sm text-text-2">Hay {found.length - VISIBLE_PRODUCTS} más. Escribe el nombre para encontrarla.</p> : null}
          </>,
        },
        {
          title: kind === "post" ? "Fotos o video y texto" : kind === "reel" ? "Video y texto" : "Foto o video",
          hint: kind === "story" ? "Las historias salen sin texto. Si quieres uno, ponlo en la foto o en el video." : productName ? `Propuesta para ${productName}. Cambia lo que quieras.` : undefined,
          check: contentProblem,
          content: <>
            {video ? (
              <div data-social-video className="space-y-2">
                <p className="text-sm">Video</p>
                <video src={video.url} aria-label="Video elegido" controls playsInline preload="metadata" className="max-h-72 w-full rounded-xl bg-black" />
                <Button type="button" variant="outline" size="sm" className="max-md:h-11" onClick={() => setVideo(null)}><Trash2 className="h-4 w-4" aria-hidden />{kind === "reel" ? "Quitar video" : "Quitar video y usar fotos"}</Button>
              </div>
            ) : kind === "reel" ? (
              <button type="button" disabled={Boolean(loading)} onClick={() => videoInput.current?.click()} className="flex min-h-28 w-full flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-input p-3 text-sm font-medium text-text-2 hover:bg-accent disabled:opacity-60">
                <Video className="h-6 w-6" aria-hidden />Subir video
                <span className="text-xs font-normal">Vertical, de {SOCIAL_VIDEO.minSeconds} a {SOCIAL_VIDEO.reelSeconds} segundos y hasta {SOCIAL_VIDEO.maxBytes / 1024 / 1024} MB</span>
              </button>
            ) : <div>
              <p className="text-sm">{kind === "story" ? "Foto" : "Fotos"} <span className="tabular-nums text-text-2">{photos.length} de {limit}</span></p>
              <p className="text-xs text-text-2">{kind === "story" ? `Toca la que quieres publicar, o usa un video vertical de hasta ${SOCIAL_VIDEO.storySeconds} segundos.` : "Toca una para ponerla o quitarla. El número es su orden."}</p>
              <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
                {pool.map((photo, index) => {
                  const order = chosen.indexOf(photo.url);
                  return (
                    <button key={photo.url} type="button" data-social-photo aria-pressed={order >= 0} aria-label={`Foto ${index + 1}${order >= 0 ? `, lugar ${order + 1}` : ""}`}
                      onClick={() => setChosen((now) => now.includes(photo.url) ? now.filter((url) => url !== photo.url) : limit === 1 ? [photo.url] : now.length < SOCIAL_LIMITS.photos ? [...now, photo.url] : now)}
                      className={cn("relative aspect-square overflow-hidden rounded-xl border-2", order >= 0 ? "border-brand" : "border-transparent opacity-60")}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={photo.url} alt="" loading="lazy" className="h-full w-full object-cover" />
                      {order >= 0 ? <span className="absolute right-1 top-1 grid h-6 min-w-6 place-items-center rounded-full bg-brand px-1 text-xs font-bold tabular-nums text-brand-fg">{order + 1}</span> : null}
                    </button>
                  );
                })}
                <button type="button" onClick={() => files.current?.click()} className="flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-input text-xs font-medium text-text-2 hover:bg-accent"><ImagePlus className="h-5 w-5" aria-hidden />Subir fotos</button>
                <button type="button" onClick={() => videoInput.current?.click()} className="flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-input text-xs font-medium text-text-2 hover:bg-accent"><Video className="h-5 w-5" aria-hidden />Usar un video</button>
              </div>
              {post && productId === post.productId && productId && pool.every((photo) => "file" in photo) ? <Button type="button" variant="outline" size="sm" className="mt-2 max-md:h-11" onClick={() => void morePhotos()}>Ver todas las fotos de la propiedad</Button> : null}
              <input ref={files} type="file" multiple={limit > 1} hidden accept="image/jpeg,image/png,image/webp" aria-label="Subir fotos" onChange={(event) => void upload(event.target.files)} />
            </div>}
            <input ref={videoInput} type="file" hidden accept="video/mp4,video/quicktime" aria-label="Subir video" onChange={(event) => void uploadVideo(event.target.files?.[0])} />
            {loading ? <p role="status" className="text-sm text-text-2">{loading}</p> : null}
            {kind !== "story" && texts.length > 0 ? (
              <div className="text-sm">
                <p className="mb-1">Plantilla</p>
                <ChoiceField label="Plantilla" value={template} onChange={(value) => void applyTemplate(value)} options={texts.map((text) => ({ value: text.id, label: text.name }))} />
              </div>
            ) : null}
            {kind !== "story" ? <label className="block text-sm">Texto
              <Textarea data-social-body className="mt-1" rows={9} maxLength={SOCIAL_LIMITS.facebookText} value={body} onChange={(event) => setBody(event.target.value)} placeholder="Escribe lo que quieres contar" />
              <span className={cn("mt-1 block text-xs tabular-nums", body.length > SOCIAL_LIMITS.instagramText ? "text-warning-text" : "text-text-2")}>{body.length} caracteres. Instagram admite {SOCIAL_LIMITS.instagramText}.</span>
            </label> : null}
            {kind !== "story" && instagram ? <>
              <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-primary" checked={ownInstagram} onChange={(event) => { setOwnInstagram(event.target.checked); if (event.target.checked && !instagramBody) setInstagramBody(body.slice(0, SOCIAL_LIMITS.instagramText)); }} />Escribir otro texto para Instagram</label>
              {ownInstagram ? (
                <label className="block text-sm">Texto para Instagram
                  <Textarea data-social-instagram-body className="mt-1" rows={7} maxLength={SOCIAL_LIMITS.instagramText} value={instagramBody} onChange={(event) => setInstagramBody(event.target.value)} />
                  <span className="mt-1 block text-xs tabular-nums text-text-2">{instagramBody.length} de {SOCIAL_LIMITS.instagramText}. Si lo dejas vacío, sale el mismo.</span>
                </label>
              ) : null}
            </> : null}
            {kind === "post" ? <label className="block text-sm">Enlace para Facebook (opcional)
              <Input type="url" inputMode="url" className="mt-1" value={link} onChange={(event) => setLink(event.target.value)} placeholder="https://" />
              <span className="mt-1 block text-xs text-text-2">En Instagram no se agrega, porque ahí los enlaces no se pueden tocar.</span>
            </label> : null}
          </>,
        },
        {
          title: canPublish ? "¿Dónde y cuándo?" : "Revisa y guarda",
          hint: canPublish ? undefined : "Se guarda como borrador. Administración la revisa y la publica.",
          check: sendProblem,
          content: <>
            <fieldset className="text-sm">
              <legend className="mb-1">Publicar en</legend>
              <div className="grid grid-cols-2 gap-2">
                <label className={cn("flex min-h-11 items-center gap-2 rounded-xl border px-3", mark(facebook))}><input type="checkbox" className="h-4 w-4 accent-primary" checked={facebook} onChange={(event) => setFacebook(event.target.checked)} />Facebook</label>
                <label className={cn("flex min-h-11 items-center gap-2 rounded-xl border px-3", mark(instagram), connection && !connection.instagramId && "opacity-60")}><input type="checkbox" className="h-4 w-4 accent-primary" disabled={Boolean(connection && !connection.instagramId && !instagram)} checked={instagram} onChange={(event) => setInstagram(event.target.checked)} />Instagram</label>
              </div>
              {connection && !connection.instagramId ? <p className="mt-1 text-xs text-text-2">Tu página no tiene un Instagram conectado.</p> : null}
            </fieldset>
            {canPublish ? (
              <div className="text-sm">
                <p className="mb-1">Qué hacer</p>
                <ChoiceField label="Qué hacer" value={action} onChange={(value) => setAction(value as Action)} options={[{ value: "borrador", label: "Guardar borrador" }, { value: "programar", label: "Programar" }, { value: "publicar", label: "Publicar ahora" }]} />
              </div>
            ) : null}
            {action === "programar" ? (
              <div>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block min-w-0 text-sm">Fecha<Input type="date" className="mt-1" value={day} onChange={(event) => setDay(event.target.value)} /></label>
                  <label className="block min-w-0 text-sm">Hora<Input type="time" className="mt-1" value={time} onChange={(event) => setTime(event.target.value)} /></label>
                </div>
                {at && !scheduleProblem(at) ? <p className="mt-2 text-sm text-text-2">Sale el {reminderMoment(at, timezone)}</p> : null}
              </div>
            ) : null}
            <div data-social-preview>
              <p className="mb-1 text-sm">Vista previa</p>
              <article className="overflow-hidden rounded-xl border bg-background">
                <div className="flex items-center gap-2 p-3">
                  <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand font-semibold text-brand-fg">{(connection?.pageName ?? "Tu página").slice(0, 1).toUpperCase()}</span>
                  <span className="min-w-0"><span className="block truncate text-sm font-semibold">{connection?.pageName ?? "Tu página"}</span><span className="block text-xs text-text-2">{action === "programar" && at ? reminderMoment(at, timezone) : "Ahora"}</span></span>
                </div>
                {input.body.trim() || (facebook && input.link) ? <p className="max-h-48 overflow-y-auto whitespace-pre-line px-3 pb-3 text-sm [overflow-wrap:anywhere]">{input.body.trim()}{facebook && input.link ? <span className="mt-2 block text-info-text">{link}</span> : null}</p> : null}
                {video ? <video src={video.url} controls playsInline preload="metadata" className="max-h-72 w-full bg-black" /> : null}
                {photos.length > 0 ? (
                  <div className={cn("grid gap-0.5", photos.length > 1 && "grid-cols-2")}>
                    {photos.slice(0, 4).map((photo, index) => (
                      <span key={photo.url} className={cn("relative block overflow-hidden", photos.length === 1 ? "aspect-[4/3]" : "aspect-square", photos.length === 3 && index === 0 && "col-span-2 aspect-[2/1]")}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={photo.url} alt="" className="h-full w-full object-cover" />
                        {index === 3 && photos.length > 4 ? <span className="absolute inset-0 grid place-items-center bg-overlay text-xl font-semibold text-white">+{photos.length - 4}</span> : null}
                      </span>
                    ))}
                  </div>
                ) : null}
              </article>
              {kind !== "story" && instagram && ownInstagram && instagramBody.trim() ? <p className="mt-2 max-h-40 overflow-y-auto whitespace-pre-line rounded-xl border p-3 text-sm [overflow-wrap:anywhere]"><strong className="block font-semibold">En Instagram dirá</strong>{instagramBody.trim()}</p> : null}
            </div>
          </>,
        },
      ]}
    />
  );
}
