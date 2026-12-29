import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { advisorPortalSlug } from "@/lib/advisor-portal";
import { landingWhatsapp } from "@/lib/inventory-landing";
import { advisorOwnSchema, DEFAULT_ADVISOR, type Distribution, type PublicField } from "@/lib/lead-distribution";
import { advisorCode } from "@/server/catalog/landing-metrics";
import { getDistribution, saveOwnAdvisorRules } from "@/server/distribution/settings";
import { ensureAdvisorPortalSchema } from "./schema";
import { getAdvisorPortal, listAdvisorPortals, saveAdvisorPortal } from "./service";

/**
 * Perfil profesional de cada persona. Los datos viven en `advisor_portal`, de
 * donde ya los toman los volantes y la página web: aquí no hay otra copia.
 */
const optional = (max: number) => z.string().trim().max(max);
export const profileSchema = z.object({
  displayName: z.string().trim().min(2, "Escribe tu nombre").max(120),
  roleTitle: optional(120),
  phone: optional(64),
  whatsapp: z.string().trim().max(32).refine((value) => !value || landingWhatsapp(value), "Escribe el WhatsApp con 10 dígitos, o con + y la lada del país.").transform(landingWhatsapp),
  email: z.union([z.literal(""), z.email("Revisa el correo").max(255)]),
  bio: optional(2000),
  own: advisorOwnSchema,
}).strict();
export type AdvisorProfile = z.output<typeof profileSchema> & { photoUrl: string | null; visible: boolean; participates: boolean; publicFields: PublicField[]; pageEnabled: boolean };

const photoUrl = (organizationId: string, path: string | null | undefined) => (path ? `/api/media/public/${organizationId}/${path}` : null);
const shownFields = (config: Distribution) => (Object.keys(config.page.fields) as PublicField[]).filter((field) => config.page.fields[field]);

export async function getProfile(organizationId: string, user: { id: string; name: string }): Promise<AdvisorProfile> {
  await ensureAdvisorPortalSchema();
  const [portal, link, config] = await Promise.all([getAdvisorPortal(organizationId, user.id), advisorCode(organizationId, user.id), getDistribution(organizationId)]);
  const rules = config.advisors[user.id] ?? DEFAULT_ADVISOR;
  return {
    displayName: portal?.displayName || user.name, roleTitle: portal?.roleTitle ?? "", phone: portal?.phone ?? "", whatsapp: portal?.whatsappNumber || link.whatsapp,
    email: portal?.publicEmail ?? "", bio: portal?.bio ?? "", own: { available: rules.available, zones: rules.zones, specialties: rules.specialties, hours: rules.hours },
    photoUrl: photoUrl(organizationId, portal?.photoPath), visible: rules.visible, participates: rules.participates, publicFields: shownFields(config), pageEnabled: config.page.enabled,
  };
}

/** Un enlace libre: el nombre y, si ya es de otra persona, el nombre con un sufijo propio. */
async function freeSlug(organizationId: string, userId: string, name: string): Promise<string> {
  const slug = advisorPortalSlug(name);
  const taken = (await listAdvisorPortals(organizationId)).some((portal) => portal.slug.toLowerCase() === slug && portal.userId !== userId);
  return taken ? `${slug}-${(await advisorCode(organizationId, userId)).code.slice(0, 6)}` : slug;
}

type Change = Partial<{ displayName: string; roleTitle: string; phone: string; whatsappNumber: string; publicEmail: string; bio: string; photoPath: string }>;

/** Cambia solo sus datos: la web publicada, su diseño y su dirección se quedan como estaban. */
async function changePortal(organizationId: string, user: { id: string; name: string }, change: Change): Promise<void> {
  await ensureAdvisorPortalSchema();
  const current = await getAdvisorPortal(organizationId, user.id);
  await saveAdvisorPortal(organizationId, {
    userId: user.id,
    slug: current?.slug ?? await freeSlug(organizationId, user.id, change.displayName ?? user.name),
    enabled: current?.enabled ?? false,
    headline: current?.headline ?? "Propiedades seleccionadas para ti",
    subtitle: current?.subtitle ?? "Encuentra tu próximo hogar",
    description: current?.description ?? "",
    photoPath: current?.photoPath ?? null,
    logoPath: current?.logoPath ?? null,
    websiteOrigin: current?.websiteOrigin ?? "",
    whatsappNumber: current?.whatsappNumber ?? "",
    whatsappMessage: current?.whatsappMessage ?? "Hola, me interesa {producto} ({codigo}).",
    displayName: current?.displayName ?? user.name,
    roleTitle: current?.roleTitle ?? null,
    publicEmail: current?.publicEmail ?? null,
    phone: current?.phone ?? null,
    bio: current?.bio ?? null,
    visitAddress: current?.visitAddress ?? null,
    socialLinks: { facebook: current?.socialLinks?.facebook ?? null, instagram: current?.socialLinks?.instagram ?? null, tiktok: current?.socialLinks?.tiktok ?? null },
    showProperties: current?.showProperties ?? true,
    showProducts: current?.showProducts ?? false,
    ...change,
  });
}

export async function saveProfile(organizationId: string, user: { id: string; name: string }, input: z.output<typeof profileSchema>): Promise<void> {
  const { own, whatsapp, email, ...rest } = input;
  await advisorCode(organizationId, user.id);
  await changePortal(organizationId, user, { ...rest, whatsappNumber: whatsapp, publicEmail: email });
  // `saveAdvisorPortal` no borra el del enlace; aquí la persona sí puede vaciarlo.
  await getDb().update(schema.landingAdvisor).set({ whatsapp }).where(scoped(schema.landingAdvisor.organizationId, organizationId, eq(schema.landingAdvisor.userId, user.id)));
  await saveOwnAdvisorRules(organizationId, user.id, own);
}

export const saveProfilePhoto = (organizationId: string, user: { id: string; name: string }, photoPath: string) => changePortal(organizationId, user, { photoPath });

export type PublicAdvisor = { code: string; name: string; role: string; photo: string | null; phone: string; whatsapp: string; email: string; bio: string; specialties: string[]; zones: string[]; hours: string };

/** Lo que ve cualquiera: solo personas que administración publicó y solo los datos que permitió. */
export async function publicAdvisors(organizationId: string, config: Distribution): Promise<(PublicAdvisor & { userId: string })[]> {
  if (!config.page.enabled || !config.page.chooseAdvisor) return [];
  const chosen = Object.entries(config.advisors).filter(([, rules]) => rules.visible && rules.available).map(([userId]) => userId);
  if (chosen.length === 0) return [];
  await ensureAdvisorPortalSchema();
  const M = schema.member;
  const [team, portals] = await Promise.all([
    getDb().select({ userId: M.userId, name: schema.user.name }).from(M).innerJoin(schema.user, eq(schema.user.id, M.userId)).where(scoped(M.organizationId, organizationId, and(inArray(M.userId, chosen)))),
    listAdvisorPortals(organizationId),
  ]);
  const portalOf = new Map(portals.map((portal) => [portal.userId, portal]));
  const show = config.page.fields;
  const people = await Promise.all(team.map(async ({ userId, name }) => {
    const portal = portalOf.get(userId);
    const rules = config.advisors[userId]!;
    const link = await advisorCode(organizationId, userId);
    return {
      userId, code: link.code, name: portal?.displayName || name, role: portal?.roleTitle ?? "",
      photo: show.photo ? photoUrl(organizationId, portal?.photoPath) : null,
      phone: show.phone ? portal?.phone ?? "" : "",
      whatsapp: show.whatsapp ? landingWhatsapp(portal?.whatsappNumber || link.whatsapp) : "",
      email: show.email ? portal?.publicEmail ?? "" : "",
      bio: show.bio ? portal?.bio ?? "" : "",
      specialties: show.specialties ? rules.specialties : [],
      zones: show.zones ? rules.zones : [],
      hours: show.hours ? rules.hours : "",
    };
  }));
  return people.sort((a, b) => a.name.localeCompare(b.name, "es"));
}
