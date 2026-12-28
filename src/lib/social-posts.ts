import { z } from "zod";
import type { LandingItem } from "@/lib/inventory-landing";

/** Reglas de las publicaciones en Facebook e Instagram. Las comparten el servidor y la pantalla. */

const MINUTE = 60_000;
export const SOCIAL_LIMITS = {
  photos: 10,
  facebookText: 5_000,
  instagramText: 2_200,
  instagramHashtags: 30,
  instagramMentions: 20,
  /** Meta solo programa con al menos 10 minutos de anticipación. */
  minAheadMs: 10 * MINUTE,
  maxAheadMs: 30 * 24 * 60 * MINUTE,
} as const;

export const SOCIAL_CHANNELS = { facebook: "Facebook", instagram: "Instagram" } as const;
export type SocialChannel = keyof typeof SOCIAL_CHANNELS;

/** `scheduled` = Meta ya la tiene y la publica sola; `waiting` = el CRM la manda cuando toque. */
export type ChannelStatus = "off" | "draft" | "waiting" | "sending" | "scheduled" | "published" | "failed";

export const POST_STATES = {
  error: "Con error",
  enviando: "Enviando",
  programada: "Programada",
  borrador: "Borrador",
  publicada: "Publicada",
} as const;
export type PostState = keyof typeof POST_STATES;

export function postState(statuses: ChannelStatus[], scheduledAt: Date | string | null, now = new Date()): PostState {
  const used = statuses.filter((status) => status !== "off");
  const ahead = scheduledAt !== null && new Date(scheduledAt).getTime() > now.getTime();
  if (used.includes("failed")) return "error";
  if (used.some((status) => status === "waiting" || status === "sending" || status === "scheduled")) return ahead ? "programada" : "enviando";
  return used.length > 0 && used.every((status) => status === "published") ? "publicada" : "borrador";
}

export type SocialPhoto = { file: string; url: string };
export type SocialPostDto = {
  id: string;
  body: string;
  link: string | null;
  productId: string | null;
  productName: string | null;
  /** La propiedad ya no está disponible y la publicación todavía no sale. */
  productGone: boolean;
  photos: SocialPhoto[];
  scheduledAt: string | null;
  createdAt: string;
  authorName: string | null;
  state: PostState;
  channels: Record<SocialChannel, { status: ChannelStatus; url: string | null; error: string | null }>;
  canEdit: boolean;
};
export type SocialConnection = { pageId: string; pageName: string; instagramId: string | null; instagramName: string | null };
export type SocialBoard = {
  posts: SocialPostDto[];
  timezone: string;
  connection: SocialConnection | null;
  /** Ya hay un token de Meta guardado con qué conectar la página. */
  ready: boolean;
  canPublish: boolean;
  canConnect: boolean;
};

const photoFile = /^sph_[A-Za-z0-9_-]{8,64}\.jpg$/;
export const isSocialPhoto = (file: string): boolean => photoFile.test(file);

export const socialPostSchema = z.object({
  /** Lo genera la pantalla: repetir la misma petición no crea otra publicación. */
  requestKey: z.string().regex(/^[\w-]{8,64}$/),
  body: z.string().trim().max(SOCIAL_LIMITS.facebookText, `El texto admite hasta ${SOCIAL_LIMITS.facebookText} caracteres`),
  link: z.union([z.literal("").transform(() => null), z.null(), z.string().trim().max(1000).regex(/^https?:\/\/[^\s/]+\.[^\s]+$/i, "El enlace debe empezar con https://")]),
  productId: z.string().max(255).nullable(),
  photos: z.array(z.union([
    z.object({ image: z.string().min(1).max(255) }).strict(),
    z.object({ file: z.string().regex(photoFile) }).strict(),
  ])).max(SOCIAL_LIMITS.photos, `Elige hasta ${SOCIAL_LIMITS.photos} fotos`),
  facebook: z.boolean(),
  instagram: z.boolean(),
  action: z.enum(["borrador", "publicar", "programar"]),
  day: z.string().regex(/^20\d{2}-\d{2}-\d{2}$/).optional(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
});
export type SocialPostInput = z.infer<typeof socialPostSchema>;

type Content = { body: string; link: string | null; photos: readonly unknown[]; facebook: boolean; instagram: boolean };

const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;

/** Qué le falta para poder salir; `null` = nada. */
export function publishProblem(post: Content): string | null {
  if (!post.facebook && !post.instagram) return "Elige dónde publicar: Facebook, Instagram o los dos.";
  if (!post.body.trim() && post.photos.length === 0 && !post.link) return "Escribe un texto o elige una foto.";
  if (!post.instagram) return null;
  if (post.photos.length === 0) return "Instagram necesita al menos una foto.";
  if (post.body.length > SOCIAL_LIMITS.instagramText) return `Instagram admite hasta ${SOCIAL_LIMITS.instagramText} caracteres y tu texto tiene ${post.body.length}.`;
  if (count(post.body, /#[\p{L}\p{N}_]+/gu) > SOCIAL_LIMITS.instagramHashtags) return `Instagram admite hasta ${SOCIAL_LIMITS.instagramHashtags} hashtags.`;
  if (count(post.body, /(?<![\w.])@[\w.]+/g) > SOCIAL_LIMITS.instagramMentions) return `Instagram admite hasta ${SOCIAL_LIMITS.instagramMentions} menciones.`;
  return null;
}

export function scheduleProblem(at: Date | null, now = new Date()): string | null {
  if (!at || Number.isNaN(at.getTime())) return "Elige el día y la hora.";
  const ahead = at.getTime() - now.getTime();
  if (ahead < SOCIAL_LIMITS.minAheadMs) return "Elige una hora que falte al menos 10 minutos.";
  return ahead > SOCIAL_LIMITS.maxAheadMs ? "Se puede programar hasta 30 días adelante." : null;
}

const DESCRIPTION_MAX = 1_200;

/** Recorta en palabra completa. */
function shorten(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(" ") > max / 2 ? cut.lastIndexOf(" ") : cut.length).trimEnd()}…`;
}

/** Texto propuesto. Solo usa lo que ya es público: ni propietario, ni comisión, ni calle. */
export function proposedText(item: LandingItem): string {
  return [
    item.title,
    [item.kind, item.location, item.price && `Precio: ${item.price}`].filter(Boolean).join("\n"),
    item.specs.map((spec) => `${spec.label}: ${spec.value}`).join("\n"),
    shorten(item.description, DESCRIPTION_MAX),
    item.code ? `Código: ${item.code}` : "",
  ].filter(Boolean).join("\n\n").slice(0, SOCIAL_LIMITS.instagramText);
}
